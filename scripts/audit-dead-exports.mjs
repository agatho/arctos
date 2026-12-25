#!/usr/bin/env node
// audit-dead-exports.mjs
//
// Finds `export` statements in apps/web/src and packages/*/src that are not
// imported anywhere. A heuristic, not perfect:
//   - Ignores default exports in route files (Next.js convention)
//   - Ignores API route HTTP handlers (GET/POST/PUT/PATCH/DELETE)
//   - Ignores page.tsx/layout.tsx/template.tsx exports
//   - Ignores _stubs and generated files
//   - False positives possible with barrel imports and dynamic imports
//
// Output: docs/perf/dead-exports-report.md
// Not auto-fixed -- only a list of suggestions for manual review.
//
// ============================================================================
// [ARCTOS-FULL-2026-08-31 · OP-074, OP-075] Ratchet and freshness check.
//
// Two findings on the same tool:
//
//   OP-074 — the checked-in report was stale. It named 1,991 dead exports in
//     322 files; 2,765 in 470 were measured. The difference is not the
//     point, the SILENCE is: nothing ever compared what the report claims
//     with what the tool measures.
//
//   OP-075 — there was no CI gate. The three other ratchets (lint,
//     coverage, i18n) have one; this number could grow at will.
//
// `--check` fixes both in one step, because both are the same question:
//
//   1. Ratchet — the total AND the number per file must not rise, and a file
//      that does not occur in the baseline must not newly appear with dead
//      exports. Without the "per file" part, a new module full of dead
//      exports could hide behind the clean-up of another one.
//   2. Freshness — the checked-in report must name the MEASURED number. A
//      report that nobody recalculates is OP-074 again.
//
// Fail-closed, explicitly (lesson from #S08-26): if the baseline is missing,
// the report is missing, or its key figure cannot be read, that is an
// ERROR — not a free pass. A gate that turns green on missing input is worse
// than none.
//
// The baseline lives as `.dead-exports-ratchet.json` in the ROOT, next to
// `.eslint-ratchet.json` and `.coverage-ratchet.json` — outside every
// artefact directory, so that it does not drop out of the repository through
// a .gitignore rule as in C-15/OP-066. `scripts/check-gate-inputs.mjs` lists
// it and checks exactly that.
//
// Usage:
//   node scripts/audit-dead-exports.mjs                    # measure + report
//   node scripts/audit-dead-exports.mjs --check            # gate (CI)
//   node scripts/audit-dead-exports.mjs --update-baseline  # lower the baseline
//   node scripts/audit-dead-exports.mjs --update-baseline --reason "…"
//
// A RAISE without `--reason` is refused and recorded with the deltas in
// `_history` — as with the lint and the coverage ratchet.
// ============================================================================

import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { format as prettierFormat, resolveConfig } from "prettier";

const ROOT = new URL("..", import.meta.url).pathname.replace(
  /^\/([A-Za-z]:)/,
  "$1",
);
const SRC_DIRS = [
  join(ROOT, "apps/web/src"),
  join(ROOT, "apps/worker/src"),
  join(ROOT, "packages/shared/src"),
  join(ROOT, "packages/db/src"),
  join(ROOT, "packages/auth/src"),
  join(ROOT, "packages/events/src"),
  join(ROOT, "packages/automation/src"),
];

// [Wave 5c] Directories that only feed the IMPORT index: their exports are
// not counted, but their imports count as usage.
//
// Why this is necessary: until now "dead" literally meant "no import
// statement in SRC_DIRS". A symbol that a test suite introduces in order to
// test a pure decision function without a database was therefore counted as
// a dead export — and the author had exactly two ways out: remove the test
// seam again or raise the ratchet. CONTRIBUTING names both as shortcuts to
// be rejected, and the header of this file already names "false positives
// possible" as a known weakness anyway. A symbol that a test imports IS
// imported.
//
// The exports of the test files themselves stay uncounted: `walk()` still
// runs over SRC_DIRS only for that.
const IMPORT_ONLY_DIRS = [
  join(ROOT, "apps/web/tests"),
  join(ROOT, "apps/worker/tests"),
  join(ROOT, "packages/shared/tests"),
  join(ROOT, "packages/db/tests"),
  join(ROOT, "packages/auth/tests"),
  join(ROOT, "packages/events/tests"),
  join(ROOT, "packages/automation/tests"),
];
const OUT_DIR = join(ROOT, "docs/perf");
const OUT_MD = join(OUT_DIR, "dead-exports-report.md");
const BASELINE = join(ROOT, ".dead-exports-ratchet.json");

