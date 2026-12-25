// Sprint 19: Row validation engine — Zod schema per row, required fields,
// enum checking, FK resolution, duplicate detection

import { db } from "@grc/db";
import { sql } from "drizzle-orm";
import type {
  FKRule,
  ImportErrorCode,
  ImportErrorParams,
  ValidationError,
  ValidationResult,
} from "@grc/shared";
import type { OutputLocale } from "@/lib/output-locale";
import { getEntityDefinition } from "./entity-registry";
import { applyMapping } from "./column-mapper";
import { importErrorText } from "./import-labels";

/**
 * [OP-497] An import error: a stable `code` + `params` the page renders in
 * its language, and `error`, the same message in the language of the
 * request (kept for API compatibility and in the stored job).
 */
function importError(
  locale: OutputLocale,
  entityType: string,
  row: number,
  code: ImportErrorCode,
  params: ImportErrorParams,
  field?: string,
): ValidationError {
  return {
    row,
    ...(field ? { field } : {}),
    code,
    params,
    error: importErrorText(locale, entityType, code, params),
  };
}

/**
 * [OP-497] A row that cannot be imported, carrying its error code; thrown by
 * `resolveFKsForRow` and logged by the executor.
 */
export class ImportRowError extends Error {
  constructor(
    readonly code: ImportErrorCode,
    readonly params: ImportErrorParams,
    message: string,
  ) {
    super(message);
    this.name = "ImportRowError";
  }
}

/**
 * Validate all rows against entity definition rules.
 * Returns a summary with errors per row.
 */
export async function validateRows(
  rows: Record<string, string>[],
  mapping: Record<string, string | null>,
  entityType: string,
  orgId: string,
  locale: OutputLocale = "de",
): Promise<ValidationResult> {
  const def = getEntityDefinition(entityType);
  if (!def) {
    throw new Error(`Unknown entity type: ${entityType}`);
  }

  const errors: ValidationError[] = [];
  const err = (
    row: number,
    code: ImportErrorCode,
    params: ImportErrorParams,
    field?: string,
  ) => importError(locale, def.key, row, code, params, field);
  const seenKeys = new Map<string, number>();
  const previewRows: Record<string, unknown>[] = [];

  for (let i = 0; i < rows.length; i++) {
    const rowNum = i + 1;
    const rawRow = rows[i];
    const mapped = applyMapping(rawRow, mapping);

    // 1. Required field check
    for (const reqField of def.requiredFields) {
      const value = mapped[reqField.name];
      if (!value || value.trim() === "") {
        errors.push(
          err(rowNum, "required", { field: reqField.name }, reqField.name),
        );
      }
    }

    // 2. Type/enum validation per field
    const allFields = [...def.requiredFields, ...def.optionalFields];
    for (const field of allFields) {
      const value = mapped[field.name];
      if (!value || value.trim() === "") continue;

      if (field.type === "enum" && field.enumValues) {
        if (!field.enumValues.includes(value)) {
          errors.push(
            err(
              rowNum,
              "invalidEnum",
              {
                field: field.name,
                value,
                allowed: field.enumValues.join(", "),
              },
              field.name,
            ),
          );
        }
      }

      if (field.type === "integer") {
        const num = Number(value);
        if (!Number.isInteger(num)) {
          errors.push(
            err(
              rowNum,
              "invalidInteger",
              { field: field.name, value },
              field.name,
            ),
          );
        } else {
          if (field.min !== undefined && num < field.min) {
            errors.push(
              err(
                rowNum,
                "belowMin",
                { field: field.name, value: num, min: field.min },
                field.name,
              ),
            );
          }
          if (field.max !== undefined && num > field.max) {
            errors.push(
              err(
                rowNum,
                "aboveMax",
                { field: field.name, value: num, max: field.max },
                field.name,
              ),
            );
          }
        }
      }

      if (field.type === "number") {
        if (isNaN(Number(value))) {
          errors.push(
            err(
              rowNum,
              "invalidNumber",
              { field: field.name, value },
              field.name,
            ),
          );
        }
      }

      if (field.type === "boolean") {
        const lower = value.toLowerCase();
        if (
          !["true", "false", "1", "0", "ja", "nein", "yes", "no"].includes(
            lower,
          )
        ) {
          errors.push(
            err(
              rowNum,
              "invalidBoolean",
              { field: field.name, value },
              field.name,
            ),
          );
        }
      }

      if (field.type === "date") {
        const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
        if (!dateRegex.test(value)) {
          errors.push(
            err(
              rowNum,
              "invalidDate",
              { field: field.name, value },
              field.name,
            ),
          );
        }
      }
    }

    // 3. FK resolution validation
    for (const rule of def.fkResolutionRules) {
      const value = mapped[rule.field];
      if (!value || value.trim() === "") continue;

      const result = await resolveFK(rule, value, orgId);
      if (!result.success) {
        errors.push(
          err(rowNum, result.code ?? "fkError", result.params, rule.field),
        );
      }
    }

    // 4. Duplicate detection within file
    const uniqueKeyValues = def.uniqueKey
      .filter((k) => k !== "org_id")
      .map((k) => {
        // Try camelCase and snake_case
        return (mapped[k] ?? "").toLowerCase();
      })
      .join("|");

    if (uniqueKeyValues) {
      const existingRow = seenKeys.get(uniqueKeyValues);
      if (existingRow !== undefined) {
        errors.push(err(rowNum, "duplicateInFile", { otherRow: existingRow }));
      } else {
        seenKeys.set(uniqueKeyValues, rowNum);
      }
    }

    // 5. Duplicate detection against existing DB data
    const titleField = def.uniqueKey.find((k) => k !== "org_id") ?? "title";
    const titleValue = mapped[titleField];
    if (titleValue) {
      const existing = await checkDuplicateInDb(
        def.tableName,
        titleField,
        titleValue,
        orgId,
      );
      if (existing) {
        errors.push(err(rowNum, "duplicateInDb", { value: titleValue }));
      }
    }

    // Collect preview (first 10)
    if (i < 10) {
      previewRows.push(mapped);
    }
  }

  const errorRowNums = new Set(errors.map((e) => e.row));

  return {
    totalRows: rows.length,
    validRows: rows.length - errorRowNums.size,
    errorRows: errorRowNums.size,
    errors,
    previewRows,
  };
}

