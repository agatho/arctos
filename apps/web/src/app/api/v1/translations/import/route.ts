// Sprint 21: Translation Import API
// POST /api/v1/translations/import — Import XLIFF or CSV translations

import { translationStatus } from "@grc/db";
import {
  xliffImportSchema,
  csvImportSchema,
  TRANSLATABLE_FIELDS,
  ENTITY_TABLE_MAP,
  mergeTranslation,
  computeSourceHash,
  sanitizeTranslation,
} from "@grc/shared";
import { parseXliff, parseCsv } from "@grc/shared";
import { sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-076] The two helper functions
// described their context as `{ …; session: any }` and then passed it on
// to `withAuditContext`, which expects the full context. The type for it
// already exists.
import type { ApiContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// #CRIT-SEC-XLIFF-SQLI: hoisted to module scope so both
// handleXliffImport and handleCsvImport see it (the previous local
// declaration in handleXliffImport was out of scope in the CSV
// handler — caught by tsc on PR review).
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const url = new URL(req.url);
  const format = url.searchParams.get("format") ?? "xliff";

  const rawBody = await req.json();

  if (format === "csv") {
    return handleCsvImport(ctx, rawBody);
  }

  return handleXliffImport(ctx, rawBody);
});
async function handleXliffImport(ctx: ApiContext, rawBody: unknown) {
  const body = xliffImportSchema.safeParse(rawBody);
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  // Size check: 50MB max
  if (body.data.content.length > 52_428_800) {
    return Response.json({ error: "Payload too large" }, { status: 413 });
  }

  let doc;
  try {
    doc = parseXliff(body.data.content);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to parse XLIFF";
    return Response.json(
      { error: message, code: "write_failed" },
      { status: 422 },
    );
  }

  const targetLanguage = doc.targetLanguage;
  let imported = 0;
  let skipped = 0;
  const conflicts = 0;
  // [OP-506] `code` is what the page shows (translated); `error` stays for
  // API clients.
  const errors: Array<{
    unitId: string;
    error: string;
    code: "invalid_target" | "entity_not_found" | "write_failed";
  }> = [];

  if (body.data.dryRun) {
    // Dry run: just count what would be imported
    for (const unit of doc.units) {
      if (!unit.target || unit.target.trim() === "") {
        skipped++;
        continue;
      }
      const fields = TRANSLATABLE_FIELDS[unit.entityType];
      if (!fields || !fields.includes(unit.field)) {
        errors.push({
          unitId: unit.id,
          error: "Invalid entity type or field",
          code: "invalid_target",
        });
        continue;
      }
      imported++;
    }

    return Response.json({
      data: {
        dryRun: true,
        totalUnits: doc.units.length,
        imported,
        skipped,
        conflicts,
        errors,
      },
    });
  }

  // #CRIT-SEC-XLIFF-SQLI (historic): entityId comes directly from the
  // XLIFF <trans-unit id="..."> attribute, which parseXliff unescapeXml-
  // decodes — resurrecting &apos; → ' and defeating a manual quote-escape.
  // UUID_RE (module-scoped above) guards every entityId; tableName + field
  // are allow-listed via ENTITY_TABLE_MAP / TRANSLATABLE_FIELDS.
  //
  // #S04-07 (ARCTOS-FULL-2026-08-31, Low): those allowlists made the code
  // safe, but the *mechanism* was `sql.raw` with hand-written `''`
  // escaping and interpolated session UUIDs — a latent SQLi that only one
  // careless future edit away from being real (the comment above documents
  // exactly such a near-miss). The statements below now use parameterized
  // `sql\`\`` templates with `sql.identifier()` for the allow-listed table
  // and column names, so no user- or session-derived value is ever
  // concatenated into SQL text. The allowlists remain as defence in depth.

  // Actual import
  await withAuditContext(ctx, async (tx) => {
    for (const unit of doc.units) {
      if (!unit.target || unit.target.trim() === "") {
        skipped++;
        continue;
      }

      const tableName = ENTITY_TABLE_MAP[unit.entityType];
      const fields = TRANSLATABLE_FIELDS[unit.entityType];
      if (!tableName || !fields || !fields.includes(unit.field)) {
        errors.push({
          unitId: unit.id,
          error: "Invalid entity type or field",
          code: "invalid_target",
        });
        continue;
      }

      if (!UUID_RE.test(unit.entityId)) {
        errors.push({
          unitId: unit.id,
          error: "Invalid entityId — must be a UUID",
          code: "invalid_target",
        });
        continue;
      }

      try {
        // Fetch current field value
        // #S04-07 (ARCTOS-FULL-2026-08-31): identifiers now go through
        // `sql.identifier()` and every VALUE is a bound parameter, so the
        // manual `''`-escaping and the interpolated org/user UUIDs are gone.
        // The allowlists (ENTITY_TABLE_MAP / TRANSLATABLE_FIELDS) and the
        // UUID_RE guard stay as the outer layer — this change removes the
        // regression risk that the previous string concatenation carried.
        const skipOrgFilter =
          tableName === "risk_catalog_entry" ||
          tableName === "control_catalog_entry";
        const orgCondition = skipOrgFilter
          ? sql``
          : sql` AND org_id = ${ctx.orgId}::uuid`;

        const existingResult = await tx.execute(
          sql`SELECT ${sql.identifier(unit.field)} FROM ${sql.identifier(tableName)} WHERE id = ${unit.entityId}::uuid${orgCondition} AND deleted_at IS NULL LIMIT 1`,
        );

        const existingRows = existingResult as unknown as Record<
          string,
          unknown
        >[];
        if (!existingRows || existingRows.length === 0) {
          errors.push({
            unitId: unit.id,
            error: "Entity not found",
            code: "entity_not_found",
          });
          continue;
        }

        const currentField = existingRows[0][unit.field] as Record<
          string,
          string
        > | null;
        const sanitized = sanitizeTranslation(unit.target);
        const merged = mergeTranslation(
          currentField,
          targetLanguage,
          sanitized,
        );

        // Update entity field
        await tx.execute(
          sql`UPDATE ${sql.identifier(tableName)} SET ${sql.identifier(unit.field)} = ${JSON.stringify(merged)}::jsonb, updated_at = now(), updated_by = ${ctx.userId}::uuid WHERE id = ${unit.entityId}::uuid${orgCondition}`,
        );

        // Upsert translation_status
        const hash = computeSourceHash(sanitized);
        await tx
          .insert(translationStatus)
          .values({
            orgId: ctx.orgId,
            entityType: unit.entityType,
            entityId: unit.entityId,
            field: unit.field,
            language: targetLanguage,
            status: "verified",
            method: "xliff_import",
            translatedBy: ctx.userId,
            translatedAt: new Date(),
            sourceHash: hash,
            createdBy: ctx.userId,
            updatedBy: ctx.userId,
          })
          .onConflictDoUpdate({
            target: [
              translationStatus.orgId,
              translationStatus.entityType,
              translationStatus.entityId,
              translationStatus.field,
              translationStatus.language,
            ],
            set: {
              status: "verified",
              method: "xliff_import",
              translatedBy: ctx.userId,
              translatedAt: new Date(),
              sourceHash: hash,
              updatedBy: ctx.userId,
              updatedAt: new Date(),
            },
          });

        imported++;
      } catch (err) {
        const message = err instanceof Error ? err.message : "Import failed";
        errors.push({ unitId: unit.id, error: message, code: "write_failed" });
      }
    }
  });

  return Response.json({
    data: {
      dryRun: false,
      totalUnits: doc.units.length,
      imported,
      skipped,
      conflicts,
      errors,
    },
  });
}

