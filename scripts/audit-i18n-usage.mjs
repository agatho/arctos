#!/usr/bin/env node
/**
 * [ARCTOS-FULL-2026-08-31 / WP12 · S14-05, S14-07, S14-08, S14-21]
 *
 * Checks the translation CATALOGUE against the CODE. The existing
 * `scripts/audit-i18n-coverage.mjs` compares `messages/de` with `messages/en`
 * and nothing else — it never opens `src/`, which is why 21 keys used in the
 * code but absent from the catalogue went unnoticed, two of them on the main
 * dashboard and one inside an `aria-label` (S14-05, S14-08 point 1).
 *
 * What this adds, one check per gap the audit named:
 *
 *   missing-keys      every `t("…")` literal resolves to a message (S14-05)
 *   namespace-drift   `src/i18n/request.ts` registers every namespace file
 *                     that exists on disk (S14-07 / C6). The list has to stay
 *                     explicit — the bundler needs static `import()`
 *                     specifiers — so the check is what stops it drifting.
 *   bundle-drift      the runtime bundles `messages/{de,en}.json` agree with
 *                     the namespace directories (S14-08 point 3)
 *   unused-keys       reported, never fatal: 399 call sites build keys from
 *                     template literals, so the number is an upper bound
 *                     (S14-21). `--max-unused` turns it into a ratchet.
 *
 * Exit code 1 on any fatal finding. Advisory findings are printed and do not
 * fail the run.
 *
 * Usage:
 *   node scripts/audit-i18n-usage.mjs [--json] [--max-unused N]
 */
import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { readLocaleSet, readLocaleDirs } from "./lib/locale-set.mjs";
import { scanSource } from "./lib/hardcoded-ui-text.mjs";

const repoRoot = path.resolve(
  path.dirname(url.fileURLToPath(import.meta.url)),
  "..",
);
const webRoot = path.join(repoRoot, "apps/web");
const srcRoot = path.join(webRoot, "src");
const messagesRoot = path.join(webRoot, "messages");
const requestTs = path.join(srcRoot, "i18n/request.ts");

const argv = process.argv.slice(2);
const asJson = argv.includes("--json");
const maxUnusedIdx = argv.indexOf("--max-unused");
const maxUnused =
  maxUnusedIdx >= 0 ? Number(argv[maxUnusedIdx + 1]) : Number.POSITIVE_INFINITY;

// ── helpers ────────────────────────────────────────────────────────────────

function walk(dir, filter, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".next") continue;
      walk(p, filter, out);
    } else if (filter(p)) out.push(p);
  }
  return out;
}

/** Flattens `{a:{b:"x"}}` to `["a.b"]`, and records intermediate object nodes. */
function flatten(obj, prefix, leaves, nodes) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      nodes.add(key);
      flatten(v, key, leaves, nodes);
    } else {
      leaves.add(key);
    }
  }
}

// ── 1. catalogue ───────────────────────────────────────────────────────────

/** file stem -> namespace alias, as registered in request.ts */
function readRegisteredNamespaces() {
  const src = fs.readFileSync(requestTs, "utf8");
  // Scope the scan to the namespaceMap literal — `SUPPORTED_LOCALES` is also
  // an array of two string literals and would otherwise be picked up.
  const start = src.indexOf("const namespaceMap");
  const end = src.indexOf("];", start);
  if (start < 0 || end < 0)
    throw new Error("namespaceMap not found in src/i18n/request.ts");
  const block = src.slice(start, end);
  const map = new Map();
  const rx = /\[\s*"([a-z0-9-]+)"\s*,\s*"([A-Za-z0-9]+)"\s*\]/g;
  let m;
  while ((m = rx.exec(block))) map.set(m[1], m[2]);
  return map;
}

const { locales: declaredLocales, defaultLocale } = readLocaleSet(repoRoot);
const localeDirs = readLocaleDirs(repoRoot);

// [OP-341] A directory with no entry in SUPPORTED_LOCALES is bundled by
// `prebuild` and then never served -- work done and thrown away. An entry
// with no directory is the opposite failure: the switcher offers a language
// whose catalogue is entirely absent, so every string on the page comes from
// the fallback. Both are fatal, and both are invisible without this check.
const localesWithoutDir = declaredLocales.filter(
  (locale) => !localeDirs.includes(locale),
);
const dirsWithoutLocale = localeDirs.filter(
  (locale) => !declaredLocales.includes(locale),
);

