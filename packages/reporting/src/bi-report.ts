// [OP-357] Rendering of a BI report (Sprint 77) into a file.
//
// A BI report is a set of widgets; every widget except a text block reads
// its data from a saved query (bi_query.sql_text). Nothing turned a report
// into a file: executions stayed `queued` forever and a share link led
// nowhere. Two callers use this module:
//
//   * apps/worker/src/crons/bi-report-executor.ts renders queued executions
//     to PDF, XLSX or CSV and stores the file;
//   * apps/web/src/app/api/v1/portal/bi-share/[token]/route.ts serves the
//     report behind a share link.
//
// The saved queries are user-written SQL. They run exactly as the hardened
// query route (apps/web/src/app/api/v1/bi-reports/queries/execute) and the
// continuous-audit runner run theirs: the same text checks, then ONE
// transaction that demotes to `grc_app` (no BYPASSRLS, so RLS applies even
// on the worker's BYPASSRLS pool), sets the organisation transaction-locally,
// bounds the statement time and forbids writes. The report definition is
// read in the same transaction, so RLS also scopes the definition itself.
// If `grc_app` is missing the SET fails and nothing runs unguarded.

import { db, biReport, biReportWidget, biQuery, biBrandConfig } from "@grc/db";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import ExcelJS from "exceljs";
import type { ReportDocument, ReportDocumentSection } from "./report-document";
import { renderReportDocumentPdf } from "./renderers/pdfkit-renderer";

/** The runtime role the saved queries are demoted to. Internal constant. */
export const BI_QUERY_EXEC_ROLE = "grc_app";
/** Rows read per widget. */
export const BI_WIDGET_MAX_ROWS = 1000;
const BI_STATEMENT_TIMEOUT = "30s";

/**
 * A report that cannot be rendered. The message is stored on the execution
 * row (`bi_report_execution.error`) for the report owner; it names the
 * widget and the reason, never another tenant's data.
 */
export class BiReportRenderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BiReportRenderError";
  }
}

/**
 * The text checks of the query route: one SELECT, no semicolon, no comment.
 * Returns the reason for a rejection, or null when the text may run.
 */
export function biSqlRejection(sqlText: string): string | null {
  const trimmed = sqlText.trim();
  if (!trimmed.toUpperCase().startsWith("SELECT")) {
    return "only SELECT queries are allowed";
  }
  if (trimmed.includes(";")) return "multi-statement queries are not allowed";
  if (
    trimmed.includes("/*") ||
    trimmed.includes("*/") ||
    trimmed.includes("--")
  ) {
    return "SQL comments are not allowed";
  }
  return null;
}

export type BiCell = string | number | boolean | null;

export interface BiWidgetContent {
  id: string;
  widgetType: string;
  title: string | null;
  config: Record<string, unknown>;
  /** Column names in result order; empty for a text block. */
  columns: string[];
  /** Result rows; null for a text block or a widget without a query. */
  rows: BiCell[][] | null;
}

export interface BiReportContent {
  reportId: string;
  name: string;
  description: string | null;
  generatedAt: string;
  branding: {
    primaryColor: string | null;
    footerText: string | null;
    confidentialityLabel: string | null;
    logoUrl: string | null;
  };
  widgets: BiWidgetContent[];
}

