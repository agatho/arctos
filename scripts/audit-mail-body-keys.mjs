#!/usr/bin/env node
/**
 * [OP-224]
 *
 * `packages/email/src/messages/` holds a localised body catalogue: a
 * `bodyKey` on a notification/mail write resolves its title and message in
 * the RECIPIENT's language at read time, instead of the writer's language at
 * write time (see `packages/email/src/messages/de.ts` for the full defect
 * this fixes). Roughly 45 cron jobs still write pre-rendered `title` /
 * `message` strings and rely on the stored-string fallback in
 * `GenericNotification` — migrating all of them at once is out of scope for
 * the task that introduced the mechanism, so this is a ratchet instead: the
 * count of call sites still on the fallback may fall, never rise.
 *
 * A "call site" here is a literal object-argument call to `insertNotification`,
 * `insertNotifications`, or `enqueueEmail` — i.e. a place that actually
 * authors the notification/mail content — as opposed to a function
 * declaration or a pass-through call that forwards someone else's already-built
 * params object (`enqueueEmail(enqueueParams)`), which this script cannot
 * inspect statically and therefore does not count either way.
 *
 * Two rules narrow that further to sites where `bodyKey` could ever take
 * effect — both are "this call structurally cannot honour bodyKey, so
 * counting it would put an unremovable floor under the ratchet":
 *
 *   1. `EXCLUDED_FILES` — `notify.ts` forwards whatever `templateData` a
 *      cron already built (`data: {...payload.templateData, notificationTitle,
 *      …}`) without authoring it. The literal token "bodyKey" can never
 *      appear in ITS call text no matter how many crons add it to their own
 *      `templateData`.
 *   2. Generic-key-only — `bodyKey` is read solely by `GenericNotification`
 *      (see `packages/email/src/render.ts`'s generic branch and
 *      `packages/email/src/templates/GenericNotification.tsx`). A call whose
 *      `templateKey` is a DEDICATED key (`DEDICATED_TEMPLATE_KEYS` in
 *      `packages/email/src/template-registry.ts`, e.g. `notification_digest`)
 *      never reaches that component, so `bodyKey` could never take effect
 *      there either. The generic key set is read from `template-registry.ts`
 *      by parsing its source (this script runs under plain `node`, without a
 *      TypeScript loader) rather than duplicating the list by hand, so the
 *      two cannot drift apart. A call whose `templateKey` is not a literal
 *      string (a variable, e.g. `templateKey: params.templateKey`) is
 *      indeterminate and — like the object-literal check above — is skipped
 *      rather than guessed at in either direction. A ternary between two
 *      literals (`isOverdue ? "a" : "b"`) counts only if EVERY branch is a
 *      generic key.
 *
 * [OP-450] Calls were the only thing inspected, so two shapes stayed
 * invisible: a builder returning the object from an arrow function
 * (`notifyEach(job, rows, (r) => ({ … }))`, the OP-444 crons) and a direct
 * `tx.insert(notification).values({ … })` (the OP-448 routes). A second
 * pass now finds every object literal with a generic `templateKey` and
 * judges it by the same rules. On the tree before OP-444/OP-448 it reports
 * 41 sites on the fallback; the previous scan reported 0. Arguments of
 * helpers that set `bodyKey` themselves (`BODY_KEY_HELPERS`) are skipped.
 *
 * Usage:
 *   node scripts/audit-mail-body-keys.mjs [--json] --max N
 */
import fs from "node:fs";
import path from "node:path";
import url from "node:url";

const repoRoot = path.resolve(
  path.dirname(url.fileURLToPath(import.meta.url)),
  "..",
);

const argv = process.argv.slice(2);
const asJson = argv.includes("--json");
const maxIdx = argv.indexOf("--max");
const max = maxIdx >= 0 ? Number(argv[maxIdx + 1]) : Number.POSITIVE_INFINITY;

const TARGET_FUNCTIONS = [
  "insertNotification",
  "insertNotifications",
  "enqueueEmail",
];

