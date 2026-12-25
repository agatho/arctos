// [OP-520] Editing arbitrary JSON values in a form without losing their type.
//
// Plugin configuration and plugin settings are free JSON. A plain text box
// would turn the number 3 into the string "3" on the next save, so every
// value is edited together with its kind, and the kind decides how the text
// is parsed back. A value read and saved unchanged comes back identical.

export type ValueKind = "string" | "number" | "boolean" | "json";

export const VALUE_KINDS: readonly ValueKind[] = [
  "string",
  "number",
  "boolean",
  "json",
];

export function kindOf(value: unknown): ValueKind {
  if (typeof value === "string") return "string";
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  return "json";
}

export function textOf(value: unknown): string {
  switch (kindOf(value)) {
    case "string":
      return value as string;
    case "number":
    case "boolean":
      return String(value);
    default:
      return JSON.stringify(value === undefined ? null : value, null, 2);
  }
}

type ParsedValue = { ok: true; value: unknown } | { ok: false };

export function parseValue(kind: ValueKind, text: string): ParsedValue {
  switch (kind) {
    case "string":
      return { ok: true, value: text };
    case "number": {
      const n = Number(text.trim());
      return text.trim() !== "" && Number.isFinite(n)
        ? { ok: true, value: n }
        : { ok: false };
    }
    case "boolean":
      if (text === "true") return { ok: true, value: true };
      if (text === "false") return { ok: true, value: false };
      return { ok: false };
    default:
      try {
        return { ok: true, value: JSON.parse(text) as unknown };
      } catch {
        return { ok: false };
      }
  }
}

/** One field a plugin's `configSchema` (JSON Schema, `properties`) declares. */
export interface SchemaField {
  key: string;
  kind: ValueKind;
  integer: boolean;
  options: string[] | null;
  title: string | null;
  description: string | null;
  required: boolean;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * The fields of a JSON-Schema-like `configSchema`. An empty or unknown shape
 * yields no fields; the caller then offers a free key/value editor.
 */
export function schemaFields(schema: unknown): SchemaField[] {
  if (!isRecord(schema) || !isRecord(schema.properties)) return [];
  const required = Array.isArray(schema.required)
    ? schema.required.filter((r): r is string => typeof r === "string")
    : [];
  return Object.entries(schema.properties).map(([key, raw]) => {
    const prop = isRecord(raw) ? raw : {};
    const type = typeof prop.type === "string" ? prop.type : "";
    const options = Array.isArray(prop.enum)
      ? prop.enum.filter((o): o is string => typeof o === "string")
      : null;
    const kind: ValueKind =
      options && options.length > 0
        ? "string"
        : type === "string"
          ? "string"
          : type === "number" || type === "integer"
            ? "number"
            : type === "boolean"
              ? "boolean"
              : "json";
    return {
      key,
      kind,
      integer: type === "integer",
      options: options && options.length > 0 ? options : null,
      title: typeof prop.title === "string" ? prop.title : null,
      description:
        typeof prop.description === "string" ? prop.description : null,
      required: required.includes(key),
    };
  });
}
