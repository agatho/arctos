#!/usr/bin/env node
// ============================================================================
// [OP-267] No login-capable account exists once the MIGRATIONS have run
// ============================================================================
//
// This is the control that `scripts/check-migration-credentials.mjs` cannot
// be. That script reads migration TEXT, and two review rounds measured what
// that is worth: the first version closed two blunt greps and opened four
// holes, the second closed six and opened nine. All fifteen wrote a working
// bcrypt hash into `"user"` — through MERGE, a plain UPDATE, a volatile
// column DEFAULT, a trigger, EXECUTE of a run-time string, and
// `'$2b$10' || '$…'` to dodge a literal check. No regex over SQL closes that
// set; the next spelling is always available.
//
// So this asks the database instead: after the migrations, is there an
// account anyone could log into? The answer must be no, and it is no
// regardless of how a migration would have written the hash.
//
// ── WHY THIS IS A SEPARATE SCRIPT AND NOT A BASELINE METRIC ────────────────
//
// It began as `loginCapableAccounts` in scripts/verify-db-integrity.mjs with a
// baseline of 0. That was wrong, and only a real from-zero CI run showed it:
// the integrity job's order is
//
//     migrate-all → provision-grc-app → packages/db/sql/seed_*.sql
//                 → verify-db-integrity → seed.ts
//
// so the metric measured AFTER the catalog/framework seed loop, which
// includes `seed_demo_00_platform.sql` and its ten demo accounts. CI reported
// 10 against a baseline of 0 — a true measurement of the wrong moment. Seeds
// creating accounts is the SANCTIONED path; it is what
// check-migration-credentials' own header points migration authors towards.
//
// The question only has a stable answer in one place: immediately after the
// migrations and before any seed. A baseline number would also have been the
// wrong shape — a post-condition is binary, and "bump the baseline to 10"
// would have retired the control without anyone deciding to.
//
// Usage (DATABASE_URL must point at a database that has just been migrated
// and NOT seeded):
//
//     DATABASE_URL=… node scripts/check-no-login-accounts-after-migrations.mjs
// ============================================================================

import { execFileSync } from "node:child_process";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("✗ DATABASE_URL is not set.");
  process.exit(2);
}

// `0480_op267_disable_seeded_login_accounts.sql` neutralises every account the
// frozen seed migrations create, by setting
// `password_hash = 'DISABLED-DEMO-ACCOUNT-' || gen_random_uuid()`. Anything
// still holding a usable hash, active and not deleted, is a finding.
const COUNT = `SELECT count(*) FROM "user"
                WHERE password_hash IS NOT NULL
                  AND password_hash NOT LIKE 'DISABLED-DEMO-ACCOUNT-%'
                  AND is_active AND deleted_at IS NULL`;

const LIST = `SELECT email || '  (hash ' || left(password_hash, 7) || '…)'
                FROM "user"
               WHERE password_hash IS NOT NULL
                 AND password_hash NOT LIKE 'DISABLED-DEMO-ACCOUNT-%'
                 AND is_active AND deleted_at IS NULL
               ORDER BY email LIMIT 25`;

const q = (sql) =>
  execFileSync("psql", [url, "-tAc", sql.replace(/\s+/g, " ")], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });

const total = Number(q(`SELECT count(*) FROM "user"`).trim());
const capable = Number(q(COUNT).trim());

if (!Number.isFinite(capable)) {
  console.error("✗ unexpected psql output while counting accounts.");
  process.exit(2);
}

if (capable > 0) {
  console.error("");
  console.error(
    `✗ ${capable} login-capable account(s) exist after the migrations ran ` +
      `(of ${total} rows in "user").`,
  );
  console.error("");
  for (const line of q(LIST).trim().split("\n")) {
    console.error("    " + line);
  }
  console.error("");
  console.error(
    "  Migrations run unconditionally on EVERY database and bypass\n" +
      "  SEED_DEMO_DATA, ALLOW_DEMO_SEED_IN_PROD and ALLOW_PRODUCTION_SEED\n" +
      "  (OP-267). An account belongs in a seed under packages/db/sql/ or in\n" +
      "  packages/db/src/create-admin.ts, never in a migration.\n" +
      "\n" +
      "  If this fired after a seed ran, the check is in the wrong place:\n" +
      "  it must run immediately after migrate-all and before any seed.",
  );
  process.exit(1);
}

console.log(
  `OK — ${total} account(s) exist after the migrations and none of them can ` +
    `be logged into.`,
);