const argv = process.argv.slice(2);
const CHECK = argv.includes("--check");
const UPDATE = argv.includes("--update-baseline");

const NEXT_ROUTE_EXPORTS = new Set([
  "default",
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
  "generateStaticParams",
  "generateMetadata",
  "metadata",
  "dynamic",
  "revalidate",
  "fetchCache",
  "runtime",
  "preferredRegion",
  "viewport",
  "generateViewport",
]);

async function walk(dir, out = []) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isDirectory()) {
      if (
        e.name === "node_modules" ||
        e.name === ".next" ||
        e.name === "__generated__"
      )
        continue;
      await walk(full, out);
    } else if (/\.(ts|tsx)$/.test(e.name) && !e.name.endsWith(".d.ts")) {
      out.push(full);
    }
  }
  return out;
}

function extractExports(content, file) {
  const exports = [];
  const isRouteOrPage =
    /\\(api|app)\\.*\\(route|page|layout|template|loading|not-found|error|default)\.tsx?$|route\.ts$|page\.tsx$|layout\.tsx$/.test(
      file,
    );
  const isStub = /_generated_stubs|_stubs|\\generated\\/i.test(file);
  if (isStub) return [];

  const re =
    /^export\s+(?:async\s+)?(?:function|const|let|var|class|interface|type|enum)\s+([A-Za-z_][A-Za-z0-9_]*)/gm;
  let m;
  while ((m = re.exec(content)) !== null) {
    const name = m[1];
    if (isRouteOrPage && NEXT_ROUTE_EXPORTS.has(name)) continue;
    exports.push({ name, file });
  }

  // export { a, b, c } from "..."
  const reBarrel = /^export\s*\{\s*([^}]+)\s*\}/gm;
  while ((m = reBarrel.exec(content)) !== null) {
    for (const name of m[1].split(",").map((s) =>
      s
        .trim()
        .replace(/\s+as\s+\w+/, "")
        .trim(),
    )) {
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
        exports.push({ name, file });
      }
    }
  }

  return exports;
}

