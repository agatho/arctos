// [ARCTOS-FULL-2026-08-31 / WP6 · S05-13.4, S05-06, S05-09, S05-10, S05-12]
//
// The route wrote
//     const translatedText = `[${targetLanguage.toUpperCase()}] ${sourceText}`;
// with `status: "ai_translated"` into the database — a row labelled as an
// AI translation that is not one. The same pattern as S14-02
// (fabricated evidence), only in the translation module. Now a real,
// policy-bound model call.

import { db, eamTranslation } from "@grc/db";
import { requireModule } from "@grc/auth";
import { translateSchema } from "@grc/shared";
import { eq, and } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import {
  aiCompleteGoverned,
  buildTranslatePrompt,
  isAiProvider,
} from "@grc/ai";
import { sanitizeTranslation } from "@grc/shared";
import { loadEamAiConfig } from "../_shared/config";
import {
  aiRateLimit,
  aiErrorResponse,
  aiJson,
} from "../../../ai/_shared/ai-route";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/eam/ai/translate — Translate field(s)
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("eam", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const limited = await aiRateLimit(ctx.userId, {
    bucket: "translate",
    capacity: 5,
    windowSeconds: 300,
  });
  if (limited) return limited;

  const config = await loadEamAiConfig(ctx.orgId);

  if (!config) {
    return Response.json(
      {
        error:
          "AI features require an LLM provider. Configure one in Settings > AI Provider.",
      },
      { status: 503 },
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = translateSchema.safeParse(body);
  if (!parsed.success)
    return Response.json({ error: parsed.error.flatten() }, { status: 422 });

  // Store translation record
  const existing = await db
    .select()
    .from(eamTranslation)
    .where(
      and(
        eq(eamTranslation.entityId, parsed.data.entityId),
        eq(eamTranslation.entityType, parsed.data.entityType),
        eq(eamTranslation.fieldName, parsed.data.fieldName),
        eq(eamTranslation.language, parsed.data.targetLanguage),
      ),
    )
    .limit(1);

  let ai;
  try {
    ai = await aiCompleteGoverned({
      feature: "eam.translate",
      orgId: ctx.orgId,
      userId: ctx.userId,
      entityType: parsed.data.entityType,
      entityId: parsed.data.entityId,
      // EAM field texts regularly contain names of responsible persons.
      containsPersonalData: true,
      requestedProvider: isAiProvider(config.provider) ? config.provider : null,
      messages: buildTranslatePrompt(
        parsed.data.sourceText,
        "de",
        parsed.data.targetLanguage,
      ),
      maxTokens: 4096,
      temperature: 0.1,
    });
  } catch (err) {
    return aiErrorResponse(err, { roles: ctx.roles });
  }

  const translatedText = sanitizeTranslation(ai.text.trim());
  if (!translatedText) {
    return Response.json(
      {
        error: "The model returned no translated text.",
        // [OP-532] The page shows the catalogue sentence of this code.
        detailCode: "ai_output_invalid",
      },
      { status: 422 },
    );
  }

  let result;
  if (existing.length) {
    result = await db
      .update(eamTranslation)
      .set({
        translatedText,
        status: "ai_translated",
        translatedAt: new Date(),
        translatedBy: ctx.userId,
      })
      .where(eq(eamTranslation.id, existing[0].id))
      .returning();
  } else {
    result = await db
      .insert(eamTranslation)
      .values({
        orgId: ctx.orgId,
        entityId: parsed.data.entityId,
        entityType: parsed.data.entityType,
        fieldName: parsed.data.fieldName,
        language: parsed.data.targetLanguage,
        translatedText,
        status: "ai_translated",
        translatedBy: ctx.userId,
      })
      .returning();
  }

  return aiJson(
    {
      ...result[0],
      provider: ai.provider,
      model: ai.model,
    },
    ai.disclosure,
  );
});
