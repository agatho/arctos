#!/usr/bin/env node
// ============================================================================
// [ARCTOS-FULL-2026-08-31 · OP-241] Order of roles, migrations, grants
// ============================================================================
//
// `deploy/provision-grc-app.sh` has two phases, and each has a point in time
// at which it is right:
//
//   1. The ROLE `grc_app` must exist BEFORE the migrations run.
//      `packages/db/migrations/0396_rls_log_tables.sql:117` grants EXECUTE on
//      `app_current_org_scope()` only `IF EXISTS (… rolname = 'grc_app')`,
//      and `0398` revokes the blanket grant again. If the role is missing
//      while migrating, the GRANT SILENTLY drops out — and after that every
//      query of the application fails with `permission denied for function
//      app_current_org_scope`.
//
//   2. The GRANTS must run AFTER the migrations. `GRANT … ON ALL TABLES IN
//      SCHEMA public` acts on the tables that exist at the moment of the
//      GRANT. On an empty database there are none.
//
// This order was wrong three times in `ci.yml` (OP-238) and a fourth time in
// `schema-drift.yml` — there CI run 34340833273 reported it, after the
// acceptance check from OP-238 had been added. Four identical cases in two
// files are a class, and the answer to a class is a check, not a fifth
// individual correction.
//
// The check is per JOB, not per file: a job is the unit in which the steps
// run one after another against the same database.
// ============================================================================

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const SCRIPT = "deploy/provision-grc-app.sh";

const WORKFLOW_DIR = ".github/workflows";
const files = readdirSync(WORKFLOW_DIR).filter((f) => /\.ya?ml$/.test(f));

/** All `run:` lines of a job in order, with line number. */
function jobsWithRuns(text) {
  const lines = text.split("\n");
  const jobs = new Map();
  let job = null;
  for (let i = 0; i < lines.length; i++) {
    const z = lines[i];
    const mJob = z.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (mJob) {
      job = mJob[1];
      jobs.set(job, []);
      continue;
    }
    if (!job) continue;
    // `run:` single-line or as a block — we only care about either as text.
    if (/^\s+run:\s*\S/.test(z) || /^\s+run:\s*[|>]/.test(z)) {
      // For block scalars, take the following lines along.
      let content = z.replace(/^\s+run:\s*/, "");
      if (/^[|>]/.test(content)) {
        const indent = z.match(/^(\s+)/)[1].length;
        content = "";
        for (let j = i + 1; j < lines.length; j++) {
          const f = lines[j];
          if (f.trim() !== "" && f.match(/^(\s*)/)[1].length <= indent) break;
          content += f + "\n";
        }
      }
      jobs.get(job).push({ line: i + 1, content });
    }
  }
  return jobs;
}

const findings = [];
let checked = 0;

for (const file of files) {
  const path = join(WORKFLOW_DIR, file);
  const jobs = jobsWithRuns(readFileSync(path, "utf8"));

  for (const [job, runs] of jobs) {
    // The pattern also matches the script's older, pre-translation spelling
    // of `--roles-only`, which the script still accepts.
    const roles = runs.filter(
      (l) =>
        l.content.includes("provision-grc-app.sh") &&
        /--(nur-rollen|roles-only)\b/.test(l.content),
    );
    const grants = runs.filter(
      (l) =>
        l.content.includes("provision-grc-app.sh") &&
        !/--(nur-rollen|roles-only)\b/.test(l.content),
    );
    const migrations = runs.filter((l) => l.content.includes("migrate-all.ts"));

    if (roles.length === 0 && grants.length === 0) continue;
    checked++;

    if (migrations.length === 0) {
      // A job that provisions without migrating works on an already
      // migrated database — then a grants-only run is right.
      if (roles.length > 0 && grants.length === 0) {
        findings.push(
          `${path}: job \`${job}\` only creates the roles (--roles-only) and does not migrate — ` +
            `so nobody gets the grants.`,
        );
      }
      continue;
    }

    const firstMigration = migrations[0].line;
    const lastMigration = migrations[migrations.length - 1].line;

    if (roles.length === 0) {
      findings.push(
        `${path}: job \`${job}\` migrates (line ${firstMigration}) without creating the roles first. ` +
          `The EXECUTE grant from 0396 then silently fails (OP-238). ` +
          `Remedy: a step \`bash deploy/provision-grc-app.sh --roles-only\` BEFORE the migration.`,
      );
    } else {
      for (const r of roles) {
        if (r.line > firstMigration) {
          findings.push(
            `${path}: job \`${job}\` creates the roles in line ${r.line} but already migrates in ` +
              `line ${firstMigration}. The role must exist BEFORE the migration (OP-238).`,
          );
        }
      }
    }

    if (grants.length === 0) {
      findings.push(
        `${path}: job \`${job}\` migrates but grants nothing afterwards. ` +
          `\`GRANT … ON ALL TABLES\` only affects existing tables — remedy: a step ` +
          `\`bash deploy/provision-grc-app.sh <DB>\` AFTER the migration.`,
      );
    } else {
      for (const g of grants) {
        if (g.line < lastMigration) {
          findings.push(
            `${path}: job \`${job}\` grants in line ${g.line} but still migrates in ` +
              `line ${lastMigration}. Tables created after that only get privileges via ` +
              `ALTER DEFAULT PRIVILEGES — do not rely on that, put the grants after it.`,
          );
        }
      }
    }
  }
}

// [OP-092 class] A gate that is green on missing input is no gate. Both
// zero cases are a finding here, not a pass.
if (!existsSync(SCRIPT)) {
  console.error(
    `\n✗ ${SCRIPT} is missing — otherwise this check would have reported "0 jobs" and been green.\n`,
  );
  process.exit(1);
}
if (checked === 0) {
  console.error(
    `\n✗ Not a single workflow job calls ${SCRIPT}. CI then never creates the role ` +
      `grc_app, and the EXECUTE grant from 0396 silently fails in every run (OP-238).\n`,
  );
  process.exit(1);
}

console.log(`Provisioning: ${checked} job(s) call ${SCRIPT}.`);
if (findings.length > 0) {
  console.error("\n✗ Order of roles, migrations and grants:\n");
  for (const b of findings) console.error(`  - ${b}`);
  console.error("");
  process.exit(1);
}
console.log(
  "\n✓ Roles before the migrations, grants after them — in every job.",
);
