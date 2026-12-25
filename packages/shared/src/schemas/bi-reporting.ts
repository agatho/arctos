import { z } from "zod";
import { queryBoolean } from "./query-boolean";

// Sprint 77: Embedded BI and Report Builder — Zod schemas

// ──────────────────────────────────────────────────────────────
// Enums
// ──────────────────────────────────────────────────────────────

export const biReportStatusValues = ["draft", "published", "archived"] as const;
export const biWidgetTypeValues = [
  "kpi_card",
  "bar_chart",
  "line_chart",
  "donut_chart",
  "heatmap",
  "table",
  "text_block",
  "radar_chart",
  "gauge",
  "treemap",
] as const;
export const biDataSourceTypeValues = [
  "erm",
  "isms",
  "audit",
  "bcms",
  "esg",
  "ics",
  "dpms",
  "tprm",
  "bpm",
  "custom_sql",
] as const;
export const biQueryStatusValues = ["draft", "validated", "failed"] as const;
export const biShareAccessValues = ["view", "edit"] as const;
export const biScheduleFrequencyValues = [
  "daily",
  "weekly",
  "monthly",
  "quarterly",
] as const;
export const biExecutionStatusValues = [
  "queued",
  "running",
  "completed",
  "failed",
] as const;
export const biOutputFormatValues = ["pdf", "xlsx", "csv", "pptx"] as const;

// ──────────────────────────────────────────────────────────────
// Widget Position
// ──────────────────────────────────────────────────────────────

export const biWidgetPositionSchema = z.object({
  x: z.number().int().min(0).max(12),
  y: z.number().int().min(0),
  w: z.number().int().min(1).max(12),
  h: z.number().int().min(1).max(12),
});

// ──────────────────────────────────────────────────────────────
// BI Report CRUD
// ──────────────────────────────────────────────────────────────

export const createBiReportSchema = z.object({
  name: z.string().min(1).max(500),
  description: z.string().max(5000).optional(),
  moduleScope: z.string().max(50).default("all"),
  layoutJson: z.array(z.record(z.string(), z.unknown())).max(100).default([]),
  filtersJson: z.record(z.string(), z.unknown()).default({}),
  parametersJson: z
    .array(z.record(z.string(), z.unknown()))
    .max(50)
    .default([]),
  isTemplate: z.boolean().default(false),
  templateCategory: z.string().max(100).optional(),
});

export const updateBiReportSchema = createBiReportSchema.partial().extend({
  status: z.enum(biReportStatusValues).optional(),
});

export const listBiReportsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(biReportStatusValues).optional(),
  moduleScope: z.string().max(50).optional(),
  isTemplate: queryBoolean.optional(),
  search: z.string().max(200).optional(),
});

// ──────────────────────────────────────────────────────────────
// BI Report Widget CRUD
// ──────────────────────────────────────────────────────────────

export const createBiReportWidgetSchema = z.object({
  reportId: z.string().guid(),
  widgetType: z.enum(biWidgetTypeValues),
  title: z.string().max(300).optional(),
  dataSourceType: z.enum(biDataSourceTypeValues),
  queryId: z.string().guid().optional(),
  configJson: z.record(z.string(), z.unknown()).default({}),
  positionJson: biWidgetPositionSchema.optional(),
  sortOrder: z.number().int().min(0).default(0),
});

export const updateBiReportWidgetSchema = createBiReportWidgetSchema
  .partial()
  .omit({ reportId: true });

// ──────────────────────────────────────────────────────────────
// BI Data Source CRUD
// ──────────────────────────────────────────────────────────────

export const createBiDataSourceSchema = z.object({
  name: z.string().min(1).max(300),
  sourceType: z.enum(biDataSourceTypeValues),
  description: z.string().max(5000).optional(),
  schemaDefinition: z.record(z.string(), z.unknown()).default({}),
  availableColumns: z
    .array(z.record(z.string(), z.unknown()))
    .max(500)
    .default([]),
  defaultFilters: z.record(z.string(), z.unknown()).default({}),
  refreshIntervalMinutes: z.number().int().min(1).max(1440).default(60),
});

export const updateBiDataSourceSchema = createBiDataSourceSchema.partial();

export const listBiDataSourcesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sourceType: z.enum(biDataSourceTypeValues).optional(),
  search: z.string().max(200).optional(),
});

// ──────────────────────────────────────────────────────────────
// BI Query CRUD
// ──────────────────────────────────────────────────────────────

export const createBiQuerySchema = z.object({
  name: z.string().min(1).max(300),
  description: z.string().max(5000).optional(),
  dataSourceId: z.string().guid().optional(),
  sqlText: z.string().min(1).max(50000),
});

export const updateBiQuerySchema = createBiQuerySchema.partial();

export const executeBiQuerySchema = z.object({
  queryId: z.string().guid(),
  parameters: z.record(z.string(), z.unknown()).default({}),
  limit: z.number().int().min(1).max(10000).default(1000),
});

export const listBiQueriesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(biQueryStatusValues).optional(),
  search: z.string().max(200).optional(),
});

// ──────────────────────────────────────────────────────────────
// BI Shared Dashboard
// ──────────────────────────────────────────────────────────────

// [OP-357] The password is stored as a bcrypt hash, and bcrypt reads only
// the first 72 BYTES: a longer password would silently match every password
// with the same first 72 bytes. Refused instead, as validatePassword does
// for account passwords.
const biSharePasswordSchema = z
  .string()
  .min(6)
  .max(72)
  .refine((v) => new TextEncoder().encode(v).length <= 72, {
    message: "Password must not exceed 72 bytes",
  });

