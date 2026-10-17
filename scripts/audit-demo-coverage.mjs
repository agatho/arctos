#!/usr/bin/env node
// Demo-data coverage (OP-317).
//
// The question this answers: how many tables does the product read that NO
// seed ever writes? A tester who opens such a surface sees an empty mask and
// concludes the feature is empty -- and for them it is.
//
// It is deliberately a ratchet, not a one-off inventory. OP-317 asks for a
// gate that keeps the coverage measurable rather than establishing it once,
// because the data set has fallen behind the feature set before: the later
// waves and the July extensions added modules and fields without the demo
// seeds following.
//
// Three sets, each measured from the repository and never from a database:
//
//   declared  every `export const X = pgTable("name")` in packages/db/src/schema
//   seeded    every table a seed or a migration writes -- the SQL seeds, the
//             TypeScript seeds (Drizzle `.insert(X)` and raw SQL alike) and
//             packages/db/drizzle, which ships reference rows as DDL
//   named     every table whose exported identifier appears in application
//             code (apps/web, apps/worker, the packages except db)
//
// The gap is `named && !seeded`, minus RUNTIME_TABLES below. Measuring from
// the repository rather than from a live database is on purpose: a database
// holds whatever somebody clicked together, so it cannot answer what a FRESH
// install hands a tester.
//
// Usage:
//   node scripts/audit-demo-coverage.mjs                  report only
//   node scripts/audit-demo-coverage.mjs --list            name every gap
//   node scripts/audit-demo-coverage.mjs --max-empty N     fail above N
//   node scripts/audit-demo-coverage.mjs --json            machine readable

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// Tables that a fresh install leaves empty BY DESIGN, so counting them as a
// demo-data gap would be wrong. Every entry carries a reason; "it is empty and
// that looks bad" is not one. What belongs here is what a user action, a cron
// or an append-only path writes -- it fills by using the product, which is
// exactly what a tester is going to do.
const RUNTIME_TABLES = new Map([
  // Auth.js owns these; rows appear when somebody signs in.
  ["session", "written by Auth.js on sign-in"],
  ["account", "written by Auth.js on sign-in"],
  ["verification_token", "written by Auth.js on sign-in"],
  ["account_token", "issued per invitation or password reset (project B)"],
  ["registration_request", "written by /register (OP-318)"],
  // Append-only logs and their anchor. A seeded row here would be a forged
  // link in a hash chain whose entire purpose is that nothing forges it
  // (ADR-011).
  ["audit_log", "append-only hash chain; a seeded row would be a forged link"],
  ["access_log", "append-only, written by the request path"],
  ["data_export_log", "append-only, written when an export runs"],
  ["audit_anchor", "timestamping anchor over the audit chain"],
  ["abac_access_log", "written by the policy evaluation path"],
  ["ai_prompt_log", "written when a model is called"],
  ["api_usage_log", "written per API request"],
  // Credentials. A seeded row here does not demonstrate a feature, it ships a
  // working key with the product.
  ["api_key", "credential; a seeded key would ship as a usable one"],
  ["api_key_scope", "belongs to api_key"],
  ["connector_credential", "credential for an external system"],
  // Job and run records: they exist because something ran.
  ["import_job", "written when an import runs"],
  ["job_run", "written by the worker on every run"],
]);

// Derived tables: a scheduled worker job recomputes them for EVERY
// organisation on every run, from data the seeds do provide. Seeding them
// would be redundant and overwritten by the next run. Each entry names its
// job, and the job is checked below to still exist and still be registered
// -- an exemption whose job was removed is an error, not a quiet pass.
//
// Deliberately NOT here: tables a job writes only when its inputs exist
// (escalations, deletion requests, test executions, snapshots over cloud
// connectors or gap analyses). On a fresh install those inputs are empty, so
// the job writes nothing and the table is a real gap.
//
// Caveat for a freshly seeded instance: these stay empty until the job's
// first run -- daily for all of them except compliance culture, which
// aggregates on the first of the month.
const DERIVED_TABLES = new Map([
  ["control_effectiveness_score", "ces-recompute"],
  ["executive_kpi_snapshot", "executive-kpi-snapshot"],
  ["security_posture_snapshot", "posture-snapshot"],
  ["resilience_score_snapshot", "resilience-score-snapshot"],
  ["assurance_score_snapshot", "assurance-snapshot"],
  ["certification_readiness_snapshot", "cert-readiness-snapshot"],
  ["architecture_health_snapshot", "architecture-health-snapshot"],
  ["compliance_culture_snapshot", "cci-monthly-aggregation"],
  ["grc_roi_calculation", "roi-calculation"],
]);

const SKIP_DIRS = new Set([
  "node_modules",
  ".next",
  "dist",
  "coverage",
  "__tests__",
  "e2e",
]);

function walk(dir, exts, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walk(join(dir, e.name), exts, out);
    } else if (exts.has(extname(e.name))) {
      out.push(join(dir, e.name));
    }
  }
  return out;
}

function read(file) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