const SCAN_ROOTS = [
  path.join(repoRoot, "apps/worker/src"),
  path.join(repoRoot, "apps/web/src"),
  path.join(repoRoot, "packages/mail/src"),
];

/**
 * Pure plumbing, excluded even though it contains a literal-object call to
 * `enqueueEmail`. `notify.ts` forwards whatever a cron already put in
 * `templateData` (`data: {...payload.templateData, notificationTitle, …}`) —
 * it never authors content itself, so the literal text "bodyKey" can never
 * appear in ITS call regardless of how many crons migrate. Counting it would
 * put a permanent floor under the ratchet that no migration could remove.
 */
const EXCLUDED_FILES = [path.join(repoRoot, "apps/worker/src/lib/notify.ts")];

/**
 * [OP-450] Helpers that derive `bodyKey` from their own arguments, so the
 * object passed to them carries no `bodyKey` of its own:
 * `sendAccountMail` (apps/web/src/lib/account-mail.ts) maps `purpose` to the
 * account body keys.
 */
const BODY_KEY_HELPERS = ["sendAccountMail"];

/**
 * Parses the generic template key set out of `template-registry.ts`'s
 * source text rather than importing it (this script runs under plain
 * `node`, with no TypeScript loader). Top-level keys of the
 * `GENERIC_TEMPLATES` object literal are indented exactly two spaces and
 * open a nested object (`  breach_72h_warning: {`); nested fields
 * (`severity`, `subject`, `de`, `en`) sit deeper and are not matched.
 */
function readGenericTemplateKeys() {
  const registryPath = path.join(
    repoRoot,
    "packages/email/src/template-registry.ts",
  );
  const src = fs.readFileSync(registryPath, "utf8");
  const start = src.indexOf("export const GENERIC_TEMPLATES");
  const end = src.indexOf("} as const satisfies", start);
  if (start < 0 || end < 0) {
    throw new Error(
      "GENERIC_TEMPLATES block not found in template-registry.ts — has it moved?",
    );
  }
  const block = src.slice(start, end);
  const keys = new Set();
  for (const m of block.matchAll(/^ {2}([A-Za-z_]\w*):\s*\{/gm)) {
    keys.add(m[1]);
  }
  if (keys.size === 0) {
    throw new Error(
      "Parsed zero generic template keys — the extraction regex no longer matches template-registry.ts's layout.",
    );
  }
  return keys;
}

const GENERIC_KEYS = readGenericTemplateKeys();

// ── helpers ────────────────────────────────────────────────────────────────

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".next") continue;
      walk(p, out);
    } else if (
      (p.endsWith(".ts") || p.endsWith(".tsx")) &&
      !p.endsWith(".test.ts") &&
      !p.endsWith(".test.tsx") &&
      !p.includes(`${path.sep}__tests__${path.sep}`) &&
      !p.includes(`${path.sep}tests${path.sep}`)
    ) {
      out.push(p);
    }
  }
  return out;
}

/**
 * Extracts the text between the parentheses of a call, starting right after
 * the opening `(`. Tracks nested parens and skips over string/template
 * literals so a `)` or `bodyKey` inside a string does not confuse the count.
 */
function extractCallArgs(src, openParenIndex) {
  let i = openParenIndex + 1;
  let depth = 1;
  let out = "";
  while (i < src.length && depth > 0) {
    const ch = src[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      let j = i + 1;
      while (j < src.length && src[j] !== quote) {
        if (src[j] === "\\") j++;
        j++;
      }
      out += src.slice(i, Math.min(j + 1, src.length));
      i = j + 1;
      continue;
    }
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) break;
    }
    out += ch;
    i++;
  }
  return out;
}

/** True when `line` is a declaration of `name`, not a call. */
function isDeclarationLine(line, name) {
  return new RegExp(
    `^\\s*(export\\s+)?(async\\s+)?function\\s+${name}\\s*\\(`,
  ).test(line);
}

