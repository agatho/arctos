// [OP-520] Evaluation of a DMN decision table, shared by
// POST /dmn/:id/evaluate, POST /dmn/:id/batch-test and the decision page.
//
// Two defects lived in the route-local copy: conditions were compared
// without decoding the XML entities a modeler writes (`&lt;1000` never
// matched `<1000`), and the batch test evaluated nothing — it returned no
// matches and `passed: true` for every case, with a "coverage" counted from
// the input columns instead of the rules.
//
// Supported input entries (the S-FEEL subset decision tables use):
//   "-" or empty          any value
//   "text"                string equality
//   "a","b"               one of the listed strings (or numbers)
//   <n  <=n  >n  >=n      numeric comparison
//   [a..b] (a..b] ...     numeric range, brackets inclusive, parentheses or
//                         reversed brackets exclusive
//   not(entry)            negation of any of the above
//   true / false / n      boolean or numeric equality

interface DmnColumnDef {
  id: string;
  name: string;
  type: string;
}

interface DmnRule {
  inputs: string[];
  outputs: string[];
}

interface DmnDecisionLike {
  dmnXml: string;
  hitPolicy: string | null;
  inputSchema: unknown;
  outputSchema: unknown;
}

const XML_ENTITIES: Record<string, string> = {
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  amp: "&",
};

function entryText(entry: string): string {
  return (entry.match(/<text>([\s\S]*?)<\/text>/i)?.[1]?.trim() ?? "").replace(
    /&(lt|gt|quot|apos|amp);/g,
    (_, name: string) => XML_ENTITIES[name] ?? "",
  );
}

/** The rules of a DMN decision table, entries decoded. */
export function parseDmnRules(xml: string): DmnRule[] {
  const rules = xml.match(/<rule[^>]*>[\s\S]*?<\/rule>/gi) ?? [];
  return rules.map((rule) => ({
    inputs: (rule.match(/<inputEntry[^>]*>[\s\S]*?<\/inputEntry>/gi) ?? []).map(
      entryText,
    ),
    outputs: (
      rule.match(/<outputEntry[^>]*>[\s\S]*?<\/outputEntry>/gi) ?? []
    ).map(entryText),
  }));
}

const unquote = (s: string) =>
  s.length >= 2 && s.startsWith('"') && s.endsWith('"') ? s.slice(1, -1) : s;

function splitList(entry: string): string[] {
  // Commas inside quotes do not separate.
  const parts: string[] = [];
  let current = "";
  let quoted = false;
  for (const ch of entry) {
    if (ch === '"') quoted = !quoted;
    if (ch === "," && !quoted) {
      parts.push(current.trim());
      current = "";
    } else current += ch;
  }
  parts.push(current.trim());
  return parts;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function matchesSingle(value: unknown, entry: string): boolean {
  const e = entry.trim();
  if (e === "" || e === "-") return true;

  const not = e.match(/^not\s*\(([\s\S]*)\)$/i);
  if (not) return !matchesEntry(value, not[1] ?? "");

  const range = e.match(
    /^([[(\]])\s*(-?[\d.]+)\s*\.\.\s*(-?[\d.]+)\s*([\])[])$/,
  );
  if (range) {
    const n = asNumber(value);
    if (n === null) return false;
    const lo = Number(range[2]);
    const hi = Number(range[3]);
    const loOk = range[1] === "[" ? n >= lo : n > lo;
    const hiOk = range[4] === "]" ? n <= hi : n < hi;
    return loOk && hiOk;
  }

  const cmp = e.match(/^(<=|>=|<|>)\s*(-?[\d.]+)$/);
  if (cmp) {
    const n = asNumber(value);
    if (n === null) return false;
    const limit = Number(cmp[2]);
    switch (cmp[1]) {
      case "<":
        return n < limit;
      case "<=":
        return n <= limit;
      case ">":
        return n > limit;
      default:
        return n >= limit;
    }
  }

  if (e === "true" || e === "false") return String(value) === e;

  const literal = unquote(e);
  const n = asNumber(value);
  const m = asNumber(literal);
  if (!e.startsWith('"') && n !== null && m !== null) return n === m;
  return String(value ?? "") === literal;
}

/** True when `value` satisfies the input entry. */
function matchesEntry(value: unknown, entry: string): boolean {
  const parts = splitList(entry.trim());
  return parts.length > 1
    ? parts.some((p) => matchesSingle(value, p))
    : matchesSingle(value, entry);
}

function outputValue(raw: string, type: string | undefined): unknown {
  if (type === "number") {
    const n = asNumber(raw);
    if (n !== null) return n;
  }
  if (type === "boolean" && (raw === "true" || raw === "false"))
    return raw === "true";
  return unquote(raw);
}

interface DmnEvaluation {
  matchedRules: number[];
  outputs: Record<string, unknown>[];
  hitPolicy: string;
  inputsUsed: Record<string, unknown>;
  totalRules: number;
}

/** Evaluates the decision table for one set of inputs. */
export function evaluateDmnRules(
  decision: DmnDecisionLike,
  inputs: Record<string, unknown>,
): DmnEvaluation {
  const inputSchema = (decision.inputSchema as DmnColumnDef[] | null) ?? [];
  const outputSchema = (decision.outputSchema as DmnColumnDef[] | null) ?? [];
  const hitPolicy = decision.hitPolicy ?? "UNIQUE";
  const rules = parseDmnRules(decision.dmnXml);
  const matchedRules: number[] = [];
  const outputs: Record<string, unknown>[] = [];

  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i]!;
    const match = rule.inputs.every((entry, col) => {
      const column = inputSchema[col];
      if (!column) return true;
      return matchesEntry(inputs[column.id] ?? inputs[column.name], entry);
    });
    if (!match) continue;
    matchedRules.push(i);
    const output: Record<string, unknown> = {};
    rule.outputs.forEach((raw, col) => {
      const column = outputSchema[col];
      if (column) output[column.id] = outputValue(raw, column.type);
    });
    outputs.push(output);
    if (hitPolicy === "UNIQUE" || hitPolicy === "FIRST") break;
  }

  return {
    matchedRules,
    outputs,
    hitPolicy,
    inputsUsed: inputs,
    totalRules: rules.length,
  };
}

/**
 * True when one of the outputs carries every expected value (compared as
 * strings, so `5` and `"5"` agree).
 */
export function outputsMeetExpectation(
  outputs: Record<string, unknown>[],
  expected: Record<string, unknown>,
): boolean {
  return outputs.some((out) =>
    Object.entries(expected).every(
      ([key, value]) => String(out[key]) === String(value),
    ),
  );
}
