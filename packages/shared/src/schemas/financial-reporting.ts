import { z } from "zod";

// [OP-474] Financial reporting: board reports, group consolidation, ESEF
// filings and XBRL tagging. The value lists mirror the comments on the
// columns in packages/db/src/schema/{audit-extras,esef-xbrl}.ts; the columns
// are plain varchar, so these lists and the transition maps below are the
// only place the allowed values are enforced.

const uuid = z.string().guid();

/** `YYYY`, `YYYY-Qn`, `YYYY-Hn` or `YYYY-MM` — fits the varchar(10) columns. */
export const reportingPeriodSchema = z
  .string()
  .trim()
  .regex(
    /^\d{4}(-(Q[1-4]|H[12]|0[1-9]|1[0-2]))?$/,
    "must be YYYY, YYYY-Qn, YYYY-Hn or YYYY-MM",
  );

/** Returns true when `to` is a permitted next status of `from`. */
export function isAllowedTransition<S extends string>(
  transitions: Readonly<Record<S, readonly S[]>>,
  from: string,
  to: string,
): boolean {
  const next = (transitions as Record<string, readonly string[]>)[from];
  return Array.isArray(next) && next.includes(to);
}

// ──────────── Board reports ────────────

export const BOARD_REPORT_TYPES = [
  "quarterly",
  "annual",
  "ad_hoc",
  "event_driven",
] as const;
const BOARD_REPORT_STATUSES = [
  "draft",
  "in_review",
  "approved",
  "presented",
] as const;
type BoardReportStatus = (typeof BOARD_REPORT_STATUSES)[number];

export const BOARD_REPORT_TRANSITIONS: Readonly<
  Record<BoardReportStatus, readonly BoardReportStatus[]>
> = {
  draft: ["in_review"],
  in_review: ["draft", "approved"],
  approved: ["presented"],
  presented: [],
};

const boardReportSectionSchema = z.object({
  title: z.string().trim().min(1).max(200),
  content: z.string().max(20000).default(""),
});

export const createBoardReportSchema = z.object({
  title: z.string().trim().min(1).max(500),
  reportType: z.enum(BOARD_REPORT_TYPES).default("quarterly"),
  reportingPeriod: reportingPeriodSchema.nullable().optional(),
  sections: z.array(boardReportSectionSchema).max(50).default([]),
});

export const updateBoardReportSchema = z
  .object({
    title: z.string().trim().min(1).max(500),
    reportType: z.enum(BOARD_REPORT_TYPES),
    reportingPeriod: reportingPeriodSchema.nullable(),
    sections: z.array(boardReportSectionSchema).max(50),
  })
  .partial();

export const boardReportStatusSchema = z
  .object({
    status: z.enum(BOARD_REPORT_STATUSES),
    presentedTo: z.string().trim().min(1).max(255).optional(),
    presentedAt: z.iso.date().optional(),
  })
  .refine((v) => v.status !== "presented" || !!v.presentedTo, {
    message: "presentedTo is required when the report is presented",
    path: ["presentedTo"],
  });

export const listBoardReportsQuerySchema = z.object({
  status: z.enum(BOARD_REPORT_STATUSES).optional(),
  reportType: z.enum(BOARD_REPORT_TYPES).optional(),
});

// ──────────── Group consolidation ────────────

export const CONSOLIDATION_METHODS = [
  "full",
  "proportional",
  "equity",
  "cost",
] as const;
export const CONSOLIDATION_ENTRY_TYPES = [
  "reported",
  "adjusted",
  "eliminated",
  "reclassified",
] as const;
export const CONSOLIDATION_ELIMINATION_TYPES = [
  "intercompany",
  "minority",
  "goodwill",
  "investment",
] as const;
const CONSOLIDATION_ENTRY_STATUSES = ["draft", "posted"] as const;

const currencySchema = z
  .string()
  .trim()
  .regex(/^[A-Z]{3}$/, "must be an ISO 4217 code");

export const createConsolidationGroupSchema = z.object({
  name: z.string().trim().min(1).max(255),
  description: z.string().max(5000).nullable().optional(),
  parentEntityId: uuid.optional(),
  consolidationMethod: z.enum(CONSOLIDATION_METHODS).default("full"),
  ownershipPct: z.number().min(0).max(100).default(100),
  currency: currencySchema.default("EUR"),
  fiscalYearEnd: z
    .string()
    .regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "must be MM-DD")
    .default("12-31"),
});

