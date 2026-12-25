/**
 * [OP-502] Source scanner behind `apps/web/src/__tests__/i18n/no-hardcoded-ui-text.test.ts`.
 *
 * It parses each file with the TypeScript compiler (no regex guessing about
 * where JSX starts) and reports user-visible literal text in these shapes:
 *
 *   <p>Save changes</p>                    JSX text node
 *   <Button>{"Save"}</Button>              string literal as JSX child
 *   <span>{busy ? "Saving" : "Save"}</span> literal branches of a child
 *   <input placeholder="Search" />         text-bearing attribute (TEXT_PROPS)
 *   <Bar name="Open findings" />           series name of a chart element
 *   [{ value: "draft", label: "Draft" }]  option/column/tab objects (OBJECT_TEXT_KEYS)
 *   toast.error("Could not save")          toast / confirm / alert / prompt
 *   setError("Could not save")             message state setters
 *
 * A literal counts as text when it contains two consecutive letters after
 * the exclusions in `isUiText` (codes, units, URLs, keys, brand names).
 * Plain JavaScript so that `scripts/audit-i18n-usage.mjs` can use it as well
 * (its `--max-untranslated` ratchet counts files that show such text without
 * any catalogue binding); the test imports it through the `.d.mts` next to it.
 */
import ts from "typescript";

/**
 * @typedef {{ file: string, line: number, kind: string, text: string }} HardcodedTextFinding
 */

/** JSX attributes whose string value is shown to the user. */
const TEXT_PROPS = new Set([
  "title",
  "placeholder",
  "alt",
  "label",
  "aria-label",
  "aria-description",
  "aria-placeholder",
  "aria-roledescription",
  "aria-valuetext",
  "description",
  "subtitle",
  "heading",
  "tooltip",
  "emptyMessage",
  "emptyText",
  "confirmLabel",
  "cancelLabel",
  "submitLabel",
]);

/** Chart elements (recharts) whose `name` prop is a legend/tooltip label. */
const CHART_TAGS = new Set([
  "Bar",
  "Line",
  "Area",
  "Pie",
  "Radar",
  "Scatter",
  "Funnel",
  "ReferenceLine",
]);

/**
 * Object-literal keys whose string value ends up on screen: option lists,
 * column definitions, tab and step configs (`{ value: "x", label: "Draft" }`).
 */
const OBJECT_TEXT_KEYS = new Set([
  "label",
  "title",
  "placeholder",
  "description",
  "subtitle",
  "tooltip",
  "header",
  "heading",
  "emptyMessage",
  "confirmText",
  "cancelText",
]);

/** Message-state setters: `setError("…")`, `setSuccessMessage("…")`, … */
const MESSAGE_SETTER =
  /^set[A-Z]\w*(?:Error|Message|Msg|Notice|Feedback|Warning|Success|Info|Status)$/;
/** `setError` and `setMessage` themselves. */
const MESSAGE_SETTER_EXACT = new Set(["setError", "setMessage", "setNotice"]);

/**
 * Words that are the same in every locale and are never translated:
 * product and standard names, units. Upper-case codes ("PDF", "ISO 27001",
 * "KPI") are excluded by shape and need no entry here.
 */
const ALLOWED_WORDS = new Set([
  // Product and brand names
  "ARCTOS",
  "Arctos",
  "GitHub",
  "GitLab",
  "Jira",
  "Slack",
  "Teams",
  "Azure",
  "Okta",
  "Google",
  "Microsoft",
  "Entra",
  "ServiceNow",
  "Camunda",
  "Resend",
  "Ollama",
  "OpenAI",
  "Gemini",
  "Keycloak",
  "Postgres",
  "PostgreSQL",
  "Markdown",
  "Excel",
  "Word",
  "Signavio",
  "ArchiMate",
  "LeanIX",
  "TimescaleDB",
  "pgvector",
  "FreeTSA",
  "eIDAS",
  "Grundschutz",
  "XBRL",
  "iXBRL",
  // Units and unit-like symbols
  "ms",
  "px",
  "kg",
  "km",
  "kWh",
  "MWh",
  "GWh",
  "tCO2e",
  "tCO₂e",
  "CO2e",
  "CO₂e",
  "min",
  "h",
  "d",
  "pp",
  "vs",
  "e.V.",
]);