/**
 * Given the position right after a field's `:`, extracts the value
 * expression up to the next comma at the SAME nesting depth (so a comma
 * inside a nested object/array/call doesn't end it early), or up to the
 * enclosing object's closing bracket if there is no trailing comma. Skips
 * over string/template literals so a comma or brace inside one is not
 * mistaken for structure.
 */
function extractFieldValue(text, startIndex) {
  let i = startIndex;
  while (i < text.length && /\s/.test(text[i])) i++;
  let depth = 0;
  let out = "";
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      let j = i + 1;
      while (j < text.length && text[j] !== quote) {
        if (text[j] === "\\") j++;
        j++;
      }
      out += text.slice(i, Math.min(j + 1, text.length));
      i = j + 1;
      continue;
    }
    if (ch === "{" || ch === "[" || ch === "(") {
      depth++;
      out += ch;
      i++;
      continue;
    }
    if (ch === "}" || ch === "]" || ch === ")") {
      if (depth === 0) break; // the enclosing object's own close
      depth--;
      out += ch;
      i++;
      continue;
    }
    if (ch === "," && depth === 0) break;
    out += ch;
    i++;
  }
  return out;
}

/**
 * Classifies a call's `templateKey` field:
 *   "generic"       — a literal (or every branch of a ternary between
 *                      literals) is a GENERIC_TEMPLATES key.
 *   "not-generic"    — resolves to a literal that is not a generic key
 *                      (a dedicated key, or something unrecognised).
 *   "indeterminate" — no `templateKey` field, or its value is not a
 *                      string literal / ternary-of-literals (e.g. a bare
 *                      variable) — cannot be checked statically.
 */
