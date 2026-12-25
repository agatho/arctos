#!/usr/bin/env node
// ============================================================================
// #S13-02 (WP10) — DB integrity gates with reliable thresholds.
//
// Before, `ci.yml` contained four assertions with thresholds at ~2 % of the
// expected value:
//
//   | Assertion         | old threshold | measured actual     | threshold in % |
//   |-------------------|---------------|---------------------|----------------|
//   | Tables            | >= 10         | 528                 | 1.9 %          |
//   | RLS policies      | >= 6          | 2,262               | 0.3 %          |
//   | Audit triggers    | >= 4          | 275                 | 1.5 %          |
//   | Append-only rules | >= 5          | 5                   | 100 %          |
//
// A commit that breaks 500 of the 528 tables yielded 28 >= 10 and therefore
// green. A commit that removes RLS from 400 tables yielded 1,862 >= 6 and
// therefore green. The gates detected only a total failure of the database,
// no regression.
//
// This script measures the same quantities against the migrated database and
// compares them with `scripts/db-integrity-baseline.json`. The numbers there
// come from a real migration run from zero, not from an estimate. Falling
// short by more than the documented tolerance = error.
//
// ── [ARCTOS-FULL-2026-08-31 / Wave 4b-5 · OP-064 here too] ──────────────
//
// Until Wave 4b-5, `--update-baseline` could shift ANY number without
// comment — including the two key figures whose whole point is to stand out
// UPWARDS (`direction: "both"`: securityDefinerFns,
// tamperGuardsNotEnabledAlways). The only trace of it would have been a
// changed date. For the lint ratchet this was stopped with OP-064; here it
// was still open, and it is exactly the spot where the most convenient
// answer to a red gate ("raise the baseline") met no resistance.
//
// Now the same rule applies as there:
//
//   * A TIGHTENING (a lower bound rises, a "must not grow" number falls)
//     passes without justification.
//   * A LOOSENING (a lower bound falls, a "must not grow" number rises)
//     requires `--reason "…"`, and the justification lands together with the
//     deltas in `_history` — in the file, in the diff, in the review.
//
// Usage:
//   DATABASE_URL=… node scripts/verify-db-integrity.mjs
//   DATABASE_URL=… node scripts/verify-db-integrity.mjs --update-baseline
//   DATABASE_URL=… node scripts/verify-db-integrity.mjs --update-baseline \
//     --reason "why this is the case now"
// ============================================================================
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const BASELINE = join(HERE, "db-integrity-baseline.json");
const UPDATE = process.argv.includes("--update-baseline");

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("✗ DATABASE_URL is not set.");
  process.exit(2);
}