export const updateConsolidationGroupSchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    description: z.string().max(5000).nullable(),
    parentEntityId: uuid,
    consolidationMethod: z.enum(CONSOLIDATION_METHODS),
    ownershipPct: z.number().min(0).max(100),
    currency: currencySchema,
    fiscalYearEnd: z
      .string()
      .regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "must be MM-DD"),
    isActive: z.boolean(),
  })
  .partial();

export const createConsolidationEntrySchema = z
  .object({
    entityId: uuid,
    reportingPeriod: reportingPeriodSchema,
    entryType: z.enum(CONSOLIDATION_ENTRY_TYPES).default("reported"),
    accountCode: z.string().trim().min(1).max(50).optional(),
    accountName: z.string().trim().min(1).max(255).optional(),
    amount: z.number().finite().min(-1e15).max(1e15),
    currency: currencySchema.default("EUR"),
    fxRate: z.number().positive().max(1e6).optional(),
    eliminationType: z.enum(CONSOLIDATION_ELIMINATION_TYPES).optional(),
    notes: z.string().max(5000).optional(),
  })
  .refine((v) => v.entryType !== "eliminated" || !!v.eliminationType, {
    message: "eliminationType is required for an elimination entry",
    path: ["eliminationType"],
  })
  .refine((v) => v.currency === "EUR" || v.fxRate !== undefined, {
    message: "fxRate is required for an entry not in EUR",
    path: ["fxRate"],
  });

export const consolidationEntryStatusSchema = z.object({
  status: z.enum(CONSOLIDATION_ENTRY_STATUSES),
});

/** Amount in EUR, rounded to cents; an EUR entry converts at 1. */
export function consolidationAmountEur(
  amount: number,
  currency: string,
  fxRate: number | undefined,
): number {
  const rate = currency === "EUR" ? 1 : (fxRate ?? 1);
  return Math.round(amount * rate * 100) / 100;
}

// ──────────── ESEF filings ────────────

export const ESEF_FILING_TYPES = ["annual", "interim", "ad_hoc"] as const;
export const ESEF_FILING_STATUSES = [
  "draft",
  "in_review",
  "filed",
  "rejected",
] as const;
type EsefFilingStatus = (typeof ESEF_FILING_STATUSES)[number];

export const ESEF_FILING_TRANSITIONS: Readonly<
  Record<EsefFilingStatus, readonly EsefFilingStatus[]>
> = {
  draft: ["in_review"],
  in_review: ["draft", "filed", "rejected"],
  rejected: ["draft"],
  filed: [],
};

/**
 * ISO 17442 Legal Entity Identifier: 18 alphanumerics plus two check digits,
 * verified with ISO 7064 MOD 97-10 (the number formed by replacing letters
 * with 10..35 must leave remainder 1).
 */
function isValidLei(value: string): boolean {
  if (!/^[A-Z0-9]{18}[0-9]{2}$/.test(value)) return false;
  let remainder = 0;
  for (const ch of value) {
    const digits = /[0-9]/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
    for (const d of digits) remainder = (remainder * 10 + Number(d)) % 97;
  }
  return remainder === 1;
}

const leiSchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine(isValidLei, "must be a valid ISO 17442 LEI");

export const createEsefFilingSchema = z.object({
  fiscalYear: z.number().int().min(2000).max(2100),
  filingType: z.enum(ESEF_FILING_TYPES).default("annual"),
  leiCode: leiSchema.optional(),
  taxonomyVersion: z.string().trim().min(1).max(50).optional(),
  documentId: uuid.optional(),
  xhtmlContent: z.string().max(5_000_000).optional(),
});

export const updateEsefFilingSchema = z
  .object({
    fiscalYear: z.number().int().min(2000).max(2100),
    filingType: z.enum(ESEF_FILING_TYPES),
    leiCode: leiSchema.nullable(),
    taxonomyVersion: z.string().trim().min(1).max(50).nullable(),
    documentId: uuid.nullable(),
    xhtmlContent: z.string().max(5_000_000).nullable(),
  })
  .partial();

export const esefFilingStatusSchema = z
  .object({
    status: z.enum(ESEF_FILING_STATUSES),
    filedTo: z.string().trim().min(1).max(100).optional(),
  })
  .refine((v) => v.status !== "filed" || !!v.filedTo, {
    message: "filedTo (the officially appointed mechanism) is required",
    path: ["filedTo"],
  });

interface EsefValidationIssue {
  code: string;
  severity: "error" | "warning";
  message: string;
}

const INLINE_XBRL_NS = "http://www.xbrl.org/2013/inlineXBRL";

