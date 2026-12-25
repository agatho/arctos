// Sprint 19: Generic export engine — CSV + Excel (ExcelJS) + filter passthrough

import { db } from "@grc/db";
import { sql } from "drizzle-orm";
import type { EntityDefinition } from "@grc/shared";
import { getEntityDefinition } from "./entity-registry";
import { importCatalogue, importFieldLabel } from "./import-labels";
import {
  objectsToCsv,
  escapeCsvField,
  sanitizeCsvValue,
} from "./csv-sanitizer";
import type { OutputLocale } from "@/lib/output-locale";
import {
  outputFormatter,
  outputLabel,
  outputTranslator,
} from "@/lib/output-i18n";

const MAX_EXPORT_ROWS = 5000;
const BACKGROUND_THRESHOLD = 1000;

export interface ExportResult {
  data: Buffer;
  contentType: string;
  fileName: string;
  rowCount: number;
}

/** Query parameters that steer an export and are never column filters. */
export const EXPORT_CONTROL_PARAMS = ["format", "page", "limit", "lang"];

/**
 * [OP-497] How a column value is written for a reader: an enum label from a
 * catalogue vocabulary (path in common.json), a calendar day, a timestamp,
 * a yes/no, or a number. Columns not listed are written as stored.
 */
type ColumnKind = { enum: string } | "day" | "dateTime" | "bool" | "number";

const COLUMN_KINDS: Record<string, Record<string, ColumnKind>> = {
  risk: {
    riskCategory: { enum: "risk.category" },
    riskSource: { enum: "risk.source" },
    status: { enum: "risk.status" },
    treatmentStrategy: { enum: "risk.treatment" },
    createdAt: "dateTime",
  },
  control: {
    controlType: { enum: "controls.type" },
    status: { enum: "controls.status" },
    frequency: { enum: "controls.frequency" },
    automationLevel: { enum: "controls.automation" },
    createdAt: "dateTime",
  },
  asset: { assetTier: { enum: "assets.tiers" }, createdAt: "dateTime" },
  vendor: {
    category: { enum: "tprm.category" },
    tier: { enum: "tprm.tier" },
    status: { enum: "tprm.status" },
    createdAt: "dateTime",
  },
  contract: {
    contractType: { enum: "contracts.type" },
    status: { enum: "contracts.status" },
    startDate: "day",
    endDate: "day",
    totalValue: "number",
    createdAt: "dateTime",
  },
  incident: {
    severity: { enum: "isms.incidentSeverity" },
    status: { enum: "isms.incidentStatus" },
    detectedAt: "dateTime",
    createdAt: "dateTime",
  },
  process: {
    status: { enum: "process.status" },
    isEssential: "bool",
    createdAt: "dateTime",
  },
  ropa_entry: {
    legalBasis: { enum: "enums.legalBasis" },
    status: { enum: "dpms.ropa.status" },
    internationalTransfer: "bool",
    createdAt: "dateTime",
  },
  bia: { status: { enum: "bcms.bia.status" }, createdAt: "dateTime" },
  finding: {
    severity: { enum: "findings.severity" },
    status: { enum: "findings.status" },
    createdAt: "dateTime",
  },
};

/** The export columns of `def` with headers in `locale`. */
function localisedColumns(
  def: EntityDefinition,
  locale: OutputLocale,
): { key: string; header: string }[] {
  const t = outputTranslator(locale, `serverOutput.exports.columns.${def.key}`);
  return def.exportColumns.map((col) => ({
    key: col.key,
    header: t.has(col.key) ? t(col.key) : col.header,
  }));
}

function rawValue(row: Record<string, unknown>, key: string): unknown {
  const snakeKey = key.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
  return row[key] ?? row[snakeKey] ?? "";
}

/**
 * [OP-497] A column value as text for a reader in `locale` (CSV, PDF).
 * Unknown enum values stay as stored.
 */