function classifyTemplateKey(args) {
  const m = /\btemplateKey\s*:/.exec(args);
  if (!m) return "indeterminate";
  const value = extractFieldValue(args, m.index + m[0].length);
  const literals = [...value.matchAll(/["'`]([A-Za-z_]\w*)["'`]/g)].map(
    (mm) => mm[1],
  );
  if (literals.length === 0) return "indeterminate";
  return literals.every((key) => GENERIC_KEYS.has(key))
    ? "generic"
    : "not-generic";
}

// ── scan ───────────────────────────────────────────────────────────────────

const files = SCAN_ROOTS.flatMap((root) => walk(root)).filter(
  (f) => !EXCLUDED_FILES.includes(f),
);
const missing = []; // { file, line, fn }
let candidateCount = 0;

/**
 * [OP-450] Index of the bracket that closes the one at `open`, skipping
 * comments and string and template literals; -1 if unbalanced. Comments
 * matter: an apostrophe in a comment inside an argument ("the applicant's
 * language") would otherwise open a string that never closes.
 */
function matchClose(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (ch === "/" && src[i + 1] === "/") {
      const nl = src.indexOf("\n", i);
      i = nl < 0 ? src.length : nl;
      continue;
    }
    if (ch === "/" && src[i + 1] === "*") {
      const endc = src.indexOf("*/", i + 2);
      i = endc < 0 ? src.length : endc + 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      let j = i + 1;
      while (j < src.length && src[j] !== ch) {
        if (src[j] === "\\") j++;
        j++;
      }
      i = j;
      continue;
    }
    if (ch === "{" || ch === "[" || ch === "(") depth++;
    else if (ch === "}" || ch === "]" || ch === ")") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * [OP-450] The innermost object literal around position `at`: the nearest
 * `{` before it whose matching `}` lies after it. Searches at most 6000
 * characters back, far more than any notification object spans.
 */
function enclosingObject(src, at) {
  for (let s = at - 1; s >= 0 && at - s < 6000; s--) {
    if (src[s] !== "{") continue;
    const close = matchClose(src, s);
    if (close > at) return { start: s, end: close };
  }
  return null;
}

for (const file of files) {
  const src = fs.readFileSync(file, "utf8");
  // Argument ranges of the calls inspected below, so the object pass after
  // the loop does not count the same object twice.
  const inspected = [];
  const rx = new RegExp(`\\b(${TARGET_FUNCTIONS.join("|")})\\s*\\(`, "g");
  let m;
  while ((m = rx.exec(src))) {
    const fnName = m[1];
    const lineStart = src.lastIndexOf("\n", m.index) + 1;
    const lineEnd = src.indexOf("\n", m.index);
    const line = src.slice(lineStart, lineEnd < 0 ? src.length : lineEnd);
    if (isDeclarationLine(line, fnName)) continue;

    const openParenIndex = m.index + m[0].length - 1;
    const args = extractCallArgs(src, openParenIndex);
    inspected.push([openParenIndex, openParenIndex + args.length + 1]);
    // Only a literal object argument authors content directly. A pass-through
    // call (`enqueueEmail(enqueueParams)`) forwards someone else's already-
    // built params and is not something this script can verify — skipped
    // rather than guessed at, in either direction.
    if (!/^\s*\{/.test(args)) continue;

    // Only a call whose templateKey resolves to a GENERIC key can ever
    // honour bodyKey (dedicated templates never read it) — see the file
    // header. Indeterminate (no literal templateKey) and not-generic calls
    // are skipped rather than counted as either migrated or unmigrated.
    if (classifyTemplateKey(args) !== "generic") continue;

    candidateCount++;
    if (!/\bbodyKey\b/.test(args)) {
      const lineNumber = src.slice(0, m.index).split("\n").length;
      missing.push({
        file: path.relative(repoRoot, file),
        line: lineNumber,
        fn: fnName,
      });
    }
  }

  // [OP-450] Objects that author a notification without passing through one
  // of TARGET_FUNCTIONS as a literal argument: a builder returning the object
  // from an arrow function (`notifyEach(job, rows, (r) => ({ … }))`, how the
  // OP-444 crons stayed invisible here) or a direct
  // `tx.insert(notification).values({ … })` (the OP-448 routes). Found from
  // their `templateKey`, judged by the same rules as the calls above.
  // Arguments of helpers that set `bodyKey` themselves are not content this
  // file authors; skip them like the calls inspected above.
  const helperRx = new RegExp(`\\b(${BODY_KEY_HELPERS.join("|")})\\s*\\(`, "g");
  let h;
  while ((h = helperRx.exec(src))) {
    const open = h.index + h[0].length - 1;
    const close = matchClose(src, open);
    if (close > 0) inspected.push([open, close]);
  }
  const keyRx = /\btemplateKey\s*:/g;
  let k;
  while ((k = keyRx.exec(src))) {
    const obj = enclosingObject(src, k.index);
    if (!obj) continue;
    if (inspected.some(([a, b]) => obj.start >= a && obj.start <= b)) continue;
    const text = src.slice(obj.start + 1, obj.end);
    if (classifyTemplateKey(text) !== "generic") continue;
    inspected.push([obj.start, obj.end]);
    candidateCount++;
    if (!/\bbodyKey\b/.test(text)) {
      missing.push({
        file: path.relative(repoRoot, file),
        line: src.slice(0, k.index).split("\n").length,
        fn: "object literal",
      });
    }
  }
}

const count = missing.length;
const fatal = count > max;

if (asJson) {
  console.log(JSON.stringify({ candidateCount, count, max, missing }, null, 2));
} else {
  console.log("── mail body-key migration ratchet (OP-224) ────────────────");
  console.log(
    `Notification objects inspected                 : ${candidateCount}`,
  );
  console.log(
    `Call sites still on the stored-string fallback : ${count}` +
      (Number.isFinite(max)
        ? ` (budget ${max})`
        : " (advisory — no --max given)"),
  );
  if (count > 0) {
    console.log("");
    for (const item of missing.slice(0, 60)) {
      console.log(`  ${item.file}:${item.line}  (${item.fn})`);
    }
    if (missing.length > 60) console.log(`  … ${missing.length - 60} more`);
  }
  console.log("");
  console.log(fatal ? "RESULT: FAIL" : "RESULT: OK");
}

process.exit(fatal ? 1 : 0);
