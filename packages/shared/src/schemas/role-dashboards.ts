import { z } from "zod";
import { queryBoolean } from "./query-boolean";
import { findingStatusValues } from "./control";

// Sprint 81: Role-Based Experience Redesign — Zod schemas

// ──────────────────────────────────────────────────────────────
// Enums
// ──────────────────────────────────────────────────────────────

export const roleDashboardTypeValues = [
  "ciso",
  "cfo",
  "board",
  "auditor",
  "department_manager",
  "risk_manager",
  "dpo",
  "custom",
] as const;

export const roleDashboardWidgetCategoryValues = [
  "risk_posture",
  "threat_intel",
  "top_risks",
  "financial_exposure",
  "audit_effort",
  "grc_roi",
  "maturity_radar",
  "findings_overview",
  "evidence_quality",
  "department_summary",
  "compliance_status",
  "kpi_summary",
] as const;

// ──────────────────────────────────────────────────────────────
// Role Dashboard Config CRUD
// ──────────────────────────────────────────────────────────────

export const createRoleDashboardConfigSchema = z.object({
  dashboardType: z.enum(roleDashboardTypeValues),
  name: z.string().min(1).max(300),
  description: z.string().max(5000).optional(),
  layoutJson: z.array(z.record(z.string(), z.unknown())).max(50).default([]),
  widgetsJson: z
    .array(
      z.object({
        key: z.string().max(200),
        category: z.enum(roleDashboardWidgetCategoryValues),
        title: z.string().max(300),
        dataSource: z.string().max(500),
        chartType: z.string().max(50).optional(),
        configJson: z.record(z.string(), z.unknown()).default({}),
        position: z
          .object({
            x: z.number().int().min(0).max(12),
            y: z.number().int().min(0),
            w: z.number().int().min(1).max(12),
            h: z.number().int().min(1).max(12),
          })
          .optional(),
      }),
    )
    .max(50)
    .default([]),
  filtersJson: z.record(z.string(), z.unknown()).default({}),
  refreshIntervalSeconds: z.number().int().min(30).max(3600).default(300),
  isDefault: z.boolean().default(false),
});

export const updateRoleDashboardConfigSchema = createRoleDashboardConfigSchema
  .partial()
  .omit({ dashboardType: true });

export const listRoleDashboardConfigsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  dashboardType: z.enum(roleDashboardTypeValues).optional(),
  isActive: queryBoolean.optional(),
});

// ──────────────────────────────────────────────────────────────
// Widget Preference CRUD
// ──────────────────────────────────────────────────────────────

export const upsertWidgetPreferenceSchema = z.object({
  dashboardConfigId: z.string().guid(),
  widgetKey: z.string().min(1).max(200),
  isVisible: z.boolean().default(true),
  positionOverride: z
    .object({
      x: z.number().int().min(0).max(12),
      y: z.number().int().min(0),
      w: z.number().int().min(1).max(12),
      h: z.number().int().min(1).max(12),
    })
    .optional(),
  configOverride: z.record(z.string(), z.unknown()).optional(),
});

export const bulkUpsertWidgetPreferencesSchema = z.object({
  dashboardConfigId: z.string().guid(),
  preferences: z
    .array(
      z.object({
        widgetKey: z.string().min(1).max(200),
        isVisible: z.boolean().default(true),
        positionOverride: z
          .object({
            x: z.number().int().min(0).max(12),
            y: z.number().int().min(0),
            w: z.number().int().min(1).max(12),
            h: z.number().int().min(1).max(12),
          })
          .optional(),
        configOverride: z.record(z.string(), z.unknown()).optional(),
      }),
    )
    .max(100),
});

// ──────────────────────────────────────────────────────────────
// Dashboard Data Endpoints
// ──────────────────────────────────────────────────────────────

// [OP-176] `timeRange` was removed: every figure of the CISO view is a
// stock figure (risks and controls as they stand now, the top risks by
// score); a window over `created_at` would hide an old risk that is still
// open. Strict, so a caller still sending it gets a 422.
export const cisoDashboardQuerySchema = z
  .object({
    topN: z.coerce.number().int().min(3).max(20).default(10),
  })
  .strict();

// [OP-176] `timeRange` is optional and bounds the flow figures of the audit
// effort block (findings raised in the window); without it they count every
// finding, as before.
//
// `currency` was removed: the route only echoed it back next to sums it
// never converted (there is no exchange-rate source in the schema, and
// `fair_simulation_result` carries no currency). Strict, so a caller still
// sending it gets a 422 instead of a relabelled figure.
export const cfoDashboardQuerySchema = z
  .object({
    timeRange: z.enum(["month", "quarter", "year"]).optional(),
  })
  .strict();

export const boardDashboardQuerySchema = z.object({
  language: z.enum(["de", "en"]).default("de"),
  simplified: queryBoolean.default(true),
});

// [OP-176] `status` restricts the auditor's finding breakdown. It takes the
// values of the column it filters (`finding.status`, enum `finding_status`),
// one or several separated by commas. It used to offer
// `open | in_progress | closed`, a vocabulary the column does not have, and
// the route discarded it.
export const auditorDashboardQuerySchema = z.object({
  timeRange: z.enum(["month", "quarter", "year"]).default("quarter"),
  status: z
    .string()
    .optional()
    .transform((value) =>
      value === undefined
        ? undefined
        : value
            .split(",")
            .map((part) => part.trim())
            .filter(Boolean),
    )
    .pipe(z.array(z.enum(findingStatusValues)).min(1).optional()),
});

// [OP-176] `departmentId` was removed: no table the route reads has a
// department key (`task` has no department at all; `risk.department` and
// `control.department` are free-text names). `timeRange` is optional and
// bounds the one flow figure of the view, the tasks completed in the window;
// without it the figure counts every completed task, as before. The object
// is strict so that a caller still sending `departmentId` gets a 422 instead
// of a silently unfiltered answer.
export const departmentManagerDashboardQuerySchema = z
  .object({
    timeRange: z.enum(["month", "quarter", "year"]).optional(),
  })
  .strict();

// ──────────────────────────────────────────────────────────────
// Type exports
// ──────────────────────────────────────────────────────────────

export type CreateRoleDashboardConfigInput = z.infer<
  typeof createRoleDashboardConfigSchema
>;
export type UpdateRoleDashboardConfigInput = z.infer<
  typeof updateRoleDashboardConfigSchema
>;
export type UpsertWidgetPreferenceInput = z.infer<
  typeof upsertWidgetPreferenceSchema
>;
export type BulkUpsertWidgetPreferencesInput = z.infer<
  typeof bulkUpsertWidgetPreferencesSchema
>;