const registered = readRegisteredNamespaces();
const onDisk = fs
  .readdirSync(path.join(messagesRoot, defaultLocale))
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.replace(/\.json$/, ""));

const unregistered = onDisk.filter((f) => !registered.has(f));
const registeredButMissing = [...registered.keys()].filter(
  (f) => !onDisk.includes(f),
);

/** Build the message tree exactly as `loadIndividualFiles` does. */
function buildCatalogue(locale) {
  const merged = {};
  for (const [file, alias] of registered) {
    const p = path.join(messagesRoot, locale, `${file}.json`);
    if (!fs.existsSync(p)) continue;
    merged[alias] = JSON.parse(fs.readFileSync(p, "utf8"));
  }
  // Mirrors `mergeCommonNamespace` in apps/web/src/i18n/request.ts and the
  // identical merge in apps/web/scripts/build-messages.ts (S14-05): common.json
  // is spread into the root AND exposed as the `common` namespace, with its
  // own nested `common` node merged in so both spellings resolve.
  const commonFile = merged.common ?? {};
  const nested = commonFile.common ?? {};
  return { ...commonFile, ...merged, common: { ...commonFile, ...nested } };
}

// [OP-341] The reference catalogue is the DEFAULT locale, not German.
// `src/i18n/request.ts` merges the default UNDER the requested locale, so the
// default is the only catalogue every visitor is guaranteed to resolve
// against: a key that exists only in some other language renders its own path
// for everybody else. Parity between the two shipped catalogues is clean in
// both directions, so this changes no number today -- it changes which number
// stays right once a third, partial catalogue exists.
const catalogue = buildCatalogue(defaultLocale);
const leaves = new Set();
const nodes = new Set();
flatten(catalogue, "", leaves, nodes);

// ── 2. usage in code ───────────────────────────────────────────────────────

const tsxFiles = walk(
  srcRoot,
  (p) =>
    (p.endsWith(".tsx") || p.endsWith(".ts")) &&
    !p.includes("__tests__") &&
    !p.endsWith(".test.ts") &&
    !p.endsWith(".test.tsx"),
);

/**
 * Resolves `const t = useTranslations("ns")` / `getTranslations("ns")` and the
 * literal keys called on the resulting binding. Template-literal keys are
 * collected separately: they cannot be resolved statically and must not be
 * reported as missing (that would make the gate cry wolf and get switched off,
 * which is how S14-08 happened in the first place).
 */
const used = new Map(); // fullKey -> [file:line]
const dynamic = [];

for (const file of tsxFiles) {
  const text = fs.readFileSync(file, "utf8");
  if (!text.includes("seTranslations") && !text.includes("etTranslations"))
    continue;
  const lines = text.split("\n");

  // binding name -> namespace ("" = root)
  const bindings = new Map();
  const bindRx =
    /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\s*\(\s*(?:"([^"]*)"|'([^']*)')?\s*\)/g;
  let bm;
  while ((bm = bindRx.exec(text))) bindings.set(bm[1], bm[2] ?? bm[3] ?? "");

  for (const [bind, ns] of bindings) {
    // [OP-496] `enumLabel(t, "ropa.status", item.status)` looks up
    // `<ns>.ropa.status.<value>`: a computed key under a literal prefix. A
    // computed prefix makes the whole namespace reachable.
    const enumRx = new RegExp(
      `\\benumLabel\\(\\s*${escapeRegex(bind)}\\s*,\\s*(?:"([^"]*)"|'([^']*)'|\`([^\`$]*)[^\`]*\`)?`,
      "g",
    );
    for (const em of text.matchAll(enumRx)) {
      const prefix = em[1] ?? em[2] ?? em[3];
      const line = text.slice(0, em.index).split("\n").length;
      const base = [ns, prefix].filter(Boolean).join(".");
      dynamic.push(
        `${path.relative(repoRoot, file)}:${line}\t${base}.\${value}`,
      );
    }
    const callRx = new RegExp(
      `\\b${bind}(?:\\.rich|\\.raw|\\.markup)?\\s*\\(\\s*(?:\`([^\`]*)\`|"([^"]*)"|'([^']*)')`,
      "g",
    );
    let cm;
    while ((cm = callRx.exec(text))) {
      const raw = cm[1] ?? cm[2] ?? cm[3];
      const line = text.slice(0, cm.index).split("\n").length;
      const full = ns ? `${ns}.${raw}` : raw;
      // Template literal with an interpolation, or a string concatenated with
      // an expression (`t("dsr.requestType." + data.requestType)`): the key is
      // computed and cannot be resolved statically.
      const after = text.slice(
        cm.index + cm[0].length,
        cm.index + cm[0].length + 8,
      );
      const isComputed =
        (cm[1] !== undefined && cm[1].includes("${")) || /^\s*\+/.test(after);
      if (isComputed) {
        dynamic.push(`${path.relative(repoRoot, file)}:${line}\t${full}`);
        continue;
      }
      if (!used.has(full)) used.set(full, []);
      used.get(full).push(`${path.relative(repoRoot, file)}:${line}`);
      void lines;
    }
  }
}

