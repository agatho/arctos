// AI-Assist #1: POST /api/v1/ai/draft-policy
//
// Drafts a policy/procedure/guideline document from 1-20 framework
// requirements (generic catalog_entry rows). The result is a PROPOSAL
// only — nothing is persisted here; the UI creates the document via
// POST /api/v1/documents after an explicit user click.
//
// Security: catalog texts + user context are passed to the model as
// delimited data (see packages/ai/src/prompts/dms.ts); the AI response
// is parsed with safeJsonParse and validated with Zod — parse failure
// returns 422, never a crash.

import { db, catalog, catalogEntry } from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  aiCompleteGoverned,
  buildPolicyDraftPrompt,
  getAvailableProviders,
  noProviderConfiguredError,
  safeJsonParse,
} from "@grc/ai";
import { aiDraftPolicySchema, aiPolicyDraftResponseSchema } from "@grc/shared";
import { eq, inArray } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { aiRateLimit, aiErrorResponse, aiJson } from "../_shared/ai-route";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "control_owner",
    "dpo",
    "process_owner",
    "ciso",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("dms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const limited = await aiRateLimit(ctx.userId);
  if (limited) return limited;

  const body = aiDraftPolicySchema.safeParse(
    await req.json().catch(() => null),
  );
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  // [WP6 · S05-02] Fail early, before the route does any DB work: if the
  // operator has not enabled any provider at all, the call is hopeless.
  // The actual policy check (org level, jurisdiction, user preference) is
  // done by `aiCompleteGoverned`.
  if (getAvailableProviders().length === 0) {
    return aiErrorResponse(noProviderConfiguredError({ orgId: ctx.orgId }), {
      roles: ctx.roles,
    });
  }

  // Load the requested framework requirements. catalog/catalog_entry are
  // platform-wide reference data (no org_id) — no org filter needed.
  const entries = await db
    .select({
      id: catalogEntry.id,
      code: catalogEntry.code,
      name: catalogEntry.name,
      nameDe: catalogEntry.nameDe,
      description: catalogEntry.description,
      descriptionDe: catalogEntry.descriptionDe,
      frameworkName: catalog.name,
      frameworkNameDe: catalog.nameDe,
    })
    .from(catalogEntry)
    .innerJoin(catalog, eq(catalogEntry.catalogId, catalog.id))
    .where(inArray(catalogEntry.id, body.data.catalogEntryIds));

  if (entries.length === 0) {
    return Response.json(
      { error: "No matching catalog entries found" },
      { status: 404 },
    );
  }

  const preferDe = body.data.language === "de";
  const prompt = buildPolicyDraftPrompt({
    documentCategory: body.data.documentCategory,
    language: body.data.language,
    orgContext: body.data.context ?? null,
    requirements: entries.map((e) => ({
      code: e.code,
      title: (preferDe ? (e.nameDe ?? e.name) : e.name) ?? e.code,
      description: preferDe
        ? (e.descriptionDe ?? e.description)
        : (e.description ?? e.descriptionDe),
      // [OP-527] the framework name in the draft's language
      framework: preferDe
        ? (e.frameworkNameDe ?? e.frameworkName)
        : e.frameworkName,
    })),
  });

  try {
    const result = await aiCompleteGoverned({
      feature: "ai.draft_policy",
      orgId: ctx.orgId,
      userId: ctx.userId,
      messages: prompt,
      maxTokens: 4000,
      temperature: 0.3,
      parse: (raw) => safeJsonParse(raw),
      outputSchema: aiPolicyDraftResponseSchema,
    });

    return aiJson(
      {
        title: result.data.title,
        content: result.data.content,
        coveredRequirements: result.data.coveredRequirements,
        requirements: entries.map((e) => ({ id: e.id, code: e.code })),
        provider: result.provider,
        model: result.model,
      },
      result.disclosure,
    );
  } catch (err) {
    return aiErrorResponse(err, { roles: ctx.roles });
  }
});
