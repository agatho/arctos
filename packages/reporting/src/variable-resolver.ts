// Sprint 30: Safe variable resolver for report templates
// Whitelist-based — no eval(), no template injection

const VARIABLE_PATTERN = /\{\{([a-zA-Z0-9_.]+)\}\}/g;

/** Allowed top-level variable namespaces */
const ALLOWED_NAMESPACES = new Set([
  "org",
  "report",
  "period",
  "author",
  "erm",
  "ics",
  "isms",
  "dpms",
  "esg",
  "bcms",
  "audit",
  "tprm",
]);

export interface VariableContext {
  org?: {
    name?: string;
    code?: string;
    [key: string]: unknown;
  };
  report?: {
    date?: string;
    title?: string;
    [key: string]: unknown;
  };
  period?: {
    start?: string;
    end?: string;
    label?: string;
    [key: string]: unknown;
  };
  author?: {
    name?: string;
    email?: string;
    [key: string]: unknown;
  };
  [namespace: string]: Record<string, unknown> | undefined;
}

/**
 * Safely resolve nested property from dot-notated path.
 * Returns undefined if path is invalid or namespace not allowed.
 */
function getNestedValue(
  obj: VariableContext,
  path: string,
): string | undefined {
  const parts = path.split(".");
  if (parts.length < 2) return undefined;

  const namespace = parts[0];
  if (namespace === undefined || !ALLOWED_NAMESPACES.has(namespace)) {
    return undefined;
  }

  // [OP-065] The header comment of this function says "Safely resolve nested
  // property". The access `(current as Record<string, unknown>)[part]`,
  // however, did not ask for OWN properties but ran into the prototype
  // chain. Measured on 2026-09-03 against 01d0e4cc with
  // `{ org: { name: "ACME" } }`:
  //
  //   {{org.name}}         → "ACME"
  //   {{org.unbekannt}}    → ""
  //   {{org.constructor}}  → "function Object() { [native code] }"
  //   {{org.__proto__}}    → "[object Object]"
  //
  // The text of a report template is thus a way to write foreign content
  // into a generated report. `VARIABLE_PATTERN` only allows two segments, so
  // the depth was limited — the class of defect is not. `Object.hasOwn` asks
  // exactly what was meant.
  //
  // What matters here is the DIFFERENCE between the two exits, which this
  // function has always made and which `tests/variable-resolver.test.ts`
  // pins down: `undefined` means "path not resolvable" and leaves `{{…}}` as
  // a placeholder (visibility while drafting the template), whereas a
  // resolved but empty value yields "". A missing OWN property belongs in the
  // second bucket — before, it got there via `undefined`, now via the same
  // route. An early exit at this point would have changed the contract.
  let current: unknown = obj;
  for (const part of parts) {
    if (current == null || typeof current !== "object") return undefined;
    current = Object.hasOwn(current, part)
      ? (current as Record<string, unknown>)[part]
      : undefined;
  }

  if (current == null) return "";
  return String(current);
}

/**
 * Resolve all {{variable}} placeholders in a text string.
 * Unknown variables are left as-is (for debugging visibility).
 */
export function resolveVariables(
  text: string,
  context: VariableContext,
): string {
  return text.replace(VARIABLE_PATTERN, (match, path: string) => {
    const value = getNestedValue(context, path);
    return value !== undefined ? value : match;
  });
}

/**
 * Extract all variable references from a template string.
 */
export function extractVariables(text: string): string[] {
  const matches: string[] = [];
  let match: RegExpExecArray | null;
  const pattern = new RegExp(VARIABLE_PATTERN);
  while ((match = pattern.exec(text)) !== null) {
    // The pattern's capture group is present on a match; `?? ""` spells that
    // out instead of asserting it with `!`.
    matches.push(match[1] ?? "");
  }
  return [...new Set(matches)];
}

/**
 * Validate that all referenced variables exist in the context.
 */
export function validateVariables(
  text: string,
  context: VariableContext,
): { valid: boolean; missing: string[] } {
  const variables = extractVariables(text);
  const missing = variables.filter(
    (v) => getNestedValue(context, v) === undefined,
  );
  return { valid: missing.length === 0, missing };
}