function formatExportValue(
  entityKey: string,
  columnKey: string,
  value: unknown,
  locale: OutputLocale,
): string {
  if (value === null || value === undefined || value === "") return "";
  const kind = COLUMN_KINDS[entityKey]?.[columnKey];
  const f = outputFormatter(locale);
  const asDate = value instanceof Date ? value : String(value);
  if (kind === "day") return f.day(asDate);
  if (kind === "dateTime") return f.dateTime(asDate);
  if (kind === "bool") return f.yesNo(value === true || value === "true");
  if (kind === "number") return f.number(String(value));
  if (kind && typeof kind === "object") {
    return outputLabel(locale, kind.enum, String(value), String(value));
  }
  if (value instanceof Date) return f.dateTime(value);
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/**
 * Export entities with format negotiation and filter passthrough.
 * Supports csv, xlsx and pdf. [OP-497] Headers, enum values, dates and
 * yes/no are written in `locale` (the requesting user's, resolved by the
 * route).
 */
export async function exportEntities(
  entityType: string,
  format: string,
  filters: Record<string, string>,
  orgId: string,
  locale: OutputLocale = "de",
): Promise<ExportResult> {
  const def = getEntityDefinition(entityType);
  if (!def) {
    throw new Error(`Unknown entity type: ${entityType}`);
  }

  // Fetch data with filters
  const data = await fetchEntityData(def, filters, orgId);
  const timestamp = new Date().toISOString().slice(0, 10);
  const baseFileName = `${entityType}-export-${timestamp}`;

  switch (format) {
    case "csv":
      return generateCsvExport(data, def, baseFileName, locale);
    case "xlsx":
      return generateExcelExport(data, def, baseFileName, locale);
    case "pdf":
      // #WAVE21-B9: was returning CSV — Wave-21 QA found this on
      // GET /api/v1/export/risk?format=pdf. The pdfkit library is
      // already wired up via apps/web/src/lib/pdf.ts (used by the
      // /reports/* routes); we re-shape the entity rows into a
      // single-section structured PDF and let pdfkit do the rest.
      return generatePdfExport(data, def, baseFileName, locale);
    default:
      throw new Error(`Unsupported format: ${format}`);
  }
}

/**
 * Generate PDF export buffer using the structured-PDF helper that
 * already powers /reports/* exports. One section per export, with
 * a tabular row-set. (Wave-21-B9.)
 */
async function generatePdfExport(
  data: Record<string, unknown>[],
  def: EntityDefinition,
  baseFileName: string,
  locale: OutputLocale,
): Promise<ExportResult> {
  // Lazy import keeps pdfkit out of the export-engine module's
  // top-level dependency graph (CSV + XLSX are the hot path).
  const { renderStructuredPdfBuffer } = await import("../pdf");
  const columns = localisedColumns(def, locale);
  const headers = columns.map((c) => c.header);
  const rows = data.map((row) =>
    columns.map((col) =>
      formatExportValue(def.key, col.key, rawValue(row, col.key), locale),
    ),
  );
  const t = outputTranslator(locale, "serverOutput.exports.engine");
  const entityLabel = outputLabel(
    locale,
    "auditLabels.entities",
    def.key,
    def.key,
  );

  const buffer = await renderStructuredPdfBuffer({
    locale,
    title: t("pdfTitle", { entity: entityLabel }),
    subtitle: t("records", { count: data.length }),
    generatedAt: new Date(),
    sections: [
      {
        heading: entityLabel,
        table: { headers, rows },
      },
    ],
  });

  return {
    data: buffer,
    contentType: "application/pdf",
    fileName: `${baseFileName}.pdf`,
    rowCount: data.length,
  };
}

// #WAVE13-EXPORT-BIA: the previous `deleted_at IS NULL OR NOT EXISTS (... pg_columns ...)`
// pattern looked defensive but actually crashes Postgres at parse time on
// tables without a `deleted_at` column — the planner resolves the reference
// before the boolean short-circuit runs. `bia_assessment` is one of those
// tables, which is why ROPA + Findings exports worked but BIA returned 500
// (Wave-12 QA requestId f8ed728792d2dc85). Fix: probe information_schema
// once per table and cache it in-process. Result is identical to the
// original intent — soft-delete filter applied only when the column exists.
const tableHasSoftDeleteCache = new Map<string, boolean>();

async function tableHasSoftDelete(tableName: string): Promise<boolean> {
  const cached = tableHasSoftDeleteCache.get(tableName);
  if (cached !== undefined) return cached;
  const probe = await db.execute(
    sql`SELECT 1 FROM information_schema.columns
        WHERE table_name = ${tableName}
          AND column_name = 'deleted_at'
        LIMIT 1`,
  );
  const has = (probe as unknown as unknown[]).length > 0;
  tableHasSoftDeleteCache.set(tableName, has);
  return has;
}

/**
 * Fetch entity data from database with org scoping and optional filters.
 */
async function fetchEntityData(
  def: EntityDefinition,
  filters: Record<string, string>,
  orgId: string,
): Promise<Record<string, unknown>[]> {
  // #S04-07-EXT (found during WP5 remediation, same class as S04-07 /
  // S10-19): this function used to build the WHERE clause by string
  // concatenation:
  //
  //   const sanitizedValue = value.replace(/'/g, "''");
  //   conditions.push(`"${key}" = '${sanitizedValue}'`);
  //
  // The VALUE was quote-escaped, but the KEY — an arbitrary query-string
  // parameter name forwarded verbatim by /export/[entityType],
  // /findings/export, /bcms/bia/export and /dpms/ropa/export — was
  // interpolated into a double-quoted identifier with NO escaping at all.
  // A `"` in the parameter NAME breaks out of the identifier, e.g.
  //
  //   ?title"='' OR 1=1 --=x
  //
  // yields `WHERE "title"='' OR 1=1 --" = 'x'` — a cross-tenant read
  // (the org_id condition is commented out) on a route reachable by any
  // authenticated user of the module.
  //
  // Fix: the filter key must be one of the entity definition's declared
  // export columns (an allowlist that already exists and is exactly the
  // set a filter is meaningful on), and both the identifier and the value
  // now go through the SQL builder instead of string concatenation.
  const allowedColumns = new Set<string>();
  for (const col of def.exportColumns) {
    allowedColumns.add(col.key);
    allowedColumns.add(col.key.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`));
  }

  const conditions = [sql`org_id = ${orgId}::uuid`];

  // Add soft-delete filter only if the column exists on the target table.
  if (await tableHasSoftDelete(def.tableName)) {
    conditions.push(sql`deleted_at IS NULL`);
  }

  // Apply filters from query params
  for (const [key, value] of Object.entries(filters)) {
    if (EXPORT_CONTROL_PARAMS.includes(key) || !value) {
      continue;
    }
    if (!allowedColumns.has(key)) {
      throw new Error(`Unknown filter column: ${key}`);
    }
    const column = key.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
    conditions.push(sql`${sql.identifier(column)}::text = ${value}`);
  }

  const whereClause = sql.join(conditions, sql` AND `);

  const result = await db.execute(
    sql`SELECT * FROM ${sql.identifier(def.tableName)} WHERE ${whereClause} ORDER BY created_at DESC LIMIT ${MAX_EXPORT_ROWS}`,
  );

  return (result as unknown as Record<string, unknown>[]) ?? [];
}

/**
 * Generate CSV export buffer.
 */
function generateCsvExport(
  data: Record<string, unknown>[],
  def: EntityDefinition,
  baseFileName: string,
  locale: OutputLocale,
): ExportResult {
  // Map DB snake_case rows to camelCase for export columns, written for a
  // reader in `locale` [OP-497].
  const columns = localisedColumns(def, locale);
  const mappedData = data.map((row) => {
    const mapped: Record<string, unknown> = {};
    for (const col of columns) {
      mapped[col.key] = formatExportValue(
        def.key,
        col.key,
        rawValue(row, col.key),
        locale,
      );
    }
    return mapped;
  });

  const csv = objectsToCsv(mappedData, columns);
  const buffer = Buffer.from(csv, "utf-8");

  return {
    data: buffer,
    contentType: "text/csv; charset=utf-8",
    fileName: `${baseFileName}.csv`,
    rowCount: data.length,
  };
}

/**
 * Generate Excel export buffer using ExcelJS.
 */
async function generateExcelExport(
  data: Record<string, unknown>[],
  def: EntityDefinition,
  baseFileName: string,
  locale: OutputLocale,
): Promise<ExportResult> {
  const ExcelJS = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet(def.key);

  // Set up columns with headers and widths
  const columns = localisedColumns(def, locale);
  // [OP-497] Dates are Date cells in the reader's date format; numbers stay
  // numeric; enum values and yes/no are labels in `locale`.
  const dayFormat = locale === "en" ? "mm/dd/yyyy" : "dd.mm.yyyy";
  const dateTimeFormat =
    locale === "en" ? "mm/dd/yyyy hh:mm" : "dd.mm.yyyy hh:mm";
  worksheet.columns = columns.map((col) => {
    const kind = COLUMN_KINDS[def.key]?.[col.key];
    return {
      header: col.header,
      key: col.key,
      width: Math.max(col.header.length, 15),
      style:
        kind === "day"
          ? { numFmt: dayFormat }
          : kind === "dateTime"
            ? { numFmt: dateTimeFormat }
            : {},
    };
  });

  // Map and add rows
  for (const row of data) {
    const mapped: Record<string, unknown> = {};
    for (const col of columns) {
      mapped[col.key] = xlsxCellValue(
        def.key,
        col.key,
        rawValue(row, col.key),
        locale,
      );
    }
    worksheet.addRow(mapped);
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  const buffer = Buffer.from(arrayBuffer);

  return {
    data: buffer,
    contentType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    fileName: `${baseFileName}.xlsx`,
    rowCount: data.length,
  };
}

/** [OP-497] An XLSX cell: a Date for date columns, a number for numbers. */
function xlsxCellValue(
  entityKey: string,
  columnKey: string,
  value: unknown,
  locale: OutputLocale,
): unknown {
  if (value === null || value === undefined || value === "") return "";
  const kind = COLUMN_KINDS[entityKey]?.[columnKey];
  if (kind === "day" || kind === "dateTime") {
    const text = String(value);
    const d =
      value instanceof Date
        ? value
        : kind === "day" && /^\d{4}-\d{2}-\d{2}$/.test(text)
          ? new Date(`${text}T00:00:00Z`)
          : new Date(text);
    return Number.isNaN(d.getTime()) ? text : d;
  }
  if (kind === "number" || typeof value === "number") {
    const n = Number(value);
    return Number.isNaN(n) ? String(value) : n;
  }
  return sanitizeCsvValue(
    formatExportValue(entityKey, columnKey, value, locale),
  );
}

/**
 * Generate a template CSV for a given entity type with headers + 3 example rows.
 *
 * [OP-497] The header row is in `locale` (the field labels of the import
 * catalogue). Auto-detection accepts the labels of every language, so the
 * filled-in template maps back onto its fields on upload.
 */
export function generateTemplate(
  entityType: string,
  locale: OutputLocale = "de",
): ExportResult {
  const def = getEntityDefinition(entityType);
  if (!def) {
    throw new Error(`Unknown entity type: ${entityType}`);
  }

  const headerRow = def.templateFields
    .map((field) => escapeCsvField(importFieldLabel(locale, def.key, field)))
    .join(",");
  // [OP-506] Text cells in the downloader's language as well.
  const t = importCatalogue(locale);
  const exampleRows = def.templateExampleRows.map((row) =>
    row
      .map((cell) =>
        typeof cell === "object"
          ? t(`templateExamples.${def.key}.${cell.example}`)
          : cell,
      )
      .map(escapeCsvField)
      .join(","),
  );

  const csv = [headerRow, ...exampleRows].join("\n");
  const buffer = Buffer.from(csv, "utf-8");

  return {
    data: buffer,
    contentType: "text/csv; charset=utf-8",
    fileName: `${entityType}-import-template.csv`,
    rowCount: def.templateExampleRows.length,
  };
}

/**
 * Check if the export should run in the background (> threshold rows).
 */
export function shouldRunInBackground(rowCount: number): boolean {
  return rowCount >= BACKGROUND_THRESHOLD;
}