// -- declared --------------------------------------------------------------
const identOf = new Map(); // table -> exported identifier
const tableOf = new Map(); // exported identifier -> table
const fileOf = new Map(); // table -> schema file
for (const f of walk(join(ROOT, "packages/db/src/schema"), new Set([".ts"]))) {
  const re =
    /export\s+const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*pgTable\(\s*"([a-z0-9_]+)"/g;
  for (const m of read(f).matchAll(re)) {
    identOf.set(m[2], m[1]);
    tableOf.set(m[1], m[2]);
    fileOf.set(m[2], f.slice(ROOT.length + 1).replace(/\\/g, "/"));
  }
}

// -- seeded ----------------------------------------------------------------
const seeded = new Set();
const SQL_WRITE =
  /\b(?:insert\s+into|update)\s+(?:public\.)?"?([a-z0-9_]+)"?/gi;
const DRIZZLE_INSERT = /\.insert\(\s*([A-Za-z_][A-Za-z0-9_]*)/g;
const seedSources = [
  ...walk(join(ROOT, "packages/db/sql"), new Set([".sql"])),
  ...walk(join(ROOT, "packages/db/drizzle"), new Set([".sql"])),
  ...walk(join(ROOT, "packages/db/src/seeds"), new Set([".ts"])),
  ...readdirSync(join(ROOT, "packages/db/src"))
    .filter((n) => /^seed.*\.ts$/.test(n))
    .map((n) => join(ROOT, "packages/db/src", n)),
];
for (const f of seedSources) {
  const src = read(f);
  for (const m of src.matchAll(SQL_WRITE)) seeded.add(m[1]);
  for (const m of src.matchAll(DRIZZLE_INSERT)) {
    const t = tableOf.get(m[1]);
    if (t) seeded.add(t);
  }
}

// -- named by application code ---------------------------------------------
// One alternation over every identifier and one pass per file. Searching each
// of the ~600 identifiers separately in each of the ~2500 files took minutes.
const idents = [...identOf.values()];
const namedIn = new Map(idents.map((i) => [i, 0]));
const alternation = new RegExp("\\b(" + idents.join("|") + ")\\b", "g");
const codeRoots = [join(ROOT, "apps/web/src"), join(ROOT, "apps/worker/src")];
for (const pkg of readdirSync(join(ROOT, "packages"), {
  withFileTypes: true,
})) {
  if (pkg.isDirectory() && pkg.name !== "db") {
    codeRoots.push(join(ROOT, "packages", pkg.name, "src"));
  }
}
for (const f of codeRoots.flatMap((r) => walk(r, new Set([".ts", ".tsx"])))) {
  const hits = new Set();
  for (const m of read(f).matchAll(alternation)) hits.add(m[1]);
  for (const h of hits) namedIn.set(h, namedIn.get(h) + 1);
}

// -- derived tables must still have their job ------------------------------
const registry = read(join(ROOT, "apps/worker/src/lib/job-registry.ts"));
const staleDerived = [];
for (const [table, job] of DERIVED_TABLES) {
  const file = join(ROOT, "apps/worker/src/crons", job + ".ts");
  if (!existsSync(file) || !registry.includes("../crons/" + job + '"')) {
    staleDerived.push(table + " -> " + job);
  }
}
if (staleDerived.length > 0) {
  console.error(
    "::error::DERIVED_TABLES names jobs that no longer exist or are no longer registered in apps/worker/src/lib/job-registry.ts: " +
      staleDerived.join(", ") +
      ". Without the job nothing fills the table -- seed it, or remove the exemption.",
  );
  process.exit(2);
}

// -- the gap ---------------------------------------------------------------
const gap = [];
for (const [table, ident] of identOf) {
  const files = namedIn.get(ident) ?? 0;
  if (
    files === 0 ||
    seeded.has(table) ||
    RUNTIME_TABLES.has(table) ||
    DERIVED_TABLES.has(table)
  )
    continue;
  gap.push({ table, files, schema: fileOf.get(table) });
}
gap.sort((a, b) => b.files - a.files || a.table.localeCompare(b.table));

const seededDeclared = [...seeded].filter((t) => identOf.has(t)).length;
const named = idents.filter((i) => (namedIn.get(i) ?? 0) > 0).length;

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const value = (n) => {
  const i = args.indexOf(n);
  return i === -1 ? null : args[i + 1];
};

if (flag("--json")) {
  console.log(
    JSON.stringify(
      { declared: identOf.size, seeded: seededDeclared, named, gap },
      null,
      1,
    ),
  );
} else {
  console.log("declared tables (pgTable)            : " + identOf.size);
  console.log("written by a seed or a migration     : " + seededDeclared);
  console.log("named by application code            : " + named);
  console.log("exempt as runtime-filled             : " + RUNTIME_TABLES.size);
  console.log("derived by a scheduled worker job    : " + DERIVED_TABLES.size);
  console.log("read by the product, filled by nobody: " + gap.length);
  if (flag("--list")) {
    console.log("");
    for (const g of gap) {
      console.log(
        "  " +
          g.table.padEnd(42) +
          String(g.files).padStart(3) +
          " files  " +
          g.schema,
      );
    }
  }
}

const max = value("--max-empty");
if (max !== null) {
  const limit = Number(max);
  if (!Number.isInteger(limit)) {
    console.error(
      '::error::--max-empty needs a whole number, got "' + max + '"',
    );
    process.exit(2);
  }
  if (gap.length > limit) {
    console.error(
      "::error::" +
        gap.length +
        " tables are read by the product and written by no seed; the agreed ceiling is " +
        limit +
        ". Either seed them (packages/db/sql/seed_demo_*.sql) or, where they fill at runtime by design, add them to RUNTIME_TABLES in this script with a reason.",
    );
    process.exit(1);
  }
  console.log("\nratchet OK: " + gap.length + " <= " + limit);
}