// Every key figure with its meaning — the error message has to say WHAT is
// broken, not just that a number got smaller.
const METRICS = {
  tables: {
    sql: `SELECT count(*) FROM information_schema.tables
          WHERE table_schema='public' AND table_type='BASE TABLE'
            AND table_name NOT LIKE '__drizzle%' AND table_name <> '_arctos_migrations'`,
    means: "Tables from the migrations. A drop means: migrations have failed.",
  },
  rlsPolicies: {
    sql: `SELECT count(*) FROM pg_policies WHERE schemaname='public'`,
    means:
      "RLS policies. A drop means: tenant isolation has been lost for " +
      "tables (S01-01 ff.).",
  },
  rlsEnabledTables: {
    sql: `SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity`,
    means:
      "Tables with active ROW LEVEL SECURITY. Policies without enabled RLS " +
      "have no effect — that is why both are counted separately.",
  },
  rlsForcedTables: {
    sql: `SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname='public' AND c.relkind='r' AND c.relforcerowsecurity`,
    means:
      "Tables with FORCE ROW LEVEL SECURITY. Without FORCE the table " +
      "owner bypasses its own policy (S01-20).",
  },
  auditTriggers: {
    sql: `SELECT count(*) FROM pg_trigger WHERE tgname='audit_trigger' AND NOT tgisinternal`,
    means:
      "Tables with an audit trigger. A drop means: operations are not logged.",
  },
  appendOnlyRules: {
    sql: `SELECT count(*) FROM pg_rules WHERE schemaname='public' AND rulename LIKE '%\\_no\\_%'`,
    means:
      "Append-only rules on audit_log / access_log / data_export_log (ADR-011).",
  },
  tombstoneGuards: {
    sql: `SELECT count(*) FROM pg_trigger
          WHERE tgname='audit_log_tombstone_guard' AND NOT tgisinternal`,
    means: "Tombstone guard on audit_log (ADR-011 rev.2, S03-02).",
  },
  // [WP10 · Finding WP11, 2026-09-01] This key figure does not count WHETHER
  // the tamper-protection triggers exist, but whether they TAKE EFFECT.
  //
  // On a freshly migrated database `audit_anchor_append_only_trg` and
  // `audit_anchor_no_truncate` were at tgenabled='O' (ENABLE, the normal case)
  // instead of 'A' (ENABLE ALWAYS) — although 0401/0403 explicitly set
  // ENABLE ALWAYS. A trigger in state 'O' does NOT fire under
  // `session_replication_role='replica'`. That is exactly the mode a
  // pg_restore runs in, and how logical replication runs. The Merkle root of
  // the audit chain would have been overwritable there, while every check for
  // "trigger present" would have stayed green — the same class as S08-06:
  // the control is there, its effect is not.
  //
  // Baseline 0, direction "both": every guard that drops out of ENABLE
  // ALWAYS makes this number rise and the check fail.
  // Repair: ALTER TABLE <table> ENABLE ALWAYS TRIGGER <name>;
  tamperGuardsNotEnabledAlways: {
    sql: `SELECT count(*) FROM pg_trigger t
            JOIN pg_class c ON c.oid = t.tgrelid
            JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname='public' AND NOT t.tgisinternal
            AND (t.tgname LIKE '%append%only%' OR t.tgname LIKE '%no%truncate%'
                 OR t.tgname LIKE '%tombstone%' OR t.tgname LIKE '%no%update%'
                 OR t.tgname LIKE '%no%delete%')
            AND t.tgenabled <> 'A'`,
    means:
      "Tamper-protection triggers that are NOT set to ENABLE ALWAYS and " +
      "therefore silently do not fire under session_replication_role='replica' " +
      "(pg_restore, logical replication). Must stay 0.",
    direction: "both",
  },
  // [OP-267] The post-condition "no login-capable account after the
  // migrations" was briefly a metric HERE, with a baseline of 0. It does not
  // belong here: this script runs after the catalog/framework seed loop, and
  // `seed_demo_00_platform.sql` legitimately creates ten demo accounts, so CI
  // measured 10 against a baseline of 0 — a true measurement of the wrong
  // moment. It now lives in
  // scripts/check-no-login-accounts-after-migrations.mjs, which the CI job
  // runs immediately after migrate-all and before any seed.
  securityDefinerFns: {
    sql: `SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
          WHERE n.nspname='public' AND p.prosecdef`,
    means:
      "SECURITY DEFINER functions. This number is flagged when it goes UP: every " +
      "new one bypasses RLS and needs a set search_path (S01-13).",
    direction: "both",
  },
};

