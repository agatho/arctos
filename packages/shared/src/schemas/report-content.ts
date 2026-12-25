import { z } from "zod";

// [OP-474] Report content: data placeholders (`content_placeholder`) and
// narrative templates (`narrative_template` / `narrative_instance`). A
// template is text with `{{TOKEN}}` markers; rendering resolves each token
// through the organisation's placeholder of that name.

const uuid = z.string().guid();

// ──────────── Placeholders ────────────

export const PLACEHOLDER_CATEGORIES = [
  "organization",
  "risk",
  "control",
  "compliance",
  "audit",
  "kpi",
  "date",
  "general",
] as const;

export const PLACEHOLDER_SOURCE_TYPES = [
  "static",
  "organization_field",
  "entity_count",
  "current_date",
] as const;

/** Organisation master-data fields a placeholder may read. */
export const PLACEHOLDER_ORG_FIELDS = [
  "name",
  "short_name",
  "legal_form",
  "lei",
  "city",
  "country_code",
  "org_code",
] as const;

/** Live counts a placeholder may read. */
export const PLACEHOLDER_ENTITY_COUNTS = [
  "risks_total",
  "risks_open",
  "controls_total",
  "controls_effective",
  "findings_open",
  "incidents_open",
] as const;

export const PLACEHOLDER_DATE_FORMATS = [
  "yyyy-MM-dd",
  "dd.MM.yyyy",
  "MM/dd/yyyy",
  "yyyy",
  "quarter",
] as const;

const PLACEHOLDER_TOKEN_PATTERN = /^[A-Z][A-Z0-9_]{1,99}$/;

interface PlaceholderSource {
  sourceType: string | null | undefined;
  sourceField?: string | null;
  staticValue?: string | null;
  formatPattern?: string | null;
}

/**
 * The source configuration a placeholder needs for its source type. Used on
 * create and — against the merged row — on update, so a partial update cannot
 * leave a placeholder that cannot be resolved.
 */
export function placeholderSourceIssues(p: PlaceholderSource): string[] {
  switch (p.sourceType) {
    case "static":
      return p.staticValue ? [] : ["staticValue is required for static"];
    case "organization_field":
      return (PLACEHOLDER_ORG_FIELDS as readonly string[]).includes(
        p.sourceField ?? "",
      )
        ? []
        : ["sourceField must name an organisation field"];
    case "entity_count":
      return (PLACEHOLDER_ENTITY_COUNTS as readonly string[]).includes(
        p.sourceField ?? "",
      )
        ? []
        : ["sourceField must name a supported count"];
    case "current_date":
      return !p.formatPattern ||
        (PLACEHOLDER_DATE_FORMATS as readonly string[]).includes(
          p.formatPattern,
        )
        ? []
        : ["formatPattern must be a supported date format"];
    default:
      return ["sourceType is not supported"];
  }
}

const placeholderFields = {
  token: z
    .string()
    .trim()
    .regex(
      PLACEHOLDER_TOKEN_PATTERN,
      "must be upper case letters, digits and underscores",
    ),
  label: z.string().trim().min(1).max(255),
  description: z.string().max(2000).nullable(),
  category: z.enum(PLACEHOLDER_CATEGORIES),
  sourceType: z.enum(PLACEHOLDER_SOURCE_TYPES),
  sourceField: z.string().trim().max(100).nullable(),
  staticValue: z.string().max(5000).nullable(),
  formatPattern: z.string().trim().max(100).nullable(),
  isActive: z.boolean(),
};

export const createContentPlaceholderSchema = z
  .object({
    ...placeholderFields,
    description: placeholderFields.description.optional(),
    category: placeholderFields.category.default("general"),
    sourceField: placeholderFields.sourceField.optional(),
    staticValue: placeholderFields.staticValue.optional(),
    formatPattern: placeholderFields.formatPattern.optional(),
    isActive: placeholderFields.isActive.default(true),
  })
  .superRefine((v, ctx) => {
    for (const message of placeholderSourceIssues(v)) {
      ctx.addIssue({ code: "custom", message, path: ["sourceType"] });
    }
  });

export const updateContentPlaceholderSchema = z
  .object(placeholderFields)
  .partial();

export const listContentPlaceholdersQuerySchema = z.object({
  category: z.enum(PLACEHOLDER_CATEGORIES).optional(),
  isActive: z.enum(["true", "false"]).optional(),
});

/** Formats a date with one of `PLACEHOLDER_DATE_FORMATS` (UTC). */
export function formatPlaceholderDate(date: Date, pattern: string): string {
  const yyyy = String(date.getUTCFullYear());
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  switch (pattern) {
    case "dd.MM.yyyy":
      return `${dd}.${mm}.${yyyy}`;
    case "MM/dd/yyyy":
      return `${mm}/${dd}/${yyyy}`;
    case "yyyy":
      return yyyy;
    case "quarter":
      return `Q${Math.floor(date.getUTCMonth() / 3) + 1} ${yyyy}`;
    default:
      return `${yyyy}-${mm}-${dd}`;
  }
}

