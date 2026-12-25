// Sprint 21: AI Translation API
// POST /api/v1/translations/ai-translate
//
// [ARCTOS-FULL-2026-08-31 / WP6 · S05-04 (High), S05-06, S05-09,
//  S05-10, S05-11, S05-12, S05-18, S05-19]
//
// ── S05-04: the data loss
//
// The route wrote a JSONB object into the DOMAIN COLUMN:
//     UPDATE "control" SET "title" = '{"en":"…"}'::jsonb WHERE …
// All ten addressed columns are `varchar`/`text`; Postgres casts
// silently in assignment context. `mergeTranslation()` received a string
// instead of an object, discarded it and put in only the translation
// — the original German title of a risk, a control, a finding or a
// security incident was gone after a single ordinary click.
//
// This route NO LONGER writes into the domain column. Translations
// live in `entity_translation` (Migration 0416), together with the
// source text they were translated from. Translating can structurally
// no longer lose the original text.
//
// ── S05-19: the latent cross-tenant write
//
// For `risk_catalog_entry`/`control_catalog_entry` — global, without
// `org_id`, without RLS — the old code switched off the org filter and
// would have overwritten the cross-tenant catalogue text as soon as the
// schema drift is fixed. In `entity_translation` every row carries an
// `org_id`: a tenant translates the catalogue for itself.
//
// ── S05-11: the logging was broken
//
// The old INSERT named `prompt_type` and `provider` — neither exists
// in `ai_prompt_log` — and left out three NOT NULL columns. The
// `catch {}` swallowed the error with the comment "table may not
// exist"; the table existed. AI translations were never logged.
// Logging now runs through `aiCompleteGoverned` and records the
// provider and jurisdiction as well.