function q(sql) {
  const out = execFileSync("psql", [url, "-tAc", sql.replace(/\s+/g, " ")], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const n = Number(out.trim());
  if (!Number.isFinite(n))
    throw new Error(`unexpected psql output: ${out.slice(0, 200)}`);
  return n;
}

const measured = {};
for (const [name, def] of Object.entries(METRICS)) measured[name] = q(def.sql);

if (UPDATE) {
  const previous = existsSync(BASELINE)
    ? JSON.parse(readFileSync(BASELINE, "utf8"))
    : { counts: {}, _history: [] };
  const prevCounts = previous.counts ?? {};

  // Which direction is the LOOSENING for which key figure?
  //   direction "both"      — the number should not grow: rising is loosening.
  //   otherwise (lower bound) — the number should not fall: falling is loosening.
  const deltas = [];
  const loosenings = [];
  for (const name of new Set([
    ...Object.keys(prevCounts),
    ...Object.keys(measured),
  ])) {
    const before = prevCounts[name];
    const after = measured[name];
    if (before === after) continue;
    const bothDirections = METRICS[name]?.direction === "both";
    const isLoosening =
      before === undefined
        ? false
        : bothDirections
          ? after > before
          : after < before;
    const line = `${name}: ${before ?? "(new)"} → ${after}${
      isLoosening ? "  ← LOOSENING" : ""
    }`;
    deltas.push(line);
    if (isLoosening) loosenings.push(line);
  }

  const reasonIdx = process.argv.indexOf("--reason");
  const reason =
    reasonIdx !== -1 ? (process.argv[reasonIdx + 1] ?? "").trim() : "";

  if (loosenings.length > 0 && !reason) {
    console.error(
      `✗ ${loosenings.length} key figure(s) are loosened without a justification:`,
    );
    for (const d of loosenings) console.error(`    ${d}`);
    console.error(
      "\n  A loosening needs a justification in the file:\n" +
        '    … --update-baseline --reason "why it is like this now"\n' +
        "  For securityDefinerFns that means: name every new function\n" +
        "  individually and say why it MAY bypass RLS. A SECURITY DEFINER\n" +
        "  function runs with the privileges of its owner; that is right\n" +
        "  for guards and audit functions and a finding for everything\n" +
        "  else.",
    );
    process.exit(1);
  }

  const history = Array.isArray(previous._history) ? previous._history : [];
  if (deltas.length > 0) {
    history.push({
      date: new Date().toISOString().slice(0, 10),
      changed: deltas.sort(),
      ...(reason ? { reason } : {}),
    });
  }

  writeFileSync(
    BASELINE,
    JSON.stringify(
      {
        _comment:
          "#S13-02 Lower bounds of the DB integrity gates. Measured from a real " +
          "migration run from zero, not estimated. Reset: " +
          "DATABASE_URL=… node scripts/verify-db-integrity.mjs --update-baseline. " +
          "A LOOSENING (a lower bound falls, or one of the two " +
          "'must not grow' key figures rises) additionally requires " +
          "--reason and is recorded in _history (OP-064 pattern).",
        _updatedAt: new Date().toISOString().slice(0, 10),
        _tolerancePercent: previous._tolerancePercent ?? 2,
        counts: measured,
        _history: history,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`Baseline written: ${BASELINE}`);
  for (const [k, v] of Object.entries(measured))
    console.log(`  ${k.padEnd(28)} ${v}`);
  if (deltas.length > 0) {
    console.log("  Changes against the previous baseline:");
    for (const d of deltas.sort()) console.log(`    ${d}`);
  }
  process.exit(0);
}

if (!existsSync(BASELINE)) {
  console.error(`✗ ${BASELINE} is missing — create it with --update-baseline.`);
  process.exit(1);
}
const baseline = JSON.parse(readFileSync(BASELINE, "utf8"));
const tol = (baseline._tolerancePercent ?? 2) / 100;
const failures = [];

console.log(
  "DB integrity (measured against scripts/db-integrity-baseline.json)",
);
console.log("  Key figure            Baseline  Measured");
for (const [name, def] of Object.entries(METRICS)) {
  const base = baseline.counts?.[name] ?? 0;
  const cur = measured[name];
  const floor = Math.floor(base * (1 - tol));
  console.log(
    `  ${name.padEnd(20)} ${String(base).padStart(8)} ${String(cur).padStart(9)}`,
  );
  if (cur < floor) {
    failures.push(
      `${name}: ${cur} < ${floor} (baseline ${base} − ${baseline._tolerancePercent ?? 2} %). ${def.means}`,
    );
  }
  if (def.direction === "both" && cur > base) {
    failures.push(
      `${name}: ${cur} > baseline ${base}. ${def.means} Check the new occurrences and ` +
        `raise the baseline deliberately.`,
    );
  }
}

if (failures.length) {
  console.error(`\n✗ DB integrity violated (${failures.length}):`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error(
    "\nThe old thresholds (>=10 tables at 528, >=6 policies at 2,262) would " +
      "not have seen this — that was exactly #S13-02.",
  );
  process.exit(1);
}
console.log("\n✓ No regression against the measured baseline.");
