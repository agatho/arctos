import {
  db,
  soaAiSuggestion,
  soaEntry,
  catalogEntry,
  control,
  asset,
  risk,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, sql, desc } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { triggerSoaGapAnalysisSchema } from "@grc/shared";
import { parseQueryParams } from "@/lib/query-schema";
import {
  aiCompleteGoverned,
  buildSoaGapPrompt,
  soaGapArraySchema,
  parseJsonArray,
} from "@grc/ai";
import { aiErrorResponse, aiRateLimit } from "../../../ai/_shared/ai-route";
import { z } from "zod";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/isms/soa/ai-gap-analysis — Trigger AI gap analysis
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const limited = await aiRateLimit(ctx.userId, {
    bucket: "isms-gap",
    capacity: 3,
    windowSeconds: 300,
  });
  if (limited) return limited;

  const body = await req.json().catch(() => null);
  const parsed = triggerSoaGapAnalysisSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  // Rate limit: 1 analysis per org per 5 minutes
  const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
  const [recent] = await db
    .select({ id: soaAiSuggestion.id })
    .from(soaAiSuggestion)
    .where(
      and(
        eq(soaAiSuggestion.orgId, ctx.orgId),
        // [OP-380] A Date in a raw sql`` template makes the postgres driver throw
        // (ERR_INVALID_ARG_TYPE); the value goes in as an ISO string with a cast.
        sql`${soaAiSuggestion.createdAt} > ${fiveMinutesAgo.toISOString()}::timestamptz`,
      ),
    )
    .limit(1);

  if (recent) {
    return Response.json(
      {
        error: "Rate limited. Please wait 5 minutes between analyses.",
        detailCode: "ai_cooldown",
      },
      { status: 429 },
    );
  }

  // Gather SoA data
  const soaRows = await db
    .select({
      controlRef: catalogEntry.code,
      controlTitle: catalogEntry.name,
      applicability: soaEntry.applicability,
      implementation: soaEntry.implementation,
      controlId: soaEntry.controlId,
    })
    .from(soaEntry)
    .leftJoin(catalogEntry, eq(soaEntry.catalogEntryId, catalogEntry.id))
    .where(eq(soaEntry.orgId, ctx.orgId));

  if (soaRows.length === 0) {
    return Response.json(
      {
        error: "No SoA entries found. Please generate SoA first.",
        detailCode: "soa_missing",
      },
      { status: 400 },
    );
  }

  // Gather linked control titles for display
  const controlIds = soaRows
    .filter((r) => r.controlId)
    .map((r) => r.controlId!);
  const controlTitles: Map<string, string> = new Map();
  if (controlIds.length > 0) {
    const controls = await db
      .select({ id: control.id, title: control.title })
      .from(control)
      .where(sql`${control.id} in ${controlIds}`);
    controls.forEach((c) => controlTitles.set(c.id, c.title));
  }

  // Gather summaries
  const assets = await db
    .select({ name: asset.name, tier: asset.assetTier })
    .from(asset)
    .where(eq(asset.orgId, ctx.orgId))
    .limit(50);
  const assetSummary =
    assets.map((a) => `${a.name} (${a.tier})`).join(", ") ||
    "No assets registered";

  const risks = await db
    .select({ title: risk.title, riskCategory: risk.riskCategory })
    .from(risk)
    .where(eq(risk.orgId, ctx.orgId))
    .limit(50);
  const riskSummary =
    risks
      .map((r) => `${r.title}${r.riskCategory ? ` [${r.riskCategory}]` : ""}`)
      .join(", ") || "No risks registered";

  // Build prompt
  const soaData = soaRows.map((r) => ({
    controlRef: r.controlRef ?? "Unknown",
    controlTitle: r.controlTitle ?? "Unknown",
    applicability: r.applicability,
    implementation: r.implementation,
    linkedControlTitle: r.controlId
      ? controlTitles.get(r.controlId)
      : undefined,
  }));

  const prompt = buildSoaGapPrompt({
    soaData,
    assetSummary,
    processSummary: "See asset inventory for process dependencies",
    riskSummary,
    framework: parsed.data.framework,
  });

  // [WP6 · S05-01/-03] This used to say `provider: "claude_api"` plus a
  // hard-coded model name — a route that forced the third-country transfer
  // regardless of any operator or org setting.
  // Provider and model are now determined by the policy.
  let aiResult;
  try {
    aiResult = await aiCompleteGoverned({
      feature: "isms.soa_gap_analysis",
      orgId: ctx.orgId,
      userId: ctx.userId,
      messages: prompt,
      maxTokens: 4096,
      temperature: 0.3,
      parse: parseJsonArray,
      outputSchema: soaGapArraySchema,
    });
  } catch (err) {
    // Nothing is persisted if the output is unusable.
    return aiErrorResponse(err, { roles: ctx.roles });
  }

  const gaps = aiResult.data;

  if (gaps.length === 0) {
    return Response.json({
      data: {
        analysisRunId: null,
        framework: parsed.data.framework,
        totalSuggestions: 0,
        gapsByType: { not_covered: 0, partial: 0, full: 0 },
        suggestions: [],
        analyzedAt: new Date().toISOString(),
      },
    });
  }

  // Persist suggestions
  const analysisRunId = crypto.randomUUID();

  const result = await withAuditContext(ctx, async (tx) => {
    const suggestions = [];
    for (const gap of gaps) {
      const [row] = await tx
        .insert(soaAiSuggestion)
        .values({
          orgId: ctx.orgId,
          analysisRunId,
          framework: parsed.data.framework,
          frameworkControlRef: gap.controlRef,
          frameworkControlTitle: gap.controlTitle,
          confidence: gap.confidence,
          gapType: gap.gapType,
          reasoning: gap.reasoning,
          priority: gap.priority,
          status: "pending",
        })
        .returning();
      suggestions.push(row);
    }

    // [WP6 · S05-11] Provenance of the persisted AI assessment. The
    // columns come from migration 0417 and are not (yet) declared in the
    // Drizzle schema of `soa_ai_suggestion` — the schema file belongs to
    // another package, hence an explicit UPDATE here instead of a field
    // in the `values()` object.
    await tx.execute(sql`
      UPDATE soa_ai_suggestion
         SET ai_provider = ${aiResult.provider},
             ai_model = ${aiResult.model},
             prompt_sha256 = ${aiResult.promptSha256},
             egress_log_id = ${aiResult.egressLogId}::uuid
       WHERE analysis_run_id = ${analysisRunId}::uuid
         AND org_id = ${ctx.orgId}::uuid
    `);

    return suggestions;
  });

  const gapsByType = {
    not_covered: result.filter((s) => s.gapType === "not_covered").length,
    partial: result.filter((s) => s.gapType === "partial").length,
    full: result.filter((s) => s.gapType === "full").length,
  };

  return Response.json({
    data: {
      analysisRunId,
      framework: parsed.data.framework,
      totalSuggestions: result.length,
      gapsByType,
      suggestions: result,
      analyzedAt: new Date().toISOString(),
      aiDisclosure: aiResult.disclosure,
    },
  });
});
// #S04-09 (ARCTOS-FULL-2026-08-31): query parameters are now validated
// against a schema instead of being read as `string | null` and cast
// with `as <enum>`. An unknown filter value used to reach Postgres and
// surface as a 500 (`invalid input value for enum …`); it is a 422 now,
// and free-text search terms are length-bounded.
const aiGapAnalysisQuerySchema = z.object({
  status: z.string().trim().min(1).max(40).optional(),
  framework: z
    .string()
    .trim()
    .regex(/^[a-z0-9_.-]{1,64}$/i, "Invalid framework identifier")
    .optional(),
});