/**
 * Whole literals that are not translated, each with its reason.
 */
const ALLOWED_LITERALS = new Set([
  // Language names are shown as endonyms in language pickers by convention,
  // so a reader finds their own language whatever the UI language is.
  "Deutsch",
  "English",
  "Français",
  "Nederlands",
  "Italiano",
  "Español",
  "Polski",
  "Čeština",
  // Names of the colour themes (product names, like a brand)
  "Arctic",
  "Obsidian",
  "Polar",
  // Sample input in technical fields: an HTTP header name, a JSON body, the
  // start of a PEM certificate
  "Authorization",
  '{"key": "value"}',
  "MIICx...",
]);

function stripEntities(s) {
  return s.replace(/&(?:[a-zA-Z]+|#\d+|#x[0-9a-fA-F]+);/g, " ");
}

/** Does this literal read as text a user would expect in their language? */
/** @param {string} raw */
export function isUiText(raw) {
  const s = stripEntities(raw).replace(/\s+/g, " ").trim();
  if (!/\p{L}{2,}/u.test(s)) return false;
  // URLs, mail addresses, paths
  if (/^(?:https?:\/\/|mailto:|www\.)\S*$/.test(s)) return false;
  if (/^\/[\w\-./[\]{}:]*$/.test(s)) return false;
  if (
    /^[\w.+-]+@[\w-]+(?:\.[\w-]+)+(?:,\s*[\w.+-]+@[\w-]+(?:\.[\w-]+)+)*$/.test(
      s,
    )
  ) {
    return false;
  }
  // Catalogue keys handed to a component that translates them
  if (/^[a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9_-]+)+$/.test(s)) return false;
  // Date/number format masks
  if (/^[dMyYHhmsS.:/\- ]+$/.test(s)) return false;
  // CSS: utility class lists and inline style sheets
  if (/^[a-z0-9:[\]()./_!%#&>*-]+(?: [a-z0-9:[\]()./_!%#&>*-]+)*$/.test(s)) {
    const tokens = s.split(" ");
    if (
      /[:[]/.test(s) ||
      (tokens.every((tok) => tok.includes("-")) && /\d/.test(s))
    ) {
      return false;
    }
  }
  if (/^@media\b|[{;]\s*[a-z-]+\s*:/.test(s)) return false;
  if (ALLOWED_LITERALS.has(s)) return false;
  // Codes and acronyms: no lower-case letter at all ("PDF", "ISO 27001", "N/A")
  if (!/\p{Ll}/u.test(s)) return false;
  // Every word is an allowed name, a unit or a code
  const words = s.match(/[\p{L}][\p{L}\p{N}.₂-]*/gu) ?? [];
  const meaningful = words.filter(
    (w) =>
      !ALLOWED_WORDS.has(w) &&
      !ALLOWED_WORDS.has(w.replace(/[.-]+$/, "")) &&
      /\p{Ll}/u.test(w) &&
      /\p{L}{2,}/u.test(w),
  );
  return meaningful.length > 0;
}

function lineOf(sf, pos) {
  return sf.getLineAndCharacterOfPosition(pos).line + 1;
}

/** The literal text of a string-ish expression, or null. */
function literalText(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isTemplateExpression(node)) {
    // Only the literal parts: `${n} items` is text, `${a}${b}` is not.
    return [
      node.head.text,
      ...node.templateSpans.map((span) => span.literal.text),
    ].join(" ");
  }
  return null;
}

/** String leaves of a child expression: literals, ternary branches, `??`/`||`/`&&` operands. */
function childLiterals(node) {
  if (ts.isParenthesizedExpression(node)) return childLiterals(node.expression);
  if (literalText(node) !== null) return [node];
  if (ts.isConditionalExpression(node)) {
    return [...childLiterals(node.whenTrue), ...childLiterals(node.whenFalse)];
  }
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if (
      op === ts.SyntaxKind.QuestionQuestionToken ||
      op === ts.SyntaxKind.BarBarToken
    ) {
      return [...childLiterals(node.left), ...childLiterals(node.right)];
    }
    if (op === ts.SyntaxKind.AmpersandAmpersandToken)
      return childLiterals(node.right);
  }
  return [];
}

function calleeName(expr) {
  if (ts.isIdentifier(expr)) return expr.text;
  if (ts.isPropertyAccessExpression(expr)) {
    const target = calleeName(expr.expression);
    return target ? `${target}.${expr.name.text}` : null;
  }
  return null;
}

function isMessageCall(name) {
  if (name === "toast" || name.startsWith("toast.")) return true;
  if (/^(?:window\.)?(?:confirm|alert|prompt)$/.test(name)) return true;
  if (MESSAGE_SETTER_EXACT.has(name) || MESSAGE_SETTER.test(name)) return true;
  return false;
}

function tagName(node) {
  const parent = node.parent;
  return parent.tagName.getText();
}

/**
 * Which files the gate covers: everything that renders in the browser —
 * pages, layouts and components under `src/app`, `src/components` and
 * `src/hooks`. API routes, server-side libraries (`src/lib`, including the
 * PDF renderers) and tests are out of scope. `rel` is relative to
 * `apps/web/src` with forward slashes.
 */
/** @param {string} rel */
export function isInScope(rel) {
  if (!/\.tsx?$/.test(rel) || rel.endsWith(".d.ts")) return false;
  if (/\.(?:test|spec|stories)\.tsx?$/.test(rel)) return false;
  if (rel.includes("__tests__/")) return false;
  if (rel.startsWith("app/api/")) return false;
  return /^(?:app|components|hooks)\//.test(rel);
}

/** Scan one source text. `file` is only used for the report. */
/**
 * @param {string} file
 * @param {string} source
 * @returns {HardcodedTextFinding[]}
 */
export function scanSource(file, source) {
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    kind,
  );
  /** @type {HardcodedTextFinding[]} */
  const findings = [];
  const report = (node, what, text) => {
    const plain =
      ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
    if (!isUiText(text)) return;
    // In object literals and call arguments a single lower-case identifier
    // is a key or a state code (`label: "veryHigh"`, `setSaveStatus("saving")`),
    // resolved through the catalogue elsewhere. JSX text has no such use.
    if (
      plain &&
      /^(?:object|call):/.test(what) &&
      /^[a-z][A-Za-z0-9_]*$/.test(text.trim())
    ) {
      return;
    }
    findings.push({
      file,
      line: lineOf(sf, node.getStart(sf)),
      kind: what,
      text: text.replace(/\s+/g, " ").trim().slice(0, 80),
    });
  };

  const visit = (node) => {
    if (ts.isJsxText(node)) {
      report(node, "jsx-text", node.text);
    } else if (
      ts.isJsxExpression(node) &&
      node.expression &&
      (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))
    ) {
      for (const leaf of childLiterals(node.expression)) {
        report(leaf, "jsx-child", literalText(leaf) ?? "");
      }
    } else if (ts.isJsxAttribute(node) && node.initializer) {
      const name = node.name.getText(sf);
      const isText =
        TEXT_PROPS.has(name) ||
        (name === "name" && CHART_TAGS.has(tagName(node.parent)));
      if (isText) {
        const init = node.initializer;
        if (ts.isStringLiteral(init)) {
          report(init, `prop:${name}`, init.text);
        } else if (ts.isJsxExpression(init) && init.expression) {
          for (const leaf of childLiterals(init.expression)) {
            report(leaf, `prop:${name}`, literalText(leaf) ?? "");
          }
        }
      }
    } else if (
      ts.isPropertyAssignment(node) &&
      OBJECT_TEXT_KEYS.has(node.name.getText(sf).replace(/["']/g, ""))
    ) {
      for (const leaf of childLiterals(node.initializer)) {
        report(
          leaf,
          `object:${node.name.getText(sf)}`,
          literalText(leaf) ?? "",
        );
      }
    } else if (ts.isCallExpression(node)) {
      const name = calleeName(node.expression);
      const first = node.arguments[0];
      if (name && first && isMessageCall(name)) {
        for (const leaf of childLiterals(first)) {
          report(leaf, `call:${name}`, literalText(leaf) ?? "");
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return findings;
}