// ──────────── Narrative templates ────────────

export const NARRATIVE_CATEGORIES = [
  "executive_summary",
  "risk_section",
  "control_section",
  "compliance_section",
  "audit_section",
  "general",
] as const;

const NARRATIVE_TEMPLATE_STATUSES = ["draft", "published", "archived"] as const;
type NarrativeTemplateStatus = (typeof NARRATIVE_TEMPLATE_STATUSES)[number];

export const NARRATIVE_TEMPLATE_TRANSITIONS: Readonly<
  Record<NarrativeTemplateStatus, readonly NarrativeTemplateStatus[]>
> = {
  draft: ["published"],
  published: ["draft", "archived"],
  archived: ["draft"],
};

const NARRATIVE_INSTANCE_STATUSES = [
  "draft",
  "rendered",
  "approved",
  "published",
] as const;
type NarrativeInstanceStatus = (typeof NARRATIVE_INSTANCE_STATUSES)[number];

export const NARRATIVE_INSTANCE_TRANSITIONS: Readonly<
  Record<NarrativeInstanceStatus, readonly NarrativeInstanceStatus[]>
> = {
  // Instances are created already rendered (POST …/render); a new rendering
  // is a new instance, so the snapshot of an approved text never changes.
  draft: [],
  rendered: ["approved"],
  approved: ["published"],
  published: [],
};

interface NarrativeBlock {
  kind: "text" | "placeholder";
  value: string;
}

const TOKEN_MARKER = /\{\{\s*([A-Z][A-Z0-9_]{1,99})\s*\}\}/g;

/** Splits template text into text and placeholder blocks. */
export function parseNarrativeContent(content: string): {
  blocks: NarrativeBlock[];
  placeholders: string[];
} {
  const blocks: NarrativeBlock[] = [];
  const placeholders: string[] = [];
  let last = 0;
  for (const m of content.matchAll(TOKEN_MARKER)) {
    const at = m.index ?? 0;
    if (at > last)
      blocks.push({ kind: "text", value: content.slice(last, at) });
    const token = m[1] ?? "";
    blocks.push({ kind: "placeholder", value: token });
    if (!placeholders.includes(token)) placeholders.push(token);
    last = at + m[0].length;
  }
  if (last < content.length)
    blocks.push({ kind: "text", value: content.slice(last) });
  return { blocks, placeholders };
}

/** Reads stored `content_blocks` defensively (the column is untyped jsonb). */
export function readNarrativeBlocks(raw: unknown): NarrativeBlock[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((b): NarrativeBlock[] => {
    if (!b || typeof b !== "object") return [];
    const { kind, value } = b as { kind?: unknown; value?: unknown };
    if (typeof value !== "string") return [];
    return kind === "placeholder"
      ? [{ kind: "placeholder", value }]
      : [{ kind: "text", value }];
  });
}

/** Template text with `{{TOKEN}}` markers, as the author wrote it. */
export function narrativeBlocksToContent(
  blocks: readonly NarrativeBlock[],
): string {
  return blocks
    .map((b) => (b.kind === "placeholder" ? `{{${b.value}}}` : b.value))
    .join("");
}

/** Substitutes resolved values; unresolved tokens stay visible and are listed. */
export function renderNarrativeBlocks(
  blocks: readonly NarrativeBlock[],
  values: Readonly<Record<string, string>>,
): { text: string; missing: string[] } {
  const missing: string[] = [];
  const text = blocks
    .map((b) => {
      if (b.kind === "text") return b.value;
      if (b.value in values) return values[b.value];
      if (!missing.includes(b.value)) missing.push(b.value);
      return `{{${b.value}}}`;
    })
    .join("");
  return { text, missing };
}

export const createNarrativeTemplateSchema = z.object({
  name: z.string().trim().min(1).max(255),
  description: z.string().max(2000).optional(),
  category: z.enum(NARRATIVE_CATEGORIES).default("general"),
  language: z.enum(["de", "en"]).default("de"),
  content: z.string().max(50000).default(""),
});

export const updateNarrativeTemplateSchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    description: z.string().max(2000).nullable(),
    category: z.enum(NARRATIVE_CATEGORIES),
    language: z.enum(["de", "en"]),
    content: z.string().max(50000),
  })
  .partial();

export const narrativeTemplateStatusSchema = z.object({
  status: z.enum(NARRATIVE_TEMPLATE_STATUSES),
});

export const renderNarrativeSchema = z.object({
  entityType: z.string().trim().min(1).max(50).optional(),
  entityId: uuid.optional(),
  reportId: uuid.optional(),
});

export const narrativeInstanceStatusSchema = z.object({
  status: z.enum(NARRATIVE_INSTANCE_STATUSES),
});

export const listNarrativeTemplatesQuerySchema = z.object({
  status: z.enum(NARRATIVE_TEMPLATE_STATUSES).optional(),
  category: z.enum(NARRATIVE_CATEGORIES).optional(),
});