// GET /api/v1/isms/soa/ai-gap-analysis — Get latest gap analysis results
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const q = parseQueryParams(aiGapAnalysisQuerySchema, url.searchParams);
  if (!q.ok)
    return Response.json(
      { error: q.message, details: q.details },
      { status: 422 },
    );
  const status = q.data.status ?? null;
  const framework = q.data.framework ?? null;

  const conditions: ReturnType<typeof eq>[] = [
    eq(soaAiSuggestion.orgId, ctx.orgId),
  ];

  if (status) {
    conditions.push(eq(soaAiSuggestion.status, status));
  }
  if (framework) {
    conditions.push(eq(soaAiSuggestion.framework, framework));
  }

  // Get latest analysis run
  const [latestRun] = await db
    .select({ analysisRunId: soaAiSuggestion.analysisRunId })
    .from(soaAiSuggestion)
    .where(eq(soaAiSuggestion.orgId, ctx.orgId))
    .orderBy(desc(soaAiSuggestion.createdAt))
    .limit(1);

  if (!latestRun) {
    return Response.json({
      data: { analysisRunId: null, suggestions: [], totalSuggestions: 0 },
    });
  }

  conditions.push(eq(soaAiSuggestion.analysisRunId, latestRun.analysisRunId));

  const suggestions = await db
    .select()
    .from(soaAiSuggestion)
    .where(and(...conditions))
    .orderBy(
      sql`case ${soaAiSuggestion.priority} when 'critical' then 1 when 'high' then 2 when 'medium' then 3 when 'low' then 4 end`,
      desc(soaAiSuggestion.confidence),
    );

  const gapsByType = {
    not_covered: suggestions.filter((s) => s.gapType === "not_covered").length,
    partial: suggestions.filter((s) => s.gapType === "partial").length,
    full: suggestions.filter((s) => s.gapType === "full").length,
  };

  return Response.json({
    data: {
      analysisRunId: latestRun.analysisRunId,
      totalSuggestions: suggestions.length,
      gapsByType,
      suggestions,
    },
  });
});
