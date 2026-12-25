#!/usr/bin/env node
// ============================================================================
// #S13-17 (WP10) — ESLint over ALL workspaces, with a ratchet.
//
// Before: `ci.yml:48-50` called `npx eslint .` in `apps/web`. Of twelve
// workspaces exactly one defined a `lint` script; `apps/worker` (132 files)
// and all ten packages were unlinted. `turbo lint` would not have changed
// that, because it silently skips workspaces without the task.
//
// This script lints ALL twelve workspaces and compares the result with
// `.eslint-ratchet.json`:
//
//   - If the number of violations of a rule rises → ERROR.
//   - If a rule appears that does not occur in the baseline → ERROR
//     (a new class of defect must not move in silently).
//   - If a number falls → note that the baseline should be updated
//     (`--update`), otherwise it does not protect the state reached.
//
// The existing backlog (as of 2026-09-01: 253 unused bindings, 121
// `console.*` bypassing the structured logger, 33 `any`) is thereby frozen
// instead of being made invisible via `off` — that was explicitly the
// criticism from S14-19 of the former `apps/web` configuration.
//
// ── [ARCTOS-FULL-2026-08-31 / Wave 4b-5 · OP-173] Two scopes ─────────────
//
// Until Wave 4b-5 this ratchet counted `apps/worker`, `packages` and
// `scripts` — not `apps/web`, the LARGEST workspace of the repository (2,277
// linted files against 1,048 in all the others together). Its backlog was
// therefore the only one not capped. What is not counted grows.
//
// The reason it was missing is mechanical and cannot be wished away: ESLint
// looks for its flat config from the WORKING DIRECTORY, not upwards from the
// linted file. An `npx eslint apps/web` from the root would therefore run
// against the root configuration — and that explicitly ignores `apps/web/**`,
// because the workspace has its own, stricter rule set
// (`apps/web/eslint.config.mjs`, WP12). The result would have been the number
// 0, and a wrong one at that.
//
// That is why this script now measures in TWO runs, each with its own working
// directory (`SCOPES`), and keeps the numbers SEPARATE. Adding them up would
// be the known error: a decrease in `apps/worker` could cover an increase in
// `apps/web`, and the ratchet would stay green while the backlog grows. A
// ratchet that offsets is no ratchet.
//
// A scope that disappears from `SCOPES` while it is in the baseline is
// itself a finding — exactly the situation OP-173 describes — and fails the
// check.
//
// Usage:
//   node scripts/lint-ratchet.mjs            # check (CI)
//   node scripts/lint-ratchet.mjs --update   # lower the baseline
//   node scripts/lint-ratchet.mjs --update --reason "…"   # raise the baseline
//
// A raise without `--reason` is refused; the justification is recorded with
// the deltas in `_history` (OP-064).
// ============================================================================
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

const ROOT = resolve(process.cwd());
const BASELINE = join(ROOT, ".eslint-ratchet.json");
const UPDATE = process.argv.includes("--update");

/**
 * The measured scopes. `cwd` is relative to the repository root and
 * determines WHICH flat config applies — hence one entry per configuration.
 */
const SCOPES = [
  {
    name: "root",
    cwd: ".",
    targets: ["apps/worker", "packages", "scripts"],
    config: "eslint.config.mjs",
  },
  {
    name: "apps/web",
    cwd: "apps/web",
    targets: ["."],
    config: "apps/web/eslint.config.mjs",
  },
];

// [OP-234] ESLint via the running Node process instead of via `npx`: without
// a shell `execFileSync("npx")` fails with ENOENT on Windows before a single
// file is linted — the ratchet then reported "could not be executed" instead
// of a number. The resolved binary path is the same on every platform.
const require = createRequire(import.meta.url);
const eslintPkgPath = require.resolve("eslint/package.json");
const eslintBin = join(
  dirname(eslintPkgPath),
  require(eslintPkgPath).bin.eslint,
);