export const createBiShareSchema = z.object({
  reportId: z.string().guid(),
  accessLevel: z.enum(biShareAccessValues).default("view"),
  password: biSharePasswordSchema.optional(),
  expiresAt: z.string().datetime().optional(),
});

export const updateBiShareSchema = z.object({
  isActive: z.boolean().optional(),
  password: biSharePasswordSchema.optional().nullable(),
  expiresAt: z.string().datetime().optional().nullable(),
});

/** [OP-357] Body of the public share view; the password travels in the body,
 * never in the URL. */
export const openBiShareSchema = z.object({
  password: z.string().max(72).optional(),
  format: z.enum(["json", "pdf"]).default("json"),
});

// ──────────────────────────────────────────────────────────────
// BI Brand Config
// ──────────────────────────────────────────────────────────────

export const upsertBiBrandConfigSchema = z.object({
  logoUrl: z.string().url().max(1000).optional().nullable(),
  primaryColor: z.string().max(20).optional(),
  secondaryColor: z.string().max(20).optional(),
  fontFamily: z.string().max(100).optional(),
  headerText: z.string().max(500).optional(),
  footerText: z.string().max(500).optional(),
  confidentialityLabel: z.string().max(200).optional(),
  showPageNumbers: z.boolean().default(true),
  /**
   * [ARCTOS-FULL-2026-08-31 / WP12 · S12-20] UNRENDERED AND UNSANITISED.
   *
   * This field is accepted, persisted and offered in the settings form, and it
   * is rendered NOWHERE — `grep -rn "customCss|custom_css" apps packages`
   * returns only schema, persistence and form-field hits. Today that is a
   * functional defect (the user fills it in and nothing happens), not a
   * vulnerability.
   *
   * BEFORE WIRING IT UP, read this. The obvious implementation is
   * `<style dangerouslySetInnerHTML={{__html: customCss}} />`, and it turns
   * this field into an org-wide stored-injection vector in one line:
   * `</style><script>…` closes the style element and opens a script one. The
   * length cap below is not a content check. For the stakeholder portals the
   * audience is external third parties, so UI redressing is in scope too, and
   * even script-free CSS can exfiltrate data through attribute selectors with
   * `background-image: url(...)`.
   *
   * `react/no-danger` is an ERROR in apps/web/eslint.config.mjs, so the naive
   * implementation now fails the build. Wiring this field up needs, first, an
   * allow-list-based CSS sanitiser and an ADR — not a `// eslint-disable`.
   */
  customCss: z.string().max(50000).optional().nullable(),
});

// ──────────────────────────────────────────────────────────────
// BI Scheduled Report
// ──────────────────────────────────────────────────────────────

export const createBiScheduledReportSchema = z.object({
  reportId: z.string().guid(),
  name: z.string().min(1).max(500),
  frequency: z.enum(biScheduleFrequencyValues),
  cronExpression: z.string().max(100).optional(),
  outputFormat: z.enum(biOutputFormatValues).default("pdf"),
  recipientEmails: z.array(z.string().email().max(254)).min(1).max(50),
  parametersJson: z.record(z.string(), z.unknown()).default({}),
  isActive: z.boolean().default(true),
});

export const updateBiScheduledReportSchema = createBiScheduledReportSchema
  .partial()
  .omit({ reportId: true });

// ──────────────────────────────────────────────────────────────
// BI Report Execution
// ──────────────────────────────────────────────────────────────

export const triggerBiReportExecutionSchema = z.object({
  reportId: z.string().guid(),
  outputFormat: z.enum(biOutputFormatValues).default("pdf"),
  parametersJson: z.record(z.string(), z.unknown()).default({}),
});

export const listBiExecutionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  reportId: z.string().guid().optional(),
  status: z.enum(biExecutionStatusValues).optional(),
});

// ──────────────────────────────────────────────────────────────
// Type exports
// ──────────────────────────────────────────────────────────────

export type CreateBiReportInput = z.infer<typeof createBiReportSchema>;
export type UpdateBiReportInput = z.infer<typeof updateBiReportSchema>;
export type CreateBiReportWidgetInput = z.infer<
  typeof createBiReportWidgetSchema
>;
export type CreateBiDataSourceInput = z.infer<typeof createBiDataSourceSchema>;
export type CreateBiQueryInput = z.infer<typeof createBiQuerySchema>;
export type CreateBiShareInput = z.infer<typeof createBiShareSchema>;
export type UpsertBiBrandConfigInput = z.infer<
  typeof upsertBiBrandConfigSchema
>;
export type CreateBiScheduledReportInput = z.infer<
  typeof createBiScheduledReportSchema
>;
export type TriggerBiReportExecutionInput = z.infer<
  typeof triggerBiReportExecutionSchema
>;

/**
 * [OP-357] When a schedule of the given frequency next falls due, counted
 * from `from`. The worker's bi-report-scheduler selects schedules with
 * `next_run_at <= now`, so every writer of bi_scheduled_report must set this
 * column: a schedule with no next run is never picked up.
 */
export function nextBiScheduleRun(
  frequency: (typeof biScheduleFrequencyValues)[number],
  from: Date,
): Date {
  const next = new Date(from);
  switch (frequency) {
    case "daily":
      next.setDate(next.getDate() + 1);
      break;
    case "weekly":
      next.setDate(next.getDate() + 7);
      break;
    case "monthly":
      next.setMonth(next.getMonth() + 1);
      break;
    case "quarterly":
      next.setMonth(next.getMonth() + 3);
      break;
  }
  return next;
}
