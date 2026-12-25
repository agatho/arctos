import { z } from "zod";

// Sprint 13: GRC Budget, Cost Tracking & ROI schemas

const budgetStatusValues = [
  "draft",
  "submitted",
  "approved",
  "closed",
] as const;
const budgetTypeValues = [
  "management_system",
  "department",
  "project",
  "custom",
] as const;
const grcAreaValues = [
  "erm",
  "isms",
  "ics",
  "dpms",
  "audit",
  "tprm",
  "bcms",
  "esg",
  "general",
] as const;
const costCategoryValues = [
  "personnel",
  "external",
  "tools",
  "training",
  "measures",
  "certification",
] as const;
const costTypeValues = ["planned", "actual", "forecast"] as const;

// ─── Budget CRUD ────────────────────────────────────────────

export const createBudgetSchema = z.object({
  name: z.string().min(1).max(500),
  budgetType: z.enum(budgetTypeValues).default("management_system"),
  grcArea: z.enum(grcAreaValues).optional(),
  year: z.number().int().min(2020).max(2099),
  periodStart: z.string().date().optional(),
  periodEnd: z.string().date().optional(),
  totalAmount: z.number().nonnegative(),
  currency: z.string().length(3).default("EUR"),
  ownerId: z.string().guid().optional(),
  parentBudgetId: z.string().guid().optional(),
  notes: z.string().max(2000).optional(),
});

export const updateBudgetSchema = z.object({
  name: z.string().min(1).max(500).optional(),
  budgetType: z.enum(budgetTypeValues).optional(),
  grcArea: z.enum(grcAreaValues).optional(),
  periodStart: z.string().date().optional(),
  periodEnd: z.string().date().optional(),
  totalAmount: z.number().nonnegative().optional(),
  currency: z.string().length(3).optional(),
  status: z.enum(budgetStatusValues).optional(),
  ownerId: z.string().guid().optional(),
  parentBudgetId: z.string().guid().nullable().optional(),
  notes: z.string().max(2000).optional(),
});

// ─── Budget Line CRUD ───────────────────────────────────────

export const createBudgetLineSchema = z.object({
  grcArea: z.enum(grcAreaValues),
  costCategory: z.enum(costCategoryValues),
  plannedAmount: z.number().nonnegative(),
  q1Amount: z.number().nonnegative().optional(),
  q2Amount: z.number().nonnegative().optional(),
  q3Amount: z.number().nonnegative().optional(),
  q4Amount: z.number().nonnegative().optional(),
  notes: z.string().max(2000).optional(),
});

export const bulkCreateBudgetLinesSchema = z.object({
  lines: z.array(createBudgetLineSchema).min(1).max(100),
});

// ─── Cost Entry CRUD ────────────────────────────────────────

export const createCostEntrySchema = z.object({
  entityType: z.string().min(1).max(50),
  entityId: z.string().guid(),
  costCategory: z.enum(costCategoryValues),
  costType: z.enum(costTypeValues).default("actual"),
  amount: z.number().nonnegative(),
  currency: z.string().length(3).default("EUR"),
  periodStart: z.string().date(),
  periodEnd: z.string().date(),
  department: z.string().max(200).optional(),
  hours: z.number().nonnegative().optional(),
  hourlyRate: z.number().nonnegative().optional(),
  description: z.string().max(2000).optional(),
  budgetId: z.string().guid().optional(),
  invoiceRef: z.string().max(200).optional(),
});

// ─── Time Entry CRUD ────────────────────────────────────────

export const createTimeEntrySchema = z.object({
  taskId: z.string().guid().optional(),
  entityType: z.string().max(50).optional(),
  entityId: z.string().guid().optional(),
  grcArea: z.enum(grcAreaValues),
  department: z.string().max(200).optional(),
  hours: z.number().positive().max(24),
  date: z.string().date(),
  description: z.string().max(2000).optional(),
});

// ─── RONI Scenario ──────────────────────────────────────────

export const roniScenarioSchema = z.object({
  cutPercent: z.number().min(1).max(100),
});

// ─── [OP-471] Budget pages: matrix save, cost list, time, report ─────

/** Largest value a numeric(15,2) column holds. */
const MAX_AMOUNT = 9_999_999_999_999.99;

/**
 * An amount from a form field. The matrix page keeps every cell as the
 * input's string value, so "" (a cleared cell) means 0 and "1234.5" is a
 * number; anything else that is not a finite, non-negative number fails.
 */
const formAmount = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? 0 : v),
  z.coerce.number().nonnegative().max(MAX_AMOUNT),
);

const budgetMatrixCellSchema = z.object({
  grcArea: z.enum(grcAreaValues),
  costCategory: z.enum(costCategoryValues),
  plannedAmount: formAmount,
  q1Amount: formAmount,
  q2Amount: formAmount,
  q3Amount: formAmount,
  q4Amount: formAmount,
});

/**
 * PUT /budget/:year/lines — the whole matrix of one budget. Each
 * area/category pair may appear once (9 areas x 6 categories = 54 cells);
 * an empty list clears the plan.
 */
export const replaceBudgetLinesSchema = z.object({
  lines: z
    .array(budgetMatrixCellSchema)
    .max(100)
    .superRefine((lines, ctx) => {
      const seen = new Set<string>();
      lines.forEach((l, i) => {
        const key = `${l.grcArea}|${l.costCategory}`;
        if (seen.has(key)) {
          ctx.addIssue({
            code: "custom",
            path: [i],
            message: `Duplicate cell ${l.grcArea}/${l.costCategory}`,
          });
        }
        seen.add(key);
      });
    }),
});

/** GET /budget/costs — filters of the central cost list. */
export const budgetCostListQuerySchema = z.object({
  area: z.enum(grcAreaValues).optional(),
  category: z.enum(costCategoryValues).optional(),
  type: z.enum(costTypeValues).optional(),
  budgetId: z.string().guid().optional(),
});

/**
 * POST /budget/time — the time page sends `hours` as the input's string
 * value, so it is coerced; everything else as for /time-entries.
 */
export const recordBudgetTimeEntrySchema = createTimeEntrySchema.extend({
  hours: z.coerce.number().positive().max(24),
});

/**
 * [OP-477] PATCH /budget/time/:id — correct a recorded entry. The person and
 * the linked task or record stay as recorded; at least one field changes.
 */
export const updateBudgetTimeEntrySchema = z
  .object({
    grcArea: z.enum(grcAreaValues),
    department: z.string().trim().max(200).nullable(),
    hours: z.coerce.number().positive().max(24),
    date: z.string().date(),
    description: z.string().max(2000).nullable(),
  })
  .partial()
  .strict()
  .refine((b) => Object.keys(b).length > 0, {
    message: "Nothing to change",
  });

/** GET /budget/time and /budget/time/department-analysis. */
export const budgetTimeQuerySchema = z
  .object({
    area: z.enum(grcAreaValues).optional(),
    from: z.string().date().optional(),
    to: z.string().date().optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    message: "from must not be after to",
    path: ["to"],
  });

/** GET /budget/report/:year/export */
export const budgetReportExportQuerySchema = z.object({
  format: z.enum(["pdf", "xlsx"]).default("pdf"),
  lang: z.enum(["de", "en"]).optional(),
  budgetId: z.string().guid().optional(),
});

/**
 * POST /budget/report/:year/send — without recipients the report goes to
 * the requesting user.
 */
export const budgetReportSendSchema = z.object({
  recipients: z.array(z.string().email().max(320)).min(1).max(20).optional(),
  budgetId: z.string().guid().optional(),
});
