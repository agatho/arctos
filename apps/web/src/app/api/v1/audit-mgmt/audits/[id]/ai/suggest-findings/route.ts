// Audit Overhaul Phase 3: AI finding-suggester from nonconforming checklist items.
//
// [ARCTOS-FULL-2026-08-31 / WP6 · S05-06, S05-09, S05-10, S05-11, S05-12]
// According to the audit this route was the only one of the 23 that
// validated NEITHER the request body NOR the model output. Both are now in
// place: a Zod body schema and `findingSuggestionsSchema` for the output.
// The prompt contains the auditor's notes — free user text, hence the
// data envelope.

import { db, audit } from "@grc/db";
import {
  aiCompleteGoverned,
  buildFindingSuggestionPrompt,
  findingSuggestionsSchema,
  safeJsonParse,
} from "@grc/ai";
import { requireModule } from "@grc/auth";
import { eq, and, isNull, sql } from "drizzle-orm";
import { withAuth, withReadContext } from "@/lib/api";
import { z } from "zod";
import {
  aiRateLimit,
  aiErrorResponse,
  aiJson,
} from "../../../../../ai/_shared/ai-route";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

const schema = z.object({ locale: z.enum(["de", "en"]).optional() });

interface NonconformingRow {
  title: string;
  description: string | null;
  result: string | null;
  notes: string | null;
}

export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "auditor", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const m = await requireModule("audit", ctx.orgId, req.method);
  if (m) return m;

  const limited = await aiRateLimit(ctx.userId);
  if (limited) return limited;

  const body = schema.safeParse(await req.json().catch(() => ({})));
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const locale = body.data.locale ?? "de";

  const { id } = await params;
  const [existing] = await db
    .select({
      id: audit.id,
      title: audit.title,
      scopeFrameworks: audit.scopeFrameworks,
    })
    .from(audit)
    .where(
      and(
        eq(audit.id, id),
        eq(audit.orgId, ctx.orgId),
        isNull(audit.deletedAt),
      ),
    );
  if (!existing)
    return Response.json({ error: "Audit not found" }, { status: 404 });

  // [OP-462] audit_checklist_item has no title/description and links to its
  // checklist via checklist_id; the question and expected evidence fill the
  // prompt fields the AI helper reads as title and description.
  const noncon = (await withReadContext(ctx, async (tx) =>
    tx.execute(sql`
      SELECT ci.question AS title, ci.expected_evidence AS description, ci.result, ci.notes
      FROM audit_checklist ck
      JOIN audit_checklist_item ci ON ci.checklist_id = ck.id
      WHERE ck.audit_id = ${id}
        AND ci.result IN ('minor_nonconformity', 'major_nonconformity', 'observation')
    `),
  )) as unknown as NonconformingRow[];

  if (noncon.length === 0) {
    return Response.json({
      data: {
        suggestions: [],
        note: "No nonconforming items to draft findings from.",
      },
    });
  }

  try {
    const result = await aiCompleteGoverned({
      feature: "audit.suggest_findings",
      orgId: ctx.orgId,
      userId: ctx.userId,
      entityType: "audit",
      entityId: existing.id,
      messages: buildFindingSuggestionPrompt({
        auditTitle: existing.title,
        scopeFrameworks: existing.scopeFrameworks ?? [],
        nonconformingItems: noncon,
        locale,
      }),
      maxTokens: 2500,
      temperature: 0.3,
      parse: (raw) => safeJsonParse(raw),
      outputSchema: findingSuggestionsSchema,
    });

    return aiJson(
      {
        suggestions: result.data.findings,
        provider: result.provider,
        model: result.model,
      },
      result.disclosure,
    );
  } catch (err) {
    return aiErrorResponse(err, { roles: ctx.roles });
  }
});