/**
 * Structural checks of an ESEF filing against the requirements of the ESEF
 * RTS (Delegated Regulation 2019/815) that can be decided without the full
 * taxonomy: identification, an inline XBRL document with header and facts,
 * no executable code, no external resources, and tagged facts behind it.
 */
export function validateEsefFiling(input: {
  leiCode: string | null;
  taxonomyVersion: string | null;
  xhtmlContent: string | null;
  validatedFactCount: number;
}): {
  status: "validated" | "errors" | "warnings";
  issues: EsefValidationIssue[];
} {
  const issues: EsefValidationIssue[] = [];
  const err = (code: string, message: string) =>
    issues.push({ code, severity: "error", message });
  const warn = (code: string, message: string) =>
    issues.push({ code, severity: "warning", message });

  if (!input.leiCode) err("ESEF.LEI.MISSING", "The issuer LEI is missing.");
  else if (!isValidLei(input.leiCode))
    err("ESEF.LEI.INVALID", "The issuer LEI fails the ISO 17442 check.");

  if (!input.taxonomyVersion)
    err("ESEF.TAXONOMY.MISSING", "No ESEF taxonomy version is set.");

  const doc = input.xhtmlContent ?? "";
  if (!doc.trim()) {
    err("ESEF.DOCUMENT.MISSING", "The XHTML report document is missing.");
  } else {
    if (!/<html[\s>]/i.test(doc))
      err("ESEF.DOCUMENT.NOT_XHTML", "The document has no <html> root.");
    if (!doc.includes(INLINE_XBRL_NS))
      err(
        "ESEF.IXBRL.NAMESPACE",
        "The inline XBRL namespace is not declared in the document.",
      );
    if (!/<ix:header[\s>]/.test(doc))
      err("ESEF.IXBRL.HEADER", "The document has no ix:header element.");
    if (!/<ix:(nonFraction|nonNumeric)[\s>]/.test(doc))
      err("ESEF.IXBRL.NO_FACTS", "The document contains no tagged facts.");
    if (/<script[\s>]/i.test(doc))
      err(
        "ESEF.DOCUMENT.EXECUTABLE",
        "The document contains executable code (<script>).",
      );
    if (/\s(src|href)\s*=\s*["']https?:\/\//i.test(doc))
      warn(
        "ESEF.DOCUMENT.EXTERNAL_RESOURCE",
        "The document references external resources.",
      );
  }

  if (input.validatedFactCount === 0)
    warn(
      "ESEF.TAGGING.NONE_VALIDATED",
      "No validated XBRL tagging exists for this organisation.",
    );

  const status = issues.some((i) => i.severity === "error")
    ? "errors"
    : issues.length > 0
      ? "warnings"
      : "validated";
  return { status, issues };
}

// ──────────── XBRL ────────────

const XBRL_TAXONOMY_TYPES = ["esef", "gaap", "ifrs", "esma_esg"] as const;
const XBRL_PERIOD_TYPES = ["instant", "duration"] as const;
const XBRL_BALANCE_TYPES = ["debit", "credit"] as const;
const XBRL_INSTANCE_STATUSES = [
  "draft",
  "validated",
  "final",
  "rejected",
] as const;
type XbrlInstanceStatus = (typeof XBRL_INSTANCE_STATUSES)[number];

export const XBRL_INSTANCE_TRANSITIONS: Readonly<
  Record<XbrlInstanceStatus, readonly XbrlInstanceStatus[]>
> = {
  draft: ["validated", "rejected"],
  validated: ["final", "draft"],
  rejected: ["draft"],
  final: [],
};

export const createXbrlTaxonomySchema = z.object({
  name: z.string().trim().min(1).max(255),
  version: z.string().trim().min(1).max(50),
  taxonomyType: z.enum(XBRL_TAXONOMY_TYPES),
  namespaceUri: z.url().max(2000).optional(),
  entryPointUrl: z.url().max(2000).optional(),
  isActive: z.boolean().default(true),
});

export const updateXbrlTaxonomySchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    version: z.string().trim().min(1).max(50),
    taxonomyType: z.enum(XBRL_TAXONOMY_TYPES),
    namespaceUri: z.url().max(2000).nullable(),
    entryPointUrl: z.url().max(2000).nullable(),
    isActive: z.boolean(),
  })
  .partial();

const xbrlTagInputSchema = z.object({
  elementName: z.string().trim().min(1).max(500),
  labelEn: z.string().trim().max(500).optional(),
  labelDe: z.string().trim().max(500).optional(),
  dataType: z.string().trim().min(1).max(50).optional(),
  periodType: z.enum(XBRL_PERIOD_TYPES).optional(),
  balanceType: z.enum(XBRL_BALANCE_TYPES).optional(),
  isAbstract: z.boolean().default(false),
  sortOrder: z.number().int().min(0).max(1_000_000).default(0),
});