// [OP-497] Server-side output reads the same catalogues without next-intl
// (src/lib/output-i18n.ts and the builders on top of it):
//   const t = outputTranslator(locale, "serverOutput.exports.risks");  t("colTitle")
//   const t = documentText(locale, "dpia");    -> serverOutput.documents.dpia
//   const t = commonDocumentText(locale);      -> serverOutput.documents.common
//   outputLabel(locale, "risk.status", value)  -> computed key under a prefix
//   vocabularyLabel(locale, ["a.b", "c.d"], v) -> each prefix
//   programmeLabel(locale, "journey.status", v) -> programme.<prefix>
// Without this pass every server label would count as never reached.
{
  const str = String.raw`(?:"([^"]*)"|'([^']*)'|\x60([^\x60$]*)\x60)`;
  // A first argument such as `await organisationLocale(ctx.orgId)`.
  const arg = String.raw`(?:[^,()]|\([^()]*\))+`;
  const bindForms = [
    {
      rx: new RegExp(
        String.raw`(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*outputTranslator\(\s*${arg},\s*${str}`,
        "g",
      ),
      ns: (m) => m[2] ?? m[3] ?? m[4] ?? "",
    },
    {
      rx: new RegExp(
        String.raw`(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*documentText\(\s*${arg},\s*${str}`,
        "g",
      ),
      ns: (m) => `serverOutput.documents.${m[2] ?? m[3] ?? m[4] ?? ""}`,
    },
    {
      rx: /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*commonDocumentText\(/g,
      ns: () => "serverOutput.documents.common",
    },
    // [OP-506] `const t = importCatalogue(locale)` reads the `import`
    // namespace (src/lib/import-export/import-labels.ts): import log and the
    // example rows of the import templates.
    {
      rx: /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*importCatalogue\(/g,
      ns: () => "import",
    },
  ];
  const prefixForms = [
    {
      rx: new RegExp(String.raw`\boutputLabel\(\s*${arg},\s*${str}`, "g"),
      base: "",
    },
    {
      rx: new RegExp(String.raw`\bprogrammeLabel\(\s*${arg},\s*${str}`, "g"),
      base: "programme",
    },
    // A namespace computed per entity: `outputTranslator(l, `a.b.${key}`)`.
    {
      rx: new RegExp(
        String.raw`\b(?:outputTranslator|documentText)\(\s*${arg},\s*\x60([^\x60$]*)\$\{`,
        "g",
      ),
      base: "",
    },
    // Curried: `commonDocumentText(locale)(`escalation.${level}`)`.
    {
      rx: new RegExp(
        String.raw`\bcommonDocumentText\(${arg}\)\(\s*\x60([^\x60$]*)\$\{`,
        "g",
      ),
      base: "serverOutput.documents.common",
    },
  ];
  // Comments blanked to spaces (offsets and line numbers kept): a usage
  // example in a doc comment is not a call.
  const blankComments = (src) =>
    src
      .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
      .replace(
        /(^|[^:"'`\\])\/\/[^\n]*/gm,
        (m, pre) => pre + " ".repeat(m.length - pre.length),
      );
  for (const file of tsxFiles) {
    const text = blankComments(fs.readFileSync(file, "utf8"));
    if (
      !/outputTranslator|documentText|outputLabel|vocabularyLabel|programmeLabel|importCatalogue/.test(
        text,
      )
    )
      continue;
    const rel = path.relative(repoRoot, file);
    // A binding reaches the calls up to the next binding of the same name:
    // several functions in one file each bind their own `t`.
    const allBindings = bindForms
      .flatMap((f) => [...text.matchAll(f.rx)])
      .map((m) => ({ index: m.index, bind: m[1] }));
    for (const form of bindForms) {
      for (const bm of text.matchAll(form.rx)) {
        const bind = bm[1];
        const ns = form.ns(bm);
        const next = allBindings
          .filter((b) => b.bind === bind && b.index > bm.index)
          .reduce((min, b) => Math.min(min, b.index), text.length);
        const lineOffset = text.slice(0, bm.index).split("\n").length - 1;
        const scope = text.slice(bm.index, next);
        const callRx = new RegExp(
          String.raw`\b${escapeRegex(bind)}\s*\(\s*(?:\x60([^\x60]*)\x60|"([^"]*)"|'([^']*)')`,
          "g",
        );
        for (const cm of scope.matchAll(callRx)) {
          const raw = cm[1] ?? cm[2] ?? cm[3];
          const line = lineOffset + scope.slice(0, cm.index).split("\n").length;
          const full = ns ? `${ns}.${raw}` : raw;
          if (cm[1] !== undefined && cm[1].includes("${")) {
            dynamic.push(`${rel}:${line}\t${full}`);
            continue;
          }
          if (!used.has(full)) used.set(full, []);
          used.get(full).push(`${rel}:${line}`);
        }
        // A key held in a variable (`CSV_COLUMNS.map((key) => t(key))`):
        // the whole namespace is reachable, as with a computed prefix.
        if (
          ns &&
          new RegExp(String.raw`\b${escapeRegex(bind)}\s*\(\s*[A-Za-z_$]`).test(
            scope,
          )
        ) {
          dynamic.push(`${rel}:0\t${ns}.\${value}`);
        }
        // A translator handed on to a helper (`t.has`, `enumLabel(t, …)`)
        // is covered by the enumLabel pass above only for next-intl
        // bindings; treat `enumLabel(<bind>, "p", v)` here as well.
        const enumRx = new RegExp(
          String.raw`\benumLabel\(\s*${escapeRegex(bind)}\s*,\s*${str}`,
          "g",
        );
        for (const em of scope.matchAll(enumRx)) {
          const prefix = em[1] ?? em[2] ?? em[3];
          dynamic.push(
            `${rel}:0\t${[ns, prefix].filter(Boolean).join(".")}.\${value}`,
          );
        }
      }
    }
    for (const form of prefixForms) {
      for (const pm of text.matchAll(form.rx)) {
        const prefix = pm[1] ?? pm[2] ?? pm[3];
        dynamic.push(
          `${rel}:0\t${[form.base, prefix].filter(Boolean).join(".")}.\${value}`,
        );
      }
    }
    // Curried with literals: `outputTranslator(locale, "ns")("key", …)`.
    for (const cm of text.matchAll(
      new RegExp(
        String.raw`\boutputTranslator\(\s*${arg},\s*${str}\s*,?\s*\)\(\s*(?:"([^"]*)"|'([^']*)')`,
        "g",
      ),
    )) {
      const ns = cm[1] ?? cm[2] ?? cm[3];
      const key = cm[4] ?? cm[5];
      const full = `${ns}.${key}`;
      if (!used.has(full)) used.set(full, []);
      used
        .get(full)
        .push(`${rel}:${text.slice(0, cm.index).split("\n").length}`);
    }
    for (const vm of text.matchAll(
      /\bvocabularyLabel\(\s*[^,()]+,\s*\[([^\]]*)\]/g,
    )) {
      for (const pm of vm[1].matchAll(/["'`]([\w.]+)["'`]/g)) {
        dynamic.push(`${rel}:0\t${pm[1]}.\${value}`);
      }
    }
  }
  // Helpers that receive their translator as a parameter and build the key
  // from data; the namespace is fixed by the helper, not by a binding the
  // passes above can see. Each entry is honoured only while its file exists.
  const helperPrefixes = [
    // Field, lookup-table and error labels of the import wizard, read by
    // page and server alike through `t(\`fields.${entity}.${field}\`)`.
    [
      "apps/web/src/lib/import-export/import-error-text.ts",
      ["import.fields", "import.lookupTables", "import.errors"],
    ],
    [
      "apps/web/src/lib/import-export/import-labels.ts",
      ["import.fields", "import.errorReport"],
    ],
    // Problem codes: `apiErrors.titles.<code>`, `apiErrors.details.<detailCode>`.
    [
      "apps/web/src/lib/api-error-message.ts",
      ["apiErrors.titles", "apiErrors.details"],
    ],
    // [OP-509] Programme status reason by health signal code.
    [
      "apps/web/src/lib/programme/health-reason.ts",
      ["programme.dashboard.healthReason"],
    ],
    // [OP-508] Calendar prefixes by event type and variant
    // (`sourceTitle.<eventType>`), for the page and the iCal feed alike.
    ["apps/web/src/lib/calendar-event-title.ts", ["calendar.sourceTitle"]],
  ];
  for (const [file, prefixes] of helperPrefixes) {
    if (!fs.existsSync(path.join(repoRoot, file))) continue;
    for (const p of prefixes) dynamic.push(`${file}:0\t${p}.\${value}`);
  }
}

// [OP-496] `useEnumLabel()` (src/lib/enum-label.ts) reads the shared
// vocabularies by group and value, both computed: `enums.*`, entity types in
// `auditLabels.entities.*` and `roles.*`.
for (const file of tsxFiles) {
  if (!fs.readFileSync(file, "utf8").includes("useEnumLabel(")) continue;
  for (const ns of ["enums", "auditLabels.entities", "roles"]) {
    dynamic.push(`${path.relative(repoRoot, file)}:0\t${ns}.\${value}`);
  }
  break;
}

// ── 3. findings ────────────────────────────────────────────────────────────

const missing = [];
const objectNode = [];
for (const [key, sites] of used) {
  if (leaves.has(key)) continue;
  if (nodes.has(key)) {
    // next-intl throws INSUFFICIENT_PATH when a message path resolves to an
    // object rather than a string — a hard runtime error, not a fallback.
    objectNode.push({ key, sites });
  } else {
    missing.push({ key, sites });
  }
}

// Unused: a catalogue leaf no static call site reaches. Prefix-matched against
// dynamic call sites so `t(`status.${s}`)` does not mark the whole subtree dead.
const dynamicPrefixes = dynamic
  .map((d) => d.split("\t")[1].split("${")[0].replace(/\.$/, ""))
  .filter(Boolean);

// ---------------------------------------------------------------------------
// [ARCTOS-FULL-2026-08-31 · OP-073] Two corrections to THIS number.
//
// The question of OP-073 was not "6,796 — is that a lot?", but "are these
// dead keys or does the detector just not see them?". Both were measured,
// and both were a defect OF THE DETECTOR, not of the catalogue:
//
// (1) DOUBLE COUNTING. `buildCatalogue` reproduces the merge rule from
//     `src/i18n/request.ts`, and that stores `common.json` TWICE: once in the
//     root (`{...commonFile}`) and once under `common`. Each of the 4,340
//     messages from `common.json` therefore appears under TWO paths in the
//     leaf index — of 12,956 counted "messages", 4,340 are phantoms. Per
//     message the code only ever reaches ONE of the two spellings (whoever
//     binds `useTranslations("common")` hits `common.x`; whoever binds the
//     root hits `x`), so the counter reported the other one as "never
//     reached". Measured: 4,331 of the 6,805 entries were nothing but this
//     duplication.
//
// (2) INDIRECT KEYS. The detector knew only two forms: the literal in
//     `t("…")` and the template in `t(`…${x}`)`. The third form — keys as
//     data, carried by a configuration table and passed through by the call
//     site as a variable (`t(item.labelKey)`) — it did not see at all: `t(`
//     without a following quote matches neither of the two regexes.
//     Measured: 35 such call sites, and the most important of them is the
//     sidebar. `nav-config.ts` lists 205 keys, 204 of which were on the list
//     of the "never reached"; `module-tab-config.ts` 113 of 113. These are
//     the labels of the navigation and the module tabs — visible on EVERY
//     page view. Anyone who had read the list as a deletion list would have
//     stripped the navigation of its labels.
//
// Both corrections make the number smaller. That is not cosmetics but the
// precondition for it to mean anything at all: a list that contains the main
// navigation is useless as a deletion list, and a budget over a number that
// is 64 % phantoms protects nothing.
//
// The direction of the remaining measurement error is chosen deliberately: a
// dotted literal counts as a reference as soon as it exactly matches a
// catalogue path. In an individual case that can keep a genuinely dead key
// alive; the opposite direction — a live key on the deletion list — has the
// more expensive consequence.
// ---------------------------------------------------------------------------

/** Leaves of `common.json` — the messages that appear twice in the tree. */
const commonLeaves = new Set();
{
  const p = path.join(messagesRoot, defaultLocale, "common.json");
  if (fs.existsSync(p)) {
    flatten(
      JSON.parse(fs.readFileSync(p, "utf8")),
      "",
      commonLeaves,
      new Set(),
    );
  }
}

/** Bring both spellings of the same message to one name. */
function canonicalKey(key) {
  if (
    key.startsWith("common.") &&
    commonLeaves.has(key.slice("common.".length))
  )
    return key.slice("common.".length);
  return key;
}

/**
 * Keys that appear as a string anywhere in `src/` and exactly match a
 * catalogue path — the data form from (2). Collected across ALL files, not
 * only those with `useTranslations`: `nav-config.ts` does not import
 * next-intl at all, it only supplies the keys.
 */
const literalKeys = new Set();
for (const file of tsxFiles) {
  const text = fs.readFileSync(file, "utf8");
  for (const m of text.matchAll(
    /["'`]([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+)["'`]/g,
  )) {
    if (leaves.has(m[1])) literalKeys.add(m[1]);
  }
}

/** Is this spelling reached by any form of call? */
function isReached(key) {
  if (used.has(key)) return true;
  if (literalKeys.has(key)) return true;
  return dynamicPrefixes.some((p) => key.startsWith(p));
}

// Canonical message set: every message once, reached as soon as ONE of its
// spellings is reached.
const canonicalReached = new Set();
for (const k of leaves) if (isReached(k)) canonicalReached.add(canonicalKey(k));
const canonicalLeaves = new Set([...leaves].map(canonicalKey));
const unused = [...canonicalLeaves].filter((k) => !canonicalReached.has(k));

// ── 3b. i18n COVERAGE of pages and components (S14-14) ────────────────────
//
// `AGENTS.md:415`, Critical Implementation Rule 7: "All UI text through i18n —
// use useTranslations('namespace'), never hardcode strings". The audit counted
// 95 of 482 pages and 74 of 125 components with no i18n import at all, and 10
// of the 14 EU-AI-Act pages hard-coded in German although an `ai-act`
// namespace exists.
//
// Translating them is product-content work, not remediation work — but the
// number must not GROW while that is pending, and nothing was measuring it.
// `--max-untranslated` turns this into a ratchet.
//
// [ARCTOS-FULL-2026-08-31 · OP-071] An addendum, because otherwise the
// ratchet measures the wrong thing. "No i18n import" is a proxy for "shows
// hard-wired text". For a file that shows no text at all, the proxy misses:
// `bpmn-editor.tsx` and `bpmn-viewer.tsx` became pure switches (the labels
// moved into the `-legacy` files, which kept the import) — and thereby rose
// in a ratchet that is supposed to count translation debt. Raising the
// ratchet would have been the wrong answer; making it more precise is the
// right one.
//
// `showsLiteralText` is deliberately **conservative towards counting**: as
// soon as a file contains a JSX text node with a letter or a sentence-like
// string literal (at least two words separated by a space), it counts as
// showing text and is counted. Only a file that has neither cannot have
// hard-wired text. False-negative exceptions are therefore limited to files
// that only carry one-word literals — and a single word as a label would in
// doubt be an identifier anyway, not a sentence.
// [OP-502] The regex above counted Tailwind class strings as sentences
// ("flex items-center" has two words), so shadcn primitives with no text at
// all stood in the ratchet. A file now counts as showing text when the
// TypeScript-based scanner behind the no-hardcoded-ui-text gate reports at
// least one literal in it — the same definition of "user-visible text" in
// both places.
/** Does the file show text that would have to be translated? */
function showsLiteralText(file, source) {
  return scanSource(file, source).length > 0;
}

// [Wave 6b · OP-070] The mere PRESENCE of `useTranslations` is no longer
// enough. Measured on 2026-09-07: 19 files wrote
// `const _t = useTranslations("aiAct");` and never used the binding. For
// this counter they counted as translated, while the screen showed
// hard-wired German — and the leading underscore at the same time made
// `no-unused-vars` stay silent. Two gates defeated with ONE character; the
// twelfth gate of this audit that could not fire.
//
// A file now only counts as wired up when at least one binding is also
// CALLED. What is checked is the identifier, not the underscore: `_t` is not
// the problem, the unused call is.
// [ARCTOS-FULL-2026-08-31 · OP-257] The same form as
// `apps/web/src/components/bpmn/arctos-grc-extractor.ts:334`.
//
// This used to read `name.replace(/\$/g, "\\$")`. That was NOT a defect:
// `name` comes from `([A-Za-z_$][\w$]*)`, so `$` is the only metacharacter
// that can occur at all — exactly that was escaped. CodeQL reported it as
// `js/incomplete-sanitization`, and the rule is right in so far as the line
// promises more than it delivers: whoever later widens the capture group
// silently gets a broken expression. The complete form costs nothing and
// does what it says.
function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function bindsButNeverCalls(source) {
  const bindings = [
    ...source.matchAll(
      /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\s*\(/g,
    ),
  ].map((m) => m[1]);
  if (bindings.length === 0) return false;
  return bindings.every((name) => {
    const calls = [
      ...source.matchAll(
        new RegExp(`(?<![\\w$.])${escapeRegex(name)}\\s*\\(`, "g"),
      ),
    ].length;
    // [OP-496] Handing the translator to a helper — `enumLabel(t, "status",
    // x)` — uses it as much as calling it does.
    const passed = [
      ...source.matchAll(
        new RegExp(`[(,]\\s*${escapeRegex(name)}\\s*[,)]`, "g"),
      ),
    ].length;
    return calls + passed === 0;
  });
}

function countWithoutI18n(dir, filter) {
  const files = walk(dir, filter);
  const without = files.filter((f) => {
    const source = fs.readFileSync(f, "utf8");
    if (/useTranslations|getTranslations/.test(source)) {
      // Sham binding: still counts as NOT translated.
      if (!bindsButNeverCalls(source)) return false;
    }
    return showsLiteralText(f, source);
  });
  return { total: files.length, without };
}

const pageCoverage = countWithoutI18n(path.join(srcRoot, "app"), (p) =>
  p.endsWith("page.tsx"),
);
const componentCoverage = countWithoutI18n(
  path.join(srcRoot, "components"),
  (p) => p.endsWith(".tsx") && !p.endsWith(".test.tsx"),
);
const untranslated =
  pageCoverage.without.length + componentCoverage.without.length;
const maxUntranslatedIdx = argv.indexOf("--max-untranslated");
const maxUntranslated =
  maxUntranslatedIdx >= 0
    ? Number(argv[maxUntranslatedIdx + 1])
    : Number.POSITIVE_INFINITY;

// Runtime bundle vs. namespace directories.
const bundleDrift = [];
for (const locale of localeDirs) {
  const bundlePath = path.join(messagesRoot, `${locale}.json`);
  if (!fs.existsSync(bundlePath)) {
    bundleDrift.push(
      `${locale}.json missing — run apps/web/scripts/build-messages.ts`,
    );
    continue;
  }
  const bundle = JSON.parse(fs.readFileSync(bundlePath, "utf8"));
  const bLeaves = new Set();
  flatten(bundle, "", bLeaves, new Set());
  const dirLeaves = new Set();
  flatten(buildCatalogue(locale), "", dirLeaves, new Set());
  for (const k of dirLeaves)
    if (!bLeaves.has(k)) bundleDrift.push(`${locale}: bundle missing ${k}`);
}

const fatal =
  missing.length > 0 ||
  objectNode.length > 0 ||
  unregistered.length > 0 ||
  registeredButMissing.length > 0 ||
  bundleDrift.length > 0 ||
  localesWithoutDir.length > 0 ||
  dirsWithoutLocale.length > 0 ||
  unused.length > maxUnused ||
  untranslated > maxUntranslated;

if (asJson) {
  console.log(
    JSON.stringify(
      {
        missing,
        objectNode,
        unregistered,
        registeredButMissing,
        bundleDrift,
        declaredLocales,
        localeDirs,
        localesWithoutDir,
        dirsWithoutLocale,
        pagesWithoutI18n: pageCoverage.without.length,
        pagesTotal: pageCoverage.total,
        componentsWithoutI18n: componentCoverage.without.length,
        componentsTotal: componentCoverage.total,
        untranslatedFiles: [
          ...pageCoverage.without,
          ...componentCoverage.without,
        ].map((f) => path.relative(repoRoot, f)),
        unusedCount: unused.length,
        unused,
        canonicalLeafCount: canonicalLeaves.size,
        commonDuplicateCount: commonLeaves.size,
        literalKeyCount: literalKeys.size,
        dynamicCount: dynamic.length,
        usedCount: used.size,
        leafCount: leaves.size,
      },
      null,
      2,
    ),
  );
} else {
  console.log("── i18n: code vs. catalogue ─────────────────────────────────");
  console.log(
    `Locales declared (SUPPORTED_LOCALES)         : ${declaredLocales.join(", ")} (default: ${defaultLocale})`,
  );
  console.log(
    `Namespaces registered in src/i18n/request.ts : ${registered.size}`,
  );
  console.log(
    `Namespace files on disk (messages/${defaultLocale})        : ${onDisk.length}`,
  );
  console.log(`Catalogue paths (leaves, both spellings)     : ${leaves.size}`);
  // [OP-073] The number that counts: `common.json` appears twice in the tree
  // (root + `common`), so `leaves.size - commonLeaves.size` are the actual
  // messages.
  console.log(
    `Catalogue messages (canonical)               : ${canonicalLeaves.size}` +
      ` (${commonLeaves.size} aus common.json doppelt gefuehrt)`,
  );
  console.log(`Distinct keys used in code (static)          : ${used.size}`);
  console.log(
    `Call sites with a computed key               : ${dynamic.length}`,
  );
  console.log(
    `Keys referenced as data (t(item.labelKey), …): ${literalKeys.size}`,
  );
  console.log("");

  const section = (title, items, render) => {
    console.log(
      `${items.length === 0 ? "OK  " : "FAIL"} ${title}: ${items.length}`,
    );
    for (const it of items.slice(0, 40)) console.log(`       ${render(it)}`);
    if (items.length > 40) console.log(`       … ${items.length - 40} more`);
  };

  section(
    "keys used in code but missing from the catalogue",
    missing,
    (m) => `${m.key}  (${m.sites.join(", ")})`,
  );
  section(
    "keys that resolve to an object node (next-intl INSUFFICIENT_PATH)",
    objectNode,
    (m) => `${m.key}  (${m.sites.join(", ")})`,
  );
  section(
    "namespace files not registered in src/i18n/request.ts",
    unregistered,
    (s) => s,
  );
  section(
    "namespaces registered in request.ts with no file on disk",
    registeredButMissing,
    (s) => s,
  );
  section(
    "runtime bundle out of sync with messages/<locale>/",
    bundleDrift,
    (s) => s,
  );
  section(
    "locales in SUPPORTED_LOCALES with no messages/<locale>/ directory",
    localesWithoutDir,
    (s) => s,
  );
  section(
    "messages/<locale>/ directories not in SUPPORTED_LOCALES",
    dirsWithoutLocale,
    (s) => s,
  );

  console.log(
    `${untranslated > maxUntranslated ? "FAIL" : "INFO"} files with no i18n at all (S14-14): ` +
      `${pageCoverage.without.length}/${pageCoverage.total} pages, ` +
      `${componentCoverage.without.length}/${componentCoverage.total} components` +
      (Number.isFinite(maxUntranslated) ? ` — budget ${maxUntranslated}` : ""),
  );
  console.log(
    `${unused.length > maxUnused ? "FAIL" : "INFO"} catalogue messages never reached by a static call: ${unused.length}` +
      (Number.isFinite(maxUnused)
        ? ` (budget ${maxUnused})`
        : " (advisory — upper bound, see S14-21)"),
  );
  console.log("");
  console.log(fatal ? "RESULT: FAIL" : "RESULT: OK");
}

process.exit(fatal ? 1 : 0);