import { db } from "@grc/db";
import {
  TRANSLATABLE_FIELDS,
  ENTITY_TABLE_MAP,
  aiTranslateSchema,
  computeSourceHash,
  resolveField,
  sanitizeTranslation,
  translationSourceColumn,
  translationEntityHasOrgId,
} from "@grc/shared";
import {
  aiCompleteGoverned,
  buildTranslatePrompt,
  buildBatchTranslatePrompt,
  parseBatchTranslateResponse,
} from "@grc/ai";
import { sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { aiRateLimit, aiErrorResponse } from "../../ai/_shared/ai-route";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "control_owner",
    "process_owner",
    "dpo",
  );
  if (ctx instanceof Response) return ctx;

  // [S05-10] The route loops over all target languages with maxTokens 8192
  // per language and had no rate limit. Its own, narrow bucket.
  const limited = await aiRateLimit(ctx.userId, {
    bucket: "translate",
    capacity: 5,
    windowSeconds: 300,
  });
  if (limited) return limited;

  const body = aiTranslateSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const { entityType, entityId, targetLanguages, sourceLanguage } = body.data;

  const tableName = ENTITY_TABLE_MAP[entityType];
  const allTranslatableFields = TRANSLATABLE_FIELDS[entityType];
  if (!tableName || !allTranslatableFields) {
    return Response.json(
      { error: "Entity type not translatable" },
      { status: 400 },
    );
  }

  const fieldsToTranslate = body.data.fields
    ? body.data.fields.filter((f) => allTranslatableFields.includes(f))
    : allTranslatableFields;

  if (fieldsToTranslate.length === 0) {
    return Response.json(
      { error: "No valid translatable fields specified" },
      { status: 422 },
    );
  }

  const hasOrgId = translationEntityHasOrgId(entityType);
  const orgFilter = hasOrgId ? sql` AND org_id = ${ctx.orgId}` : sql``;
  const softDeleteFilter = hasOrgId ? sql` AND deleted_at IS NULL` : sql``;

  // Physische Spaltennamen (S05-19: `title` vs. `title_de` in den
  // Katalogtabellen). Beide Seiten stammen aus Allowlists.
  const columnByField = new Map(
    allTranslatableFields.map((f) => [
      f,
      translationSourceColumn(entityType, f),
    ]),
  );
  const fieldSelects = allTranslatableFields.map((f) =>
    sql.raw(`"${columnByField.get(f)}" AS "${f}"`),
  );

  const entityResult = await db.execute(
    sql`SELECT id, ${sql.join(fieldSelects, sql`, `)} FROM ${sql.raw(`"${tableName}"`)} WHERE id = ${entityId}${orgFilter}${softDeleteFilter} LIMIT 1`,
  );

  const entityRows = entityResult as unknown as Record<string, unknown>[];
  if (!entityRows || entityRows.length === 0) {
    return Response.json({ error: "Entity not found" }, { status: 404 });
  }

  const entity = entityRows[0];
  const orgDefaultLang = sourceLanguage ?? "de";

  const sourceTexts: Record<string, string> = {};
  for (const field of fieldsToTranslate) {
    const text = resolveField(
      entity[field] as Record<string, string> | string | null,
      orgDefaultLang,
      orgDefaultLang,
    );
    if (text) sourceTexts[field] = text;
  }

  if (Object.keys(sourceTexts).length === 0) {
    return Response.json(
      { error: "No source content to translate" },
      { status: 422 },
    );
  }

  const translations: Record<string, Record<string, string>> = {};
  const failures: Record<string, string> = {};
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let provider: string | null = null;
  let model: string | null = null;
  let disclosure: unknown = null;
  let policyError: unknown = null;

  const singleField = Object.keys(sourceTexts).length === 1;

  for (const targetLang of targetLanguages) {
    if (targetLang === orgDefaultLang) continue;
    if (policyError) break;

    try {
      const messages = singleField
        ? buildTranslatePrompt(
            Object.values(sourceTexts)[0],
            orgDefaultLang,
            targetLang,
          )
        : buildBatchTranslatePrompt(sourceTexts, orgDefaultLang, targetLang);

      const result = await aiCompleteGoverned({
        feature: "translations.ai_translate",
        orgId: ctx.orgId,
        userId: ctx.userId,
        entityType,
        entityId,
        // Titles and descriptions of findings and security incidents
        // regularly contain personal names.
        containsPersonalData: true,
        messages,
        maxTokens: singleField ? 4096 : 8192,
        temperature: 0.1,
      });

      const translatedTexts = singleField
        ? {
            [Object.keys(sourceTexts)[0]]: sanitizeTranslation(
              result.text.trim(),
            ),
          }
        : Object.fromEntries(
            Object.entries(
              parseBatchTranslateResponse(
                result.text,
                Object.keys(sourceTexts),
              ),
            ).map(([k, v]) => [k, sanitizeTranslation(String(v))]),
          );

      totalInputTokens += result.usage?.inputTokens ?? 0;
      totalOutputTokens += result.usage?.outputTokens ?? 0;
      provider = result.provider;
      model = result.model;
      disclosure = result.disclosure;
      translations[targetLang] = translatedTexts;
    } catch (err) {
      // A policy violation affects ALL target languages — abort instead
      // of trying them one by one.
      if (
        err instanceof Error &&
        (err.name === "AiPolicyViolationError" ||
          err.name === "AiOutputInvalidError")
      ) {
        if (err.name === "AiPolicyViolationError") {
          policyError = err;
          continue;
        }
      }
      failures[targetLang] =
        err instanceof Error ? err.message : "Translation failed";
    }
  }

  if (policyError && Object.keys(translations).length === 0) {
    return aiErrorResponse(policyError, { roles: ctx.roles });
  }

  // Save — exclusively into `entity_translation`. The domain column is
  // NOT touched (S05-04).
  await withAuditContext(ctx, async (tx) => {
    for (const [targetLang, translatedFields] of Object.entries(translations)) {
      for (const [field, translatedText] of Object.entries(translatedFields)) {
        const sourceValue = sourceTexts[field] ?? "";
        if (!translatedText) continue;
        await tx.execute(sql`
          INSERT INTO entity_translation (
            org_id, entity_type, entity_id, field, language,
            value, source_language, source_value, source_hash,
            method, status, provider, model, created_by, updated_by
          ) VALUES (
            ${ctx.orgId}::uuid, ${entityType}, ${entityId}::uuid, ${field},
            ${targetLang}, ${translatedText}, ${orgDefaultLang},
            ${sourceValue}, ${computeSourceHash(sourceValue)},
            'ai', 'draft_translation', ${provider}, ${model},
            ${ctx.userId}::uuid, ${ctx.userId}::uuid
          )
          ON CONFLICT (org_id, entity_type, entity_id, field, language)
          DO UPDATE SET
            value = EXCLUDED.value,
            source_language = EXCLUDED.source_language,
            source_value = EXCLUDED.source_value,
            source_hash = EXCLUDED.source_hash,
            method = 'ai',
            status = 'draft_translation',
            provider = EXCLUDED.provider,
            model = EXCLUDED.model,
            updated_by = EXCLUDED.updated_by,
            updated_at = now()
        `);
      }
    }
  });

  return Response.json({
    data: {
      translations,
      failures,
      tokensUsed: { input: totalInputTokens, output: totalOutputTokens },
      provider,
      model,
      // The original text stays where it is — that is the promise the
      // old implementation broke.
      sourceFieldsPreserved: true,
      aiDisclosure: disclosure,
    },
  });
});