async function buildImportIndex(files) {
  // Count imports of each symbol across all files
  const importCounts = new Map();
  for (const f of files) {
    const c = await readFile(f, "utf8");
    // import { a, b, c as x } from "..."
    const re = /import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+["']([^"']+)["']/g;
    let m;
    while ((m = re.exec(c)) !== null) {
      for (const part of m[1].split(",")) {
        const name = part
          .trim()
          .replace(/^type\s+/, "")
          .split(/\s+as\s+/)[0]
          .trim();
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
          importCounts.set(name, (importCounts.get(name) ?? 0) + 1);
        }
      }
    }
    // import X from "..." (default or namespace)
    const reDefault = /import\s+(?:type\s+)?(\w+)\s+from\s+["']/g;
    while ((m = reDefault.exec(c)) !== null) {
      importCounts.set(m[1], (importCounts.get(m[1]) ?? 0) + 1);
    }
    // import * as X from "..."
    const reStar = /import\s+\*\s+as\s+(\w+)\s+from\s+["']/g;
    while ((m = reStar.exec(c)) !== null) {
      // namespace import -- we can't statically know which symbols are used
      // mark as wildcard for the file/module, but we don't have module context here
      // fallback: simple count bump that reduces false-positives is unsafe, skip
    }
  }
  return importCounts;
}

/** One measurement: dead exports, grouped by file. Without side effects. */
async function measure() {
  const allFiles = [];
  for (const d of SRC_DIRS) {
    allFiles.push(...(await walk(d)));
  }

  const importOnlyFiles = [];
  for (const d of IMPORT_ONLY_DIRS) {
    importOnlyFiles.push(...(await walk(d)));
  }

  const importCounts = await buildImportIndex([
    ...allFiles,
    ...importOnlyFiles,
  ]);

  const dead = [];
  for (const f of allFiles) {
    const c = await readFile(f, "utf8");
    const exports = extractExports(c, f);
    for (const e of exports) {
      if (!importCounts.has(e.name)) {
        dead.push(e);
      }
    }
  }

  // Group by file
  const byFile = new Map();
  for (const d of dead) {
    const rel = relative(ROOT, d.file).replace(/\\/g, "/");
    if (!byFile.has(rel)) byFile.set(rel, []);
    byFile.get(rel).push(d.name);
  }

  return { allFiles, importCounts, dead, byFile };
}

/**
 * The report's key-figure line, as it is written and read back. Both
 * directions in ONE place, so that a rewording does not lead to the
 * freshness check silently finding nothing any more.
 */
const COUNT_LINE = (n, files) =>
  `**${n} potentially dead exports** in ${files} files.`;
const COUNT_RX = /\*\*(\d+) potentially dead exports\*\* in (\d+) files\./;

async function main() {
  const { allFiles, importCounts, dead, byFile } = await measure();
  console.log(`Files: ${allFiles.length}`);
  console.log(`Unique imported symbols: ${importCounts.size}`);

  await mkdir(OUT_DIR, { recursive: true });

  const md = [];
  md.push(`# Dead-Exports-Report`);
  md.push(``);
  md.push(`_Generated: ${new Date().toISOString()}_`);
  md.push(``);
  md.push(
    `Static analysis finds \`export\` statements without a matching \`import\` in the code. Heuristic, not complete:`,
  );
  md.push(``);
  md.push(`**Not detected**:`);
  md.push(`- \`import * as X\` namespace imports (the symbols behind them)`);
  md.push(`- Dynamic \`import()\` with a template string`);
  md.push(`- API use via fetch / HTTP (external consumers)`);
  md.push(`- \`export default\` in route/page files (ignored)`);
  md.push(`- Vitest tests in tests/ (not scanned)`);
  md.push(``);
  md.push(COUNT_LINE(dead.length, byFile.size));
  md.push(``);
  md.push(`## Top-20 Hot-Spots (>=3 dead exports)`);
  md.push(``);
  md.push(`| File | Count | Exports |`);
  md.push(`|---|---|---|`);
  for (const [f, names] of [...byFile.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 40)) {
    if (names.length < 3) break;
    md.push(
      `| \`${f}\` | ${names.length} | ${names
        .slice(0, 10)
        .map((n) => "`" + n + "`")
        .join(", ")}${names.length > 10 ? " ..." : ""} |`,
    );
  }
  md.push(``);

  md.push(`## All hits (alphabetical)`);
  md.push(``);
  for (const [f, names] of [...byFile.entries()].sort()) {
    md.push(`- \`${f}\` -- ${names.map((n) => "`" + n + "`").join(", ")}`);
  }
  md.push(``);

  // [OP-074] The report is checked in and therefore falls under
  // `prettier --check .`. Until now the generator wrote unformatted
  // Markdown: whoever ran it turned the format gate red and first had to
  // notice. It now formats itself, with the repository's configuration — so
  // the generator run is self-contained.
  const cfg = (await resolveConfig(OUT_MD)) ?? {};
  const text = await prettierFormat(md.join("\n"), {
    ...cfg,
    filepath: OUT_MD,
    parser: "markdown",
  });
  await writeFile(OUT_MD, text);
  console.log(`Dead exports: ${dead.length} in ${byFile.size} files`);
  console.log(`-> ${OUT_MD}`);
}

// ---------------------------------------------------------------------------
// Write the baseline (`--update-baseline`)
// ---------------------------------------------------------------------------
async function updateBaseline() {
  const { dead, byFile } = await measure();
  const counts = Object.fromEntries(
    [...byFile.entries()].sort().map(([f, names]) => [f, names.length]),
  );

  // Initial creation is not a raise: there is no earlier state against which
  // anything could rise. Without this distinction the ratchet would demand a
  // justification for its own creation — and the justification would be empty.
  const first = !existsSync(BASELINE);
  const previous = first
    ? { total: 0, files: 0, counts: {}, _history: [] }
    : JSON.parse(readFileSync(BASELINE, "utf8"));
  const prevCounts = previous.counts ?? {};

  // As with the lint ratchet: the benign direction (falling) passes without
  // comment, the other does not.
  const deltas = [];
  let raises = 0;
  for (const f of new Set([
    ...Object.keys(prevCounts),
    ...Object.keys(counts),
  ])) {
    const before = prevCounts[f] ?? 0;
    const after = counts[f] ?? 0;
    if (before === after) continue;
    if (after > before) raises += 1;
    deltas.push(`${f}: ${before} → ${after}`);
  }
  if ((previous.total ?? 0) < dead.length) raises += 1;

  const reasonIdx = argv.indexOf("--reason");
  const reason = reasonIdx !== -1 ? (argv[reasonIdx + 1] ?? "").trim() : "";
  if (!first && raises > 0 && !reason) {
    console.error(
      `✗ The count rises (${previous.total ?? 0} → ${dead.length}) or a file grows:`,
    );
    for (const d of deltas.sort().slice(0, 40)) console.error(`    ${d}`);
    if (deltas.length > 40) console.error(`    … ${deltas.length - 40} more`);
    console.error(
      "\n  A raise needs a justification in the file:\n" +
        '    node scripts/audit-dead-exports.mjs --update-baseline --reason "why"\n' +
        "  The usual way is not the raise but deleting the dead\n" +
        "  export.",
    );
    process.exit(1);
  }

  const history = Array.isArray(previous._history) ? previous._history : [];
  if (first) {
    history.push({
      date: new Date().toISOString().slice(0, 10),
      total: dead.length,
      files: byFile.size,
      changed: ["Initial creation of the ratchet (OP-075)"],
    });
  } else if (deltas.length > 0) {
    history.push({
      date: new Date().toISOString().slice(0, 10),
      total: dead.length,
      files: byFile.size,
      changed: deltas.sort().slice(0, 200),
      ...(deltas.length > 200 ? { truncated: deltas.length - 200 } : {}),
      ...(reason ? { reason } : {}),
    });
  }

  // Written Prettier-formatted, not raw. `JSON.stringify(_, null, 2)` wraps
  // short arrays differently from prettier; that is why `.eslint-ratchet.json`
  // is in `.prettierignore`. This ratchet does not need the exception — a
  // file that passes the format gate on its own cannot fail it because
  // someone invokes the ignore list differently (exactly what happened with
  // the CI step, see docs/UMSETZUNG-WELLE-4C.md §6).
  const baselineJson = JSON.stringify(
    {
      _comment:
        "[OP-075] Ratchet over scripts/audit-dead-exports.mjs. Counts may only " +
        "FALL. Checked with `node scripts/audit-dead-exports.mjs --check`; reset " +
        "with `--update-baseline`. A raise additionally requires --reason and " +
        "is recorded in _history. The file lives in the root, not under docs/, " +
        "so that it cannot drop out of the repository through a .gitignore " +
        "rule as in C-15/OP-066; scripts/check-gate-inputs.mjs checks that.",
      _updatedAt: new Date().toISOString().slice(0, 10),
      total: dead.length,
      files: byFile.size,
      counts,
      _history: history,
    },
    null,
    2,
  );
  const baselineCfg = (await resolveConfig(BASELINE)) ?? {};
  await writeFile(
    BASELINE,
    await prettierFormat(baselineJson, {
      ...baselineCfg,
      filepath: BASELINE,
      parser: "json",
    }),
  );
  console.log(
    `Baseline written: ${BASELINE} (${dead.length} in ${byFile.size} files)`,
  );
  if (deltas.length > 0) {
    console.log(`  ${deltas.length} change(s) against the previous baseline.`);
  }
}

// ---------------------------------------------------------------------------
// Gate (`--check`)
// ---------------------------------------------------------------------------
async function check() {
  const { dead, byFile } = await measure();
  const failures = [];
  const improvements = [];

  // (0) Fail-closed: without a baseline there is nothing to check.
  if (!existsSync(BASELINE)) {
    console.error(
      `✗ ${BASELINE} is missing — create it once with\n` +
        "    node scripts/audit-dead-exports.mjs --update-baseline\n" +
        "  and COMMIT it. A gate without input checks nothing.",
    );
    process.exit(1);
  }
  const baseline = JSON.parse(readFileSync(BASELINE, "utf8"));
  const base = baseline.counts ?? {};

  // (1) Ratchet: total.
  const baseTotal = baseline.total ?? 0;
  if (dead.length > baseTotal) {
    failures.push(
      `Total: ${dead.length} dead exports > baseline ${baseTotal} (+${dead.length - baseTotal}).`,
    );
  } else if (dead.length < baseTotal) {
    improvements.push(
      `Total: ${dead.length} < baseline ${baseTotal} (−${baseTotal - dead.length}).`,
    );
  }

  // (2) Ratchet per file — otherwise a new module full of dead exports hides
  //     behind the clean-up of another one.
  for (const [f, names] of [...byFile.entries()].sort()) {
    const b = base[f];
    if (b === undefined) {
      failures.push(
        `${f}: ${names.length} dead export(s), not in the baseline — ` +
          `${names.slice(0, 5).join(", ")}${names.length > 5 ? ", …" : ""}. ` +
          "Remove them, do not add them to the ratchet.",
      );
    } else if (names.length > b) {
      failures.push(
        `${f}: ${names.length} > baseline ${b} (+${names.length - b}).`,
      );
    } else if (names.length < b) {
      improvements.push(`${f}: ${names.length} < baseline ${b}.`);
    }
  }
  for (const [f, b] of Object.entries(base)) {
    if (!byFile.has(f) && b > 0)
      improvements.push(`${f}: 0 < baseline ${b} — fully cleaned.`);
  }

  // (3) [OP-074] Freshness: the checked-in report must name what was
  //     measured. Fail-closed — a missing report or an unreadable key figure
  //     is an error, not a free pass (#S08-26).
  if (!existsSync(OUT_MD)) {
    failures.push(
      `${relative(ROOT, OUT_MD)} is missing. Create it with ` +
        "`node scripts/audit-dead-exports.mjs`.",
    );
  } else {
    const m = COUNT_RX.exec(readFileSync(OUT_MD, "utf8"));
    if (!m) {
      failures.push(
        `${relative(ROOT, OUT_MD)} contains no readable key-figure line ` +
          `(expected: "${COUNT_LINE("N", "M")}"). The report layout has ` +
          "changed — otherwise this check would silently measure nothing any more.",
      );
    } else if (Number(m[1]) !== dead.length || Number(m[2]) !== byFile.size) {
      failures.push(
        `${relative(ROOT, OUT_MD)} names ${m[1]} dead exports in ${m[2]} files, ` +
          `measured are ${dead.length} in ${byFile.size}. That is exactly OP-074. ` +
          "Regenerate: `node scripts/audit-dead-exports.mjs`.",
      );
    }
  }

  console.log(
    `Dead-exports ratchet: ${dead.length} dead exports in ${byFile.size} files ` +
      `(baseline ${baseTotal} in ${baseline.files ?? 0}).`,
  );
  if (improvements.length) {
    console.log(
      `\n${improvements.length} improvement(s) — please update the baseline ` +
        "(`--update-baseline`):",
    );
    for (const i of improvements.slice(0, 20)) console.log(`  ↓ ${i}`);
    if (improvements.length > 20)
      console.log(`  … ${improvements.length - 20} more`);
  }
  if (failures.length) {
    console.error(`\n✗ Dead-exports gate violated (${failures.length}):`);
    for (const f of failures) console.error(`  ✗ ${f}`);
    process.exit(1);
  }
  console.log("\n✓ No regression in dead exports; report is up to date.");
}

const run = CHECK ? check : UPDATE ? updateBaseline : main;
run().catch((e) => {
  console.error(e);
  process.exit(1);
});