/** One ESLint run in `scope.cwd`; returns counters per rule. */
function measure(scope) {
  let raw;
  try {
    raw = execFileSync(
      process.execPath,
      [
        eslintBin,
        ...scope.targets,
        "--no-error-on-unmatched-pattern",
        "-f",
        "json",
      ],
      {
        cwd: join(ROOT, scope.cwd),
        encoding: "utf8",
        maxBuffer: 256 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
  } catch (e) {
    // eslint exits 1 as soon as an error is reported — stdout is valid JSON.
    raw = e.stdout;
    if (!raw || !raw.trim().startsWith("[")) {
      console.error(`✗ ESLint could not be run in "${scope.cwd}":`);
      console.error(e.stderr || e.message);
      process.exit(2);
    }
  }

  const results = JSON.parse(raw);
  const counts = {};
  const fatals = [];
  for (const file of results) {
    for (const m of file.messages) {
      if (m.fatal) fatals.push(`${file.filePath}:${m.line} ${m.message}`);
      const rule = m.ruleId ?? "(fatal-or-directive)";
      counts[rule] = (counts[rule] ?? 0) + 1;
    }
  }
  return { counts, files: results.length, fatals };
}

const measured = {};
let fatalTotal = 0;
for (const scope of SCOPES) {
  const m = measure(scope);
  measured[scope.name] = m;
  if (m.fatals.length) {
    fatalTotal += m.fatals.length;
    console.error(
      `✗ ${m.fatals.length} fatal parse error(s) in "${scope.name}" — ESLint could not read files.`,
    );
    for (const f of m.fatals) console.error(`  ✗ ${f.replace(ROOT + "/", "")}`);
  }
}
if (fatalTotal) process.exit(1);

// ---------------------------------------------------------------------------
// Read the baseline. Two formats are understood:
//
//   old  (up to Wave 4b-4):  { "_targets": [...], "counts": { rule: n } }
//   new  (from  Wave 4b-5):  { "_scopes": {...},  "counts": { scope: { rule: n } } }
//
// The old format is read as scope "root", so that the check does not
// silently wave everything through on a state that has not been updated.
// ---------------------------------------------------------------------------
function readBaseline() {
  if (!existsSync(BASELINE)) return null;
  const parsed = JSON.parse(readFileSync(BASELINE, "utf8"));
  const counts = parsed.counts ?? {};
  const isLegacy = Object.values(counts).some((v) => typeof v === "number");
  if (isLegacy) {
    return {
      raw: parsed,
      legacy: true,
      byScope: { root: counts },
    };
  }
  return { raw: parsed, legacy: false, byScope: counts };
}

if (UPDATE) {
  // [ARCTOS-FULL-2026-08-31 · OP-064] A ratchet that is raised whenever it
  // is broken is no ratchet. Before this addendum `--update` could raise any
  // number without comment, and the only trace of it was a changed date. Now
  // the rule is:
  //
  //   - Any number may fall without justification.
  //   - If a number **rises**, a rule is newly added OR a measured scope
  //     disappears, `--update` requires a `--reason "..."`, and the
  //     justification lands together with the deltas in `_history` — in the
  //     file, in the diff, in the review.
  //
  // `_history` is carried over when writing, so that the chain holds.
  const previous = readBaseline() ?? { raw: { _history: [] }, byScope: {} };

  const deltas = [];
  let raises = 0;
  for (const scope of SCOPES) {
    const before = previous.byScope[scope.name] ?? {};
    const after = measured[scope.name].counts;
    for (const rule of new Set([
      ...Object.keys(before),
      ...Object.keys(after),
    ])) {
      const b = before[rule] ?? 0;
      const a = after[rule] ?? 0;
      if (b === a) continue;
      if (a > b) raises += 1;
      deltas.push(`${scope.name} · ${rule}: ${b} → ${a}`);
    }
  }
  // A scope that drops out of the measurement: the same effect as a raise to
  // infinity, therefore it requires a justification.
  for (const name of Object.keys(previous.byScope)) {
    if (!SCOPES.some((s) => s.name === name)) {
      raises += 1;
      deltas.push(`${name}: scope is no longer measured (REMOVED)`);
    }
  }
  // A NEWLY added scope is a tightening and needs no justification — but it
  // belongs in `_history`, otherwise the largest change to this file would be
  // the only one without a trace.
  for (const scope of SCOPES) {
    if (!(scope.name in previous.byScope)) {
      const sum = Object.values(measured[scope.name].counts).reduce(
        (a, b) => a + b,
        0,
      );
      deltas.push(
        `${scope.name}: scope NEWLY added (${sum} findings, ` +
          `${measured[scope.name].files} files)`,
      );
    }
  }

  const reasonIdx = process.argv.indexOf("--reason");
  const reason =
    reasonIdx !== -1 ? (process.argv[reasonIdx + 1] ?? "").trim() : "";

  if (raises > 0 && !reason) {
    console.error(`✗ ${raises} count(s) rise against the previous baseline:`);
    for (const d of deltas) console.error(`    ${d}`);
    console.error(
      "\n  A raise needs a justification in the file:\n" +
        '    node scripts/lint-ratchet.mjs --update --reason "why it is like this now"\n' +
        "  The usual way is not the raise but fixing the finding.",
    );
    process.exit(1);
  }

  const history = Array.isArray(previous.raw._history)
    ? previous.raw._history
    : [];
  const grandTotal = SCOPES.reduce(
    (a, s) =>
      a + Object.values(measured[s.name].counts).reduce((x, y) => x + y, 0),
    0,
  );
  if (deltas.length > 0) {
    history.push({
      date: new Date().toISOString().slice(0, 10),
      total: grandTotal,
      changed: deltas.sort(),
      ...(reason ? { reason } : {}),
    });
  }

  writeFileSync(
    BASELINE,
    JSON.stringify(
      {
        _comment:
          "#S13-17 ESLint ratchet over all twelve workspaces, separated by " +
          "scope (one flat config per scope, see _scopes). Counts may only " +
          "FALL, and they are NOT offset against each other across scopes. " +
          "Reset: node scripts/lint-ratchet.mjs --update. A raise — or the " +
          "removal of a scope — additionally requires --reason and is " +
          "recorded in _history.",
        _updatedAt: new Date().toISOString().slice(0, 10),
        _scopes: Object.fromEntries(
          SCOPES.map((s) => [
            s.name,
            { cwd: s.cwd, targets: s.targets, config: s.config },
          ]),
        ),
        counts: Object.fromEntries(
          SCOPES.map((s) => [
            s.name,
            Object.fromEntries(
              Object.entries(measured[s.name].counts).sort(([a], [b]) =>
                a.localeCompare(b),
              ),
            ),
          ]),
        ),
        _history: history,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`Baseline written: ${BASELINE}`);
  for (const s of SCOPES) {
    const c = measured[s.name].counts;
    const sum = Object.values(c).reduce((a, b) => a + b, 0);
    console.log(
      `  [${s.name}] ${sum} findings, ${measured[s.name].files} files`,
    );
    for (const [r, n] of Object.entries(c).sort((a, b) => b[1] - a[1])) {
      console.log(`    ${String(n).padStart(5)}  ${r}`);
    }
  }
  if (deltas.length > 0) {
    console.log("  Changes against the previous baseline:");
    for (const d of deltas.sort()) console.log(`    ${d}`);
  }
  process.exit(0);
}

const baselineDoc = readBaseline();
if (!baselineDoc) {
  console.error(
    `✗ ${BASELINE} is missing — create it once with \`node scripts/lint-ratchet.mjs --update\`.`,
  );
  process.exit(1);
}

const failures = [];
const improvements = [];

// A scope that is in the baseline but no longer measured is the finding
// itself (OP-173). It shows up here, not only at the next `--update`.
for (const name of Object.keys(baselineDoc.byScope)) {
  if (!SCOPES.some((s) => s.name === name)) {
    failures.push(
      `Scope "${name}" is in the baseline but is no longer measured. ` +
        `A removed scope is not a drop to 0 — it is a ` +
        `switched-off measurement (OP-173).`,
    );
  }
}
if (baselineDoc.legacy) {
  failures.push(
    `${BASELINE} is still in the old format without scopes. The count of ` +
      `${SCOPES.filter((s) => s.name !== "root")
        .map((s) => s.name)
        .join(", ")} would therefore be uncapped. Update it once with ` +
      `\`node scripts/lint-ratchet.mjs --update\`.`,
  );
}

console.log("Lint ratchet:");
for (const scope of SCOPES) {
  const counts = measured[scope.name].counts;
  const base = baselineDoc.byScope[scope.name] ?? {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const baseTotal = Object.values(base).reduce((a, b) => a + b, 0);
  console.log(
    `  [${scope.name}] ${scope.targets.join(", ")} (cwd ${scope.cwd}, ${scope.config}): ` +
      `${total} findings (baseline ${baseTotal}), ${measured[scope.name].files} files.`,
  );
  if (!(scope.name in baselineDoc.byScope)) {
    failures.push(
      `Scope "${scope.name}" is missing from the baseline — add it with \`--update\`, ` +
        `otherwise its count is not capped (OP-173).`,
    );
    continue;
  }
  for (const [rule, n] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
    console.log(
      `    ${String(n).padStart(5)}  ${rule}  (baseline ${base[rule] ?? 0})`,
    );
  }
  for (const [rule, n] of Object.entries(counts)) {
    const b = base[rule];
    if (b === undefined) {
      failures.push(
        `${scope.name} · new rule violation "${rule}" (${n}×) — not in the ` +
          `baseline. Fix it, do not add it to the ratchet.`,
      );
    } else if (n > b) {
      failures.push(
        `${scope.name} · ${rule}: ${n} > baseline ${b} (+${n - b}).`,
      );
    } else if (n < b) {
      improvements.push(
        `${scope.name} · ${rule}: ${n} < baseline ${b} (−${b - n}).`,
      );
    }
  }
  for (const [rule, b] of Object.entries(base)) {
    if (!(rule in counts) && b > 0)
      improvements.push(
        `${scope.name} · ${rule}: 0 < baseline ${b} — fully fixed.`,
      );
  }
}

if (improvements.length) {
  console.log("\nImprovements — please update the baseline (`--update`):");
  for (const i of improvements) console.log(`  ↓ ${i}`);
}
if (failures.length) {
  console.error(`\n✗ Lint ratchet violated (${failures.length}):`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log("\n✓ No lint regression.");
