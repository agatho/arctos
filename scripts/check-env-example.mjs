#!/usr/bin/env node
// ============================================================================
// #S13-28 / #S13-10 / #S08-18 (WP10) — `.env.example` against reality.
//
// At the time of the audit `.env.example` did not cover 49 environment
// variables that are actually read, `APP_DATABASE_URL` — the only variable
// that activates RLS at all — was shipped commented out, and `CRON_SECRET`
// carried a concrete value that looks like a usable secret rather than a
// placeholder.
//
// This script checks three things and fails on every violation:
//
//   1. COMPLETENESS — every `process.env.X` read in `apps/*/src` and
//      `packages/*/src` is in `.env.example` (commented out is enough for
//      optional values).
//   2. MANDATORY VARIABLES — the operational variables without which a
//      component deliberately no longer starts are present UNCOMMENTED, so
//      that a copied `.env` contains them.
//   3. NO REAL-LOOKING VALUES — a placeholder must not look like a value
//      (#S08-18: `CRON_SECRET=arctos-cron-secret-change-in-production` was
//      copied by hand and deployed).
//
// Usage: node scripts/check-env-example.mjs
// ============================================================================
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(process.cwd());
const ENV_EXAMPLE = join(ROOT, ".env.example");

// Without these variables a production instance must not start. They are
// enforced in docker-compose.production.yml with `${VAR:?…}` and checked at
// start-up by scripts/assert-runtime-config.mjs.
const REQUIRED_UNCOMMENTED = [
  "DATABASE_URL",
  "APP_DATABASE_URL", // #S13-09/#S13-10: without it everything runs as superuser, RLS off
  "GRC_APP_PASSWORD",
  "GRC_WORKER_PASSWORD", // WP2/S01-09
  "AUTH_SECRET",
  "AUTH_URL",
  "CRON_SECRET",
  "AUDIT_SEAL_KEY", // WP4/S03-01
  "PII_PSEUDONYM_KEY", // WP8/S07-03
  "WB_ENCRYPTION_KEY",
  "CONNECTOR_ENCRYPTION_KEY",
  "SECRET_ENCRYPTION_KEY",
  "REDIS_URL", // WP9/S10-05: without Redis the rate limit is process-local
  "TRUSTED_PROXY_HOPS",
  "STORAGE_BACKEND",
];

// Values that look like a usable secret. A placeholder has to identify
// itself as one.
const PLACEHOLDER_OK =
  /^$|generate|change[-_ ]?me|<.*>|example|placeholder|localhost|127\.0\.0\.1|^(true|false|[0-9]+([./][0-9]+)*)$|^[a-z0-9-]+:\/\/|@localhost|^k1$|^default$|^local$|^auto$|arctos\.local|^noreply@|^ARCTOS |^redis:/i;

function walk(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    if (name === "node_modules" || name === ".next" || name === "dist")
      continue;
    const p = join(dir, name);
    let st;
    try {
      st = statSync(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mjs|js)$/.test(name)) out.push(p);
  }
  return out;
}

if (!existsSync(ENV_EXAMPLE)) {
  console.error("✗ .env.example is missing.");
  process.exit(1);
}

const exampleText = readFileSync(ENV_EXAMPLE, "utf8");
const declared = new Map(); // NAME -> { commented, value }
for (const line of exampleText.split(/\r?\n/)) {
  const m = /^(\s*#\s*)?([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
  if (!m) continue;
  const [, hash, name, value] = m;
  const commented = Boolean(hash);
  // An uncommented declaration wins over a commented one.
  const prev = declared.get(name);
  if (!prev || (prev.commented && !commented)) {
    declared.set(name, { commented, value: value.trim() });
  }
}

const srcRoots = [
  join(ROOT, "apps", "web", "src"),
  join(ROOT, "apps", "worker", "src"),
  ...readdirSync(join(ROOT, "packages"))
    .map((p) => join(ROOT, "packages", p, "src"))
    .filter((p) => existsSync(p)),
];

const used = new Map(); // NAME -> Set<file>
const RE =
  /process\.env(?:\.([A-Z][A-Z0-9_]*)|\[\s*["'`]([A-Z][A-Z0-9_]*)["'`]\s*\])/g;
for (const root of srcRoots) {
  for (const file of walk(root)) {
    const text = readFileSync(file, "utf8");
    let m;
    while ((m = RE.exec(text))) {
      const name = m[1] ?? m[2];
      if (!used.has(name)) used.set(name, new Set());
      used.get(name).add(file.replace(ROOT + "/", ""));
    }
  }
}

// `NODE_ENV` is set by the runtime and explicitly does NOT belong in an .env
// file (otherwise Next 16 breaks the build) — the comment in .env.example
// already explains this.
const NOT_IN_ENV_FILE = new Set(["NODE_ENV"]);

const failures = [];

// 1. Completeness
const missing = [...used.keys()]
  .filter((n) => !declared.has(n) && !NOT_IN_ENV_FILE.has(n))
  .sort();
for (const n of missing) {
  failures.push(
    `${n}: is read (${[...used.get(n)].slice(0, 2).join(", ")}) but is missing from .env.example.`,
  );
}

// 2. Mandatory variables
for (const n of REQUIRED_UNCOMMENTED) {
  const d = declared.get(n);
  if (!d) {
    failures.push(
      `${n}: mandatory variable is missing entirely from .env.example.`,
    );
  } else if (d.commented) {
    failures.push(
      `${n}: mandatory variable is COMMENTED OUT. Whoever copies .env.example ` +
        `gets an installation without this value (#S13-28).`,
    );
  }
}

// 3. Placeholders must not look like values
for (const [name, d] of declared) {
  if (d.commented) continue;
  if (!/(SECRET|KEY|PASSWORD|TOKEN|CREDENTIAL)/.test(name)) continue;
  if (
    name.endsWith("_ID") ||
    name.endsWith("_ENABLED") ||
    name.endsWith("_HOPS")
  )
    continue;
  if (!PLACEHOLDER_OK.test(d.value)) {
    failures.push(
      `${name}="${d.value}" looks like a usable value, not like a ` +
        `placeholder. Whoever copies the file by hand deploys it (#S08-18). ` +
        `Use wording like "generate-with-openssl-rand-hex-32".`,
    );
  }
}

console.log(
  `.env.example: ${declared.size} variables declared, ${used.size} read in the source code.`,
);
if (failures.length) {
  console.error(
    `\n✗ .env.example is incomplete or misleading (${failures.length}):`,
  );
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log(
  "✓ All variables read are documented, all mandatory variables are uncommented, " +
    "no placeholder looks like a value.",
);