// ──────────────────────────────────────────────────────────────
// FK Resolution
// ──────────────────────────────────────────────────────────────

interface FKResolutionResult {
  success: boolean;
  id?: string;
  /** English technical message (logs, thrown errors). */
  error: string;
  /** [OP-497] Code + params of a failed resolution, for localised output. */
  code?: ImportErrorCode;
  params: ImportErrorParams;
}

export async function resolveFK(
  rule: FKRule,
  value: string,
  orgId: string,
): Promise<FKResolutionResult> {
  try {
    const matchCondition =
      rule.matchType === "ilike"
        ? sql`LOWER(${sql.raw(rule.lookupField)}) = LOWER(${value})`
        : sql`${sql.raw(rule.lookupField)} = ${value}`;

    // For user table, no org_id filter needed (users are global)
    const orgFilter =
      rule.lookupTable === "user" ? sql`1=1` : sql`org_id = ${orgId}`;

    const result = await db.execute(
      sql`SELECT id FROM ${sql.raw(rule.lookupTable)}
          WHERE ${matchCondition}
          AND ${orgFilter}
          LIMIT 3`,
    );

    const rows = result as unknown as { id: string }[];

    if (rows.length === 0) {
      return {
        success: false,
        error: `No match found for '${value}' in ${rule.lookupTable}`,
        code: "fkNoMatch",
        params: { field: rule.field, value, table: rule.lookupTable },
      };
    }

    if (rows.length > 1) {
      return {
        success: false,
        error: `Ambiguous: ${rows.length} matches found for '${value}' in ${rule.lookupTable}`,
        code: "fkAmbiguous",
        params: {
          field: rule.field,
          value,
          table: rule.lookupTable,
          count: rows.length,
        },
      };
    }

    return { success: true, id: rows[0].id, error: "", params: {} };
  } catch (err) {
    return {
      success: false,
      error: `FK resolution error: ${err instanceof Error ? err.message : String(err)}`,
      code: "fkError",
      params: { field: rule.field },
    };
  }
}

/**
 * Resolve all FK fields in a mapped row. Returns the row with FK fields
 * replaced by resolved UUIDs.
 */
export async function resolveFKsForRow(
  mapped: Record<string, string>,
  fkRules: FKRule[],
  orgId: string,
): Promise<Record<string, unknown>> {
  const resolved: Record<string, unknown> = { ...mapped };

  for (const rule of fkRules) {
    const value = mapped[rule.field];
    if (!value || value.trim() === "") {
      delete resolved[rule.field];
      continue;
    }

    const result = await resolveFK(rule, value, orgId);
    if (result.success && result.id) {
      // Replace the text field with the resolved UUID
      // Map field name to the FK column (e.g. owner_email → owner_id)
      const fkColumnName = rule.field
        .replace(/_email$/, "_id")
        .replace(/_name$/, "_id");
      resolved[fkColumnName] = result.id;
      delete resolved[rule.field];
    } else {
      throw new ImportRowError(
        result.code ?? "fkError",
        result.params,
        `Row FK resolution failed: ${result.error}`,
      );
    }
  }

  return resolved;
}

// ──────────────────────────────────────────────────────────────
// Duplicate detection in DB
// ──────────────────────────────────────────────────────────────

async function checkDuplicateInDb(
  tableName: string,
  field: string,
  value: string,
  orgId: string,
): Promise<boolean> {
  try {
    const result = await db.execute(
      sql`SELECT id FROM ${sql.raw(tableName)}
          WHERE LOWER(${sql.raw(field)}) = LOWER(${value})
          AND org_id = ${orgId}
          LIMIT 1`,
    );
    return (result as unknown as unknown[]).length > 0;
  } catch {
    // Table might not have the field, ignore
    return false;
  }
}

/**
 * Parse boolean-like strings to actual booleans.
 */
export function parseBooleanValue(value: string): boolean {
  const lower = value.toLowerCase().trim();
  return ["true", "1", "ja", "yes"].includes(lower);
}