async function handleCsvImport(ctx: ApiContext, rawBody: unknown) {
  const body = csvImportSchema.safeParse(rawBody);
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  let csvData;
  try {
    csvData = parseCsv(body.data.content);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to parse CSV";
    return Response.json(
      { error: message, code: "write_failed" },
      { status: 422 },
    );
  }

  const { targetLanguage, rows } = csvData;
  let imported = 0;
  let skipped = 0;
  // [OP-506] `code` is what the page shows (translated); `error` stays for
  // API clients.
  const errors: Array<{
    unitId: string;
    error: string;
    code: "invalid_target" | "entity_not_found" | "write_failed";
  }> = [];

  if (body.data.dryRun) {
    for (const row of rows) {
      if (!row.target || row.target.trim() === "") {
        skipped++;
        continue;
      }
      const fields = TRANSLATABLE_FIELDS[row.entityType];
      if (!fields || !fields.includes(row.field)) {
        errors.push({
          unitId: row.id,
          error: "Invalid entity type or field",
          code: "invalid_target",
        });
        continue;
      }
      imported++;
    }

    return Response.json({
      data: { dryRun: true, totalRows: rows.length, imported, skipped, errors },
    });
  }

  await withAuditContext(ctx, async (tx) => {
    for (const row of rows) {
      if (!row.target || row.target.trim() === "") {
        skipped++;
        continue;
      }

      const tableName = ENTITY_TABLE_MAP[row.entityType];
      const fields = TRANSLATABLE_FIELDS[row.entityType];
      if (!tableName || !fields || !fields.includes(row.field)) {
        errors.push({
          unitId: row.id,
          error: "Invalid entity type or field",
          code: "invalid_target",
        });
        continue;
      }

      // #CRIT-SEC-XLIFF-SQLI: same UUID guard for the CSV-import path.
      if (!UUID_RE.test(row.entityId)) {
        errors.push({
          unitId: row.id,
          error: "Invalid entityId — must be a UUID",
          code: "invalid_target",
        });
        continue;
      }

      try {
        // #S04-07 (ARCTOS-FULL-2026-08-31): identifiers now go through
        // `sql.identifier()` and every VALUE is a bound parameter, so the
        // manual `''`-escaping and the interpolated org/user UUIDs are gone.
        // The allowlists (ENTITY_TABLE_MAP / TRANSLATABLE_FIELDS) and the
        // UUID_RE guard stay as the outer layer — this change removes the
        // regression risk that the previous string concatenation carried.
        const skipOrgFilter =
          tableName === "risk_catalog_entry" ||
          tableName === "control_catalog_entry";
        const orgCondition = skipOrgFilter
          ? sql``
          : sql` AND org_id = ${ctx.orgId}::uuid`;

        const existingResult = await tx.execute(
          sql`SELECT ${sql.identifier(row.field)} FROM ${sql.identifier(tableName)} WHERE id = ${row.entityId}::uuid${orgCondition} AND deleted_at IS NULL LIMIT 1`,
        );

        const existingRows = existingResult as unknown as Record<
          string,
          unknown
        >[];
        if (!existingRows || existingRows.length === 0) {
          errors.push({
            unitId: row.id,
            error: "Entity not found",
            code: "entity_not_found",
          });
          continue;
        }

        const currentField = existingRows[0][row.field] as Record<
          string,
          string
        > | null;
        const sanitized = sanitizeTranslation(row.target);
        const merged = mergeTranslation(
          currentField,
          targetLanguage,
          sanitized,
        );

        await tx.execute(
          sql`UPDATE ${sql.identifier(tableName)} SET ${sql.identifier(row.field)} = ${JSON.stringify(merged)}::jsonb, updated_at = now(), updated_by = ${ctx.userId}::uuid WHERE id = ${row.entityId}::uuid${orgCondition}`,
        );

        const hash = computeSourceHash(sanitized);
        await tx
          .insert(translationStatus)
          .values({
            orgId: ctx.orgId,
            entityType: row.entityType,
            entityId: row.entityId,
            field: row.field,
            language: targetLanguage,
            status: "verified",
            method: "csv_import",
            translatedBy: ctx.userId,
            translatedAt: new Date(),
            sourceHash: hash,
            createdBy: ctx.userId,
            updatedBy: ctx.userId,
          })
          .onConflictDoUpdate({
            target: [
              translationStatus.orgId,
              translationStatus.entityType,
              translationStatus.entityId,
              translationStatus.field,
              translationStatus.language,
            ],
            set: {
              status: "verified",
              method: "csv_import",
              translatedBy: ctx.userId,
              translatedAt: new Date(),
              sourceHash: hash,
              updatedBy: ctx.userId,
              updatedAt: new Date(),
            },
          });

        imported++;
      } catch (err) {
        const message = err instanceof Error ? err.message : "Import failed";
        errors.push({ unitId: row.id, error: message, code: "write_failed" });
      }
    }
  });

  return Response.json({
    data: { dryRun: false, totalRows: rows.length, imported, skipped, errors },
  });
}
