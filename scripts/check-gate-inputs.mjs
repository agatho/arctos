#!/usr/bin/env node
// ============================================================================
// [ARCTOS-FULL-2026-08-31 · OP-066] Guard over the inputs of the gates.
//
// The same thing has happened twice in this repository: a file that a CI
// gate assumes to be in the repository was excluded by `.gitignore`.
//
//   - C-15: `**/coverage/` cancelled the exception for the API routes under
//     `api/v1/**/coverage/`; three routes vanished from the repository and
//     nobody noticed until a production build answered 404.
//   - OP-066: `coverage/coverage-baseline.json` was never checked in,
//     because the same two lines cancelled the exception above them. The
//     "Coverage ratchet" step therefore ran into an `exit 1` in every CI run.
//
// Both times the cause was the same mechanism: in `.gitignore` the last
// matching rule wins, and a file cannot be re-included if its directory is
// excluded. Both times nobody noticed, because nothing was looking.
//
// This script looks. For every file that a gate reads as checked-in state
// it checks: it exists, it is tracked by git, and it is not ignored. That is
// cheap and catches the class.
//
// Usage: node scripts/check-gate-inputs.mjs
// ============================================================================
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(process.cwd());

/** File → which gate reads it. New ratchet? Add it here. */
const GATE_INPUTS = [
  [".eslint-ratchet.json", "scripts/lint-ratchet.mjs (lint ratchet)"],
  [".coverage-ratchet.json", "scripts/coverage-gate.mjs (coverage ratchet)"],
  // [ARCTOS-FULL-2026-08-31 · OP-075] The fourth ratchet. It lives in the
  // root for the same reason as the coverage ratchet since OP-066:
  // `docs/perf/` would have been the obvious choice, but any placement in a
  // directory that also receives generated output is exactly the way C-15
  // and OP-066 came about.
  [
    ".dead-exports-ratchet.json",
    "scripts/audit-dead-exports.mjs --check (dead-exports ratchet)",
  ],
  // The report is not only output but also INPUT of the gate: `--check`
  // compares the key figure named there with what was measured (OP-074). If
  // it drops out of the repository, the gate checks a file nobody sees any
  // more.
  [
    "docs/perf/dead-exports-report.md",
    "scripts/audit-dead-exports.mjs --check (freshness check, OP-074)",
  ],
  // [ARCTOS-FULL-2026-08-31 · Wave 8c] The fifth ratchet. It counts the
  // i18n keys per namespace and language and reports every reduction.
  // Reason: a symmetric deletion in DE AND EN is the only change to the
  // catalogue that no existing check can see — `audit-i18n-coverage`
  // compares DE against EN (stays congruent), and `--max-unused` even FALLS
  // in the process, so the check becomes greener. That is exactly how 24
  // `esgAdvanced.materiality.*` keys were overwritten unnoticed in Wave 8b.
  // Lives in the root for the same reason as the other ratchets.
  [
    ".i18n-keys-ratchet.json",
    "scripts/i18n-key-inventory.mjs --check (i18n key inventory)",
  ],
  // [ARCTOS-FULL-2026-08-31 · Wave 8f] The register is the authoritative
  // list of open items and the input of `check-op-numbers.mjs`. If it drops
  // out of the repository, this check examines a file nobody sees any more —
  // and every OP number in the code would suddenly be "unknown".
  [
    "docs/OFFENE-PUNKTE-REGISTER.md",
    "scripts/check-op-numbers.mjs (OP numbers unique and known)",
  ],
  // [ARCTOS-FULL-2026-08-31 · Wave 8h] The derived index. It is output AND
  // input: `op-index.mjs` without an argument compares it with the register.
  // If it drops out of the repository, the step checks a file nobody sees
  // any more — the same mechanism as with OP-074.
  [
    "docs/OFFENE-PUNKTE-INDEX.md",
    "scripts/op-index.mjs (state per item, checked against the register)",
  ],
  [".env.example", "scripts/check-env-example.mjs"],
  ["scripts/db-integrity-baseline.json", "DB integrity check"],
  [
    "scripts/route-rls-context-baseline.txt",
    "scripts/check-route-rls-context.mjs",
  ],
  // [ARCTOS-FULL-2026-08-31 · OP-090] Both compose files are the input of a
  // gate, not just a deployment artefact. If one disappears (rename,
  // .gitignore), `check-compose-db-roles.mjs` used to report "file not
  // found" — loudly, but only in CI. Here it shows up one stage earlier.
  [
    "docker-compose.production.yml",
    "scripts/check-compose-db-roles.mjs + check-compose-shared-paths.mjs",
  ],
  [
    "deploy/docker-compose.yml",
    "scripts/check-compose-db-roles.mjs + check-compose-shared-paths.mjs",
  ],
  // [ARCTOS-FULL-2026-08-31 · OP-241] The provisioning script is the input of
  // `check-provision-order.mjs`: the check reads the workflows, but its whole
  // statement depends on this script and its two phases existing. If it
  // drops out of the repository, the check reports "0 jobs call it" and is
  // green — exactly the form of gate that OP-092 had.
  [
    "deploy/provision-grc-app.sh",
    "scripts/check-provision-order.mjs (roles before, grants after the migrations)",
  ],
  // [ARCTOS-FULL-2026-08-31 · OP-253] The same mechanism as one entry above:
  // `check-apt-sources.mjs` requires every apt job to call this action. If it
  // drops out of the repository, no job could meet the requirement — the
  // check catches that itself, and here it shows up one stage earlier.
  [
    ".github/actions/apt-no-third-party-sources/action.yml",
    "scripts/check-apt-sources.mjs (no apt access without disabled third-party sources)",
  ],
];