export const importXbrlTagsSchema = z.object({
  tags: z.array(xbrlTagInputSchema).min(1).max(100),
});

export const listXbrlTagsQuerySchema = z.object({
  taxonomyId: uuid.optional(),
  search: z.string().trim().min(1).max(200).optional(),
});

export const createXbrlTaggingInstanceSchema = z.object({
  tagId: uuid,
  taggedValue: z.string().max(10000),
  contextPeriod: z.string().trim().min(4).max(50),
  contextEntity: z.string().trim().max(255).optional(),
  unit: z.string().trim().max(50).optional(),
  decimals: z.number().int().min(-10).max(20).optional(),
  isExtension: z.boolean().default(false),
  reportId: uuid.optional(),
  documentId: uuid.optional(),
});

export const updateXbrlTaggingInstanceSchema = z
  .object({
    taggedValue: z.string().max(10000),
    contextPeriod: z.string().trim().min(4).max(50),
    contextEntity: z.string().trim().max(255).nullable(),
    unit: z.string().trim().max(50).nullable(),
    decimals: z.number().int().min(-10).max(20).nullable(),
    isExtension: z.boolean(),
  })
  .partial();

export const xbrlTaggingInstanceStatusSchema = z.object({
  status: z.enum(XBRL_INSTANCE_STATUSES),
});

export const listXbrlTaggingInstancesQuerySchema = z.object({
  tagId: uuid.optional(),
  taxonomyId: uuid.optional(),
  status: z.enum(XBRL_INSTANCE_STATUSES).optional(),
});

const ISO_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const NUMERIC = /^-?\d+(\.\d+)?$/;

/**
 * Checks a tagged fact against its taxonomy element: abstract elements are
 * not taggable, numeric types need a numeric value (monetary also an ISO 4217
 * unit), and the context period must match the element's period type
 * (`instant` = one date, `duration` = `start/end`). Returns the problems
 * found; an empty list means the fact is consistent.
 */
export function checkXbrlFact(
  tag: {
    dataType: string | null;
    periodType: string | null;
    isAbstract: boolean | null;
  },
  fact: { taggedValue: string; contextPeriod: string; unit: string | null },
): string[] {
  const problems: string[] = [];
  if (tag.isAbstract) {
    problems.push("Abstract elements cannot carry a value.");
    return problems;
  }
  const type = (tag.dataType ?? "").toLowerCase();
  const value = fact.taggedValue.trim();
  const numericTypes = [
    "monetary",
    "decimal",
    "integer",
    "shares",
    "pershare",
    "percent",
  ];
  if (numericTypes.some((t) => type.includes(t))) {
    if (!NUMERIC.test(value))
      problems.push(`A ${type} fact needs a numeric value.`);
    if (type.includes("monetary") && !/^[A-Z]{3}$/.test(fact.unit ?? ""))
      problems.push("A monetary fact needs an ISO 4217 currency unit.");
  } else if (type.includes("date")) {
    if (!ISO_DATE.test(value)) problems.push("A date fact needs YYYY-MM-DD.");
  } else if (type.includes("boolean")) {
    if (value !== "true" && value !== "false")
      problems.push("A boolean fact needs true or false.");
  } else if (value.length === 0) {
    problems.push("The fact has no value.");
  }

  if (tag.periodType === "instant" && !ISO_DATE.test(fact.contextPeriod)) {
    problems.push("An instant element needs a context period YYYY-MM-DD.");
  }
  if (tag.periodType === "duration") {
    const [start = "", end = "", extra] = fact.contextPeriod.split("/");
    if (
      extra !== undefined ||
      !ISO_DATE.test(start) ||
      !ISO_DATE.test(end) ||
      start > end
    ) {
      problems.push(
        "A duration element needs a context period YYYY-MM-DD/YYYY-MM-DD.",
      );
    }
  }
  return problems;
}

/** Display status of a taxonomy element for one organisation. */
export function xbrlTagDisplayStatus(
  instanceStatuses: readonly string[],
): "open" | "assigned" | "validated" | "faulty" {
  if (instanceStatuses.length === 0) return "open";
  if (instanceStatuses.includes("rejected")) return "faulty";
  if (instanceStatuses.every((s) => s === "validated" || s === "final"))
    return "validated";
  return "assigned";
}