function toBiCell(value: unknown): BiCell {
  if (value === null || value === undefined) return null;
  if (typeof value === "number")
    return Number.isFinite(value) ? value : String(value);
  if (typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function errorMessage(err: unknown): string {
  // drizzle wraps the driver error: "Failed query: <sql>\nparams: ..." with
  // the Postgres message on `cause`. The SQL is the user's own query; the
  // Postgres message is what tells the owner what is wrong with it.
  const cause = (err as { cause?: unknown })?.cause;
  if (cause instanceof Error && cause.message) return cause.message;
  return err instanceof Error ? err.message : String(err);
}

/**
 * Load a report of `orgId` and run the queries of its widgets.
 *
 * @throws {BiReportRenderError} when the report does not exist in the
 *         organisation, a query is rejected by the text checks, or a query
 *         fails in Postgres.
 */
export async function loadBiReportContent(
  orgId: string,
  reportId: string,
  options: { now?: Date } = {},
): Promise<BiReportContent> {
  return db.transaction(async (tx) => {
    await tx.execute(sql.raw(`SET LOCAL ROLE ${BI_QUERY_EXEC_ROLE}`));
    await tx.execute(
      sql`SELECT set_config('app.current_org_id', ${orgId}, true)`,
    );
    await tx.execute(
      sql.raw(`SET LOCAL statement_timeout = '${BI_STATEMENT_TIMEOUT}'`),
    );
    await tx.execute(sql`SET TRANSACTION READ ONLY`);

    const [report] = await tx
      .select({
        id: biReport.id,
        name: biReport.name,
        description: biReport.description,
      })
      .from(biReport)
      .where(and(eq(biReport.id, reportId), eq(biReport.orgId, orgId)));
    if (!report) throw new BiReportRenderError("report not found");

    const widgets = await tx
      .select()
      .from(biReportWidget)
      .where(
        and(
          eq(biReportWidget.reportId, reportId),
          eq(biReportWidget.orgId, orgId),
        ),
      )
      .orderBy(asc(biReportWidget.sortOrder), asc(biReportWidget.createdAt));

    const queryIds = [
      ...new Set(
        widgets.map((w) => w.queryId).filter((id): id is string => !!id),
      ),
    ];
    const queries =
      queryIds.length === 0
        ? []
        : await tx
            .select({ id: biQuery.id, sqlText: biQuery.sqlText })
            .from(biQuery)
            .where(
              and(inArray(biQuery.id, queryIds), eq(biQuery.orgId, orgId)),
            );
    const sqlById = new Map(queries.map((q) => [q.id, q.sqlText]));

    const [brand] = await tx
      .select()
      .from(biBrandConfig)
      .where(eq(biBrandConfig.orgId, orgId))
      .limit(1);

    const out: BiWidgetContent[] = [];
    for (const widget of widgets) {
      const label = widget.title || widget.widgetType;
      const base = {
        id: widget.id,
        widgetType: widget.widgetType,
        title: widget.title,
        config: (widget.configJson ?? {}) as Record<string, unknown>,
      };
      if (widget.widgetType === "text_block" || !widget.queryId) {
        out.push({ ...base, columns: [], rows: null });
        continue;
      }
      const sqlText = sqlById.get(widget.queryId);
      if (sqlText === undefined) {
        throw new BiReportRenderError(
          `widget "${label}": its saved query no longer exists`,
        );
      }
      const rejection = biSqlRejection(sqlText);
      if (rejection) {
        throw new BiReportRenderError(`widget "${label}": ${rejection}`);
      }
      let result: Record<string, unknown>[];
      try {
        result = (await tx.execute(
          sql`SELECT * FROM (${sql.raw(sqlText.trim())}) AS bi_widget LIMIT ${BI_WIDGET_MAX_ROWS}`,
        )) as unknown as Record<string, unknown>[];
      } catch (err) {
        throw new BiReportRenderError(
          `widget "${label}": query failed: ${errorMessage(err)}`,
        );
      }
      const columns = result.length > 0 ? Object.keys(result[0]!) : [];
      out.push({
        ...base,
        columns,
        rows: result.map((row) => columns.map((c) => toBiCell(row[c]))),
      });
    }

    return {
      reportId: report.id,
      name: report.name,
      description: report.description,
      generatedAt: (options.now ?? new Date()).toISOString(),
      branding: {
        primaryColor: brand?.primaryColor ?? null,
        footerText: brand?.footerText ?? null,
        confidentialityLabel: brand?.confidentialityLabel ?? null,
        logoUrl: brand?.logoUrl ?? null,
      },
      widgets: out,
    };
  });
}

// ──────────────────────────────────────────────────────────────
// Content → document / file
// ──────────────────────────────────────────────────────────────

const CHART_TYPES: Record<string, "bar" | "line" | "donut" | "heatmap"> = {
  bar_chart: "bar",
  line_chart: "line",
  donut_chart: "donut",
  heatmap: "heatmap",
  radar_chart: "bar",
  treemap: "bar",
};

function configString(
  config: Record<string, unknown>,
  ...keys: string[]
): string | undefined {
  for (const key of keys) {
    const value = config[key];
    if (typeof value === "string" && value) return value;
  }
  return undefined;
}

function toNumber(cell: BiCell): number {
  if (typeof cell === "number") return cell;
  const n = Number(cell);
  return Number.isFinite(n) ? n : 0;
}

function toDocCell(cell: BiCell): string | number | null {
  if (cell === null) return null;
  if (typeof cell === "boolean") return String(cell);
  return cell;
}

/** The columns a table widget shows: `config.columns` where they exist. */
function tableColumns(widget: BiWidgetContent): number[] {
  const wanted = widget.config.columns;
  if (Array.isArray(wanted)) {
    const idx = wanted
      .map((c) => widget.columns.indexOf(String(c)))
      .filter((i) => i >= 0);
    if (idx.length > 0) return idx;
  }
  return widget.columns.map((_, i) => i);
}

function widgetSections(widget: BiWidgetContent): ReportDocumentSection[] {
  const title = widget.title ?? undefined;
  if (widget.rows === null) {
    const text = configString(widget.config, "text", "content");
    const out: ReportDocumentSection[] = [];
    if (title) out.push({ kind: "heading", text: title });
    if (text) out.push({ kind: "paragraph", text });
    return out;
  }

  const col = (name: string | undefined, fallback: number): number => {
    const i = name ? widget.columns.indexOf(name) : -1;
    return i >= 0 ? i : fallback;
  };

  if (widget.widgetType === "kpi_card" || widget.widgetType === "gauge") {
    const valueIdx = col(
      configString(widget.config, "valueField", "yField", "field"),
      0,
    );
    const first = widget.rows[0];
    const value = first ? toDocCell(first[valueIdx] ?? null) : null;
    return [
      {
        kind: "kpi",
        label: title ?? widget.columns[valueIdx] ?? widget.widgetType,
        value: value ?? "",
      },
    ];
  }

  const chartType = CHART_TYPES[widget.widgetType];
  if (chartType && widget.columns.length >= 2) {
    const labelIdx = col(
      configString(widget.config, "xField", "labelField", "categoryField"),
      0,
    );
    const valueIdx = col(
      configString(widget.config, "yField", "valueField"),
      labelIdx === 0 ? 1 : 0,
    );
    return [
      {
        kind: "chart",
        title,
        chartType,
        labels: widget.rows.map((r) => String(r[labelIdx] ?? "")),
        datasets: [
          {
            label: widget.columns[valueIdx]!,
            data: widget.rows.map((r) => toNumber(r[valueIdx] ?? null)),
          },
        ],
      },
    ];
  }

  const idx = tableColumns(widget);
  return [
    {
      kind: "table",
      title,
      headers: idx.map((i) => widget.columns[i]!),
      rows: widget.rows.map((r) => idx.map((i) => toDocCell(r[i] ?? null))),
    },
  ];
}

/** Map loaded report content onto the neutral document model. Pure. */
export function biReportDocument(content: BiReportContent): ReportDocument {
  const sections: ReportDocumentSection[] = [
    { kind: "heading", text: content.name },
  ];
  if (content.description) {
    sections.push({ kind: "paragraph", text: content.description });
  }
  for (const widget of content.widgets)
    sections.push(...widgetSections(widget));
  return {
    generatedAt: content.generatedAt,
    branding: {
      primaryColor: content.branding.primaryColor || "#1e3a5f",
      footerText: content.branding.footerText,
      confidentiality: content.branding.confidentialityLabel,
      logoUrl: content.branding.logoUrl,
    },
    sections,
  };
}

/** Characters that make a spreadsheet treat a cell as a formula (S04-05). */
const FORMULA_TRIGGER = /^([=+\-@\t\r])/;

function csvCell(cell: BiCell | string): string {
  if (cell === null) return "";
  let text = typeof cell === "string" ? cell : String(cell);
  if (typeof cell === "string") text = text.replace(FORMULA_TRIGGER, "'$1");
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * CSV of every widget with data: the widget title on its own line, the
 * header row, the rows, an empty line between widgets. Cells are neutralised
 * against formula injection like every other CSV export (S04-05).
 */
export function renderBiReportCsv(content: BiReportContent): Buffer {
  const lines: string[] = [];
  for (const widget of content.widgets) {
    if (widget.rows === null) continue;
    if (lines.length > 0) lines.push("");
    lines.push(csvCell(widget.title ?? widget.widgetType));
    lines.push(widget.columns.map(csvCell).join(","));
    for (const row of widget.rows) lines.push(row.map(csvCell).join(","));
  }
  // BOM: Excel opens UTF-8 CSV with umlauts correctly only with it.
  return Buffer.from("﻿" + lines.join("\r\n") + "\r\n", "utf8");
}

function sheetName(name: string, used: Set<string>): string {
  const base =
    name
      .replace(/[\\/*?[\]:]/g, "")
      .substring(0, 28)
      .trim() || "Sheet";
  let candidate = base;
  for (let n = 2; used.has(candidate.toLowerCase()); n++) {
    candidate = `${base} ${n}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

/** One worksheet per widget with data, named after the widget. */
export async function renderBiReportXlsx(
  content: BiReportContent,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const used = new Set<string>();
  for (const widget of content.widgets) {
    if (widget.rows === null) continue;
    const ws = wb.addWorksheet(
      sheetName(widget.title ?? widget.widgetType, used),
    );
    ws.addRow(widget.columns);
    ws.getRow(1).font = { bold: true };
    for (const row of widget.rows) ws.addRow(row);
  }
  if (wb.worksheets.length === 0) {
    const ws = wb.addWorksheet(sheetName(content.name, used));
    ws.addRow([content.name]);
    if (content.description) ws.addRow([content.description]);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export const BI_OUTPUT_TYPES = {
  pdf: { contentType: "application/pdf", extension: "pdf" },
  xlsx: {
    contentType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    extension: "xlsx",
  },
  csv: { contentType: "text/csv; charset=utf-8", extension: "csv" },
} as const;

export type BiRenderableFormat = keyof typeof BI_OUTPUT_TYPES;

/**
 * Render loaded content to a file.
 *
 * @throws {BiReportRenderError} for `pptx`: the schema lists it, no renderer
 *         exists, and an execution must say so instead of storing something
 *         else under that name.
 */
export async function renderBiReport(
  content: BiReportContent,
  format: string,
): Promise<{ buffer: Buffer; contentType: string; extension: string }> {
  switch (format) {
    case "pdf":
      return {
        buffer: await renderReportDocumentPdf(biReportDocument(content)),
        ...BI_OUTPUT_TYPES.pdf,
      };
    case "xlsx":
      return {
        buffer: await renderBiReportXlsx(content),
        ...BI_OUTPUT_TYPES.xlsx,
      };
    case "csv":
      return { buffer: renderBiReportCsv(content), ...BI_OUTPUT_TYPES.csv };
    default:
      throw new BiReportRenderError(
        `output format "${format}" is not supported; use pdf, xlsx or csv`,
      );
  }
}