function git(args) {
  return execFileSync("git", args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

const failures = [];

for (const [file, gate] of GATE_INPUTS) {
  if (!existsSync(resolve(ROOT, file))) {
    failures.push(`${file} is missing on disk — read by ${gate}.`);
    continue;
  }
  let tracked = true;
  try {
    git(["ls-files", "--error-unmatch", file]);
  } catch {
    tracked = false;
  }
  if (!tracked) {
    let reason = "";
    try {
      reason = git(["check-ignore", "-v", file]);
    } catch {
      /* not ignored, just not added */
    }
    failures.push(
      `${file} is NOT tracked by git — read by ${gate}.\n` +
        (reason
          ? `      excluded by: ${reason}\n` +
            "      In .gitignore the LAST matching rule wins; an excluded\n" +
            "      directory cannot be re-included through a file inside it.\n" +
            "      The file belongs outside the artefact directory, not in\n" +
            "      another exception.\n"
          : "      Not ignored, but not added either — `git add` is missing.\n"),
    );
  }
}

// ---------------------------------------------------------------------------
// [ARCTOS-FULL-2026-08-31 · Wave 8g] No product code may be ignored.
//
// C-15 cost three API routes under `api/v1/**/coverage/`, because
// `**/coverage/` cancelled the exception above it. The answer back then was a
// second exception — for `coverage/`. Wave 8g found the same class a second
// time, with a different rule and three different routes: `test-results/`,
// meant for Playwright's output, swallowed
//
//   apps/web/src/app/api/v1/connectors/[id]/test-results/route.ts
//   apps/web/src/app/api/v1/devops-connectors/test-results/route.ts
//   apps/web/src/app/api/v1/identity-connectors/test-results/route.ts
//
// and `app/(dashboard)/connectors/[id]/page.tsx:67` calls the first of them.
// In production it answered with 404.
//
// The same class twice means: the exception is not the solution, the check
// is. So here we no longer search for individual rules, but ask: is there a
// source file under `apps/web/src/app` that git does not see? That catches
// every future rule, whatever it is called.
// ---------------------------------------------------------------------------
{
  const APP_DIR = "apps/web/src/app";
  let ignored = [];
  try {
    // `--others --ignored --exclude-standard` lists exactly the files that
    // exist, are not tracked AND are matched by an ignore rule.
    ignored = git([
      "ls-files",
      "--others",
      "--ignored",
      "--exclude-standard",
      "--",
      APP_DIR,
    ])
      .split("\n")
      .filter(Boolean)
      .filter((f) => /\.(ts|tsx|js|jsx|css|json)$/.test(f));
  } catch {
    /* with some git versions an empty result returns status 1 */
  }

  for (const f of ignored) {
    let rule = "";
    try {
      rule = git(["check-ignore", "-v", f]);
    } catch {
      /* not ignored — then it would not be listed here */
    }
    failures.push(
      `${f} lives under ${APP_DIR} but is IGNORED and therefore in no clone.\n` +
        (rule ? `      excluded by: ${rule}\n` : "") +
        "      Product code that git does not see is missing from every build\n" +
        "      from a fresh checkout — the route answers 404 there. That is\n" +
        "      C-15, and in Wave 8g a second time with `test-results/`.\n" +
        "      The exception belongs AFTER the excluding rule, and the\n" +
        "      DIRECTORY must be excluded, not the file inside it.\n",
    );
  }
}

// ---------------------------------------------------------------------------
// [ARCTOS-FULL-2026-08-31 · Wave 3, acceptance] The lockfile must say what
// the manifests say.
//
// Found while verifying Wave 2: `packages/shared/package.json` got
// `"@grc/bpmn": "^0.1.0"`, and `package-lock.json` was not regenerated. The
// finding is interesting because `npm ci --dry-run` did NOT notice — in a
// workspace tree the missing entry still resolves via the hoisted root, and
// the installation goes through. The lockfile then claims something other
// than the manifest, and the day this surfaces is the day someone installs
// the package on its own or a tool reconstructs the tree from the lock.
//
// So the check is direct: for every workspace manifest, the block under
// `packages/<path>` in the lockfile must list the same dependencies.
// ---------------------------------------------------------------------------
{
  const lockPath = resolve(ROOT, "package-lock.json");
  if (existsSync(lockPath)) {
    const lock = JSON.parse(readFileSync(lockPath, "utf8"));
    const workspaces = git(["ls-files", "*/package.json", "*/*/package.json"])
      .split("\n")
      .filter(Boolean)
      .filter((p) => !p.includes("node_modules/"));

    for (const manifestPath of workspaces) {
      const dir = manifestPath.replace(/\/package\.json$/, "");
      const entry = lock.packages?.[dir];
      if (!entry) {
        failures.push(
          `${manifestPath} has no entry "${dir}" in package-lock.json.\n` +
            "      `npm install --package-lock-only` creates it.\n",
        );
        continue;
      }
      const manifest = JSON.parse(
        readFileSync(resolve(ROOT, manifestPath), "utf8"),
      );
      for (const field of ["dependencies", "devDependencies"]) {
        const declared = Object.entries(manifest[field] ?? {});
        const recorded = entry[field] ?? {};
        for (const [name, range] of declared) {
          if (recorded[name] !== range) {
            failures.push(
              `${manifestPath} lists ${field}.${name}=${range}, ` +
                `package-lock.json lists ${String(recorded[name] ?? "nothing")}.\n` +
                "      The lockfile must be regenerated after every manifest\n" +
                "      change: `npm install --package-lock-only`.\n",
            );
          }
        }
      }
    }
  }
}

if (failures.length > 0) {
  console.error(
    `✗ ${failures.length} finding(s) in the inputs of the gates:\n`,
  );
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error(
    "\n  A gate whose input is missing is either permanently red or\n" +
      "  permanently green. Both are worse than no gate.",
  );
  process.exit(1);
}

console.log(
  `✓ ${GATE_INPUTS.length} gate inputs are present, tracked and not ignored;\n` +
    "  package-lock.json agrees with all workspace manifests.",
);
