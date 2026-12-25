#!/usr/bin/env node
// ============================================================================
// [ARCTOS-FULL-2026-08-31 · OP-253] No apt access without disabled
// third-party sources
// ============================================================================
//
// The ubuntu-latest image ships package sources this project does not
// need — Google Chrome first and foremost. If their index is being rotated
// at that moment, `apt-get update` exits with 100 (`Hash Sum mismatch`), and
// under `set -e` the job is dead before a test runs. On 2026-09-09 that cost
// three of four attempts in run 34382535195.
//
// The remedy is the action `.github/actions/apt-no-third-party-sources`. It had to
// be added in three places — and three places are a class. This check records
// that every JOB that uses `apt-get` calls it beforehand.
//
// `npx playwright install --with-deps` counts too: the switch calls
// `apt-get install` internally, and that is exactly where the E2E job died
// twice on 2026-09-09.
// ============================================================================

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const WORKFLOW_DIR = ".github/workflows";
const ACTION = ".github/actions/apt-no-third-party-sources/action.yml";
const ACTION_CALL = "./.github/actions/apt-no-third-party-sources";

// What counts as apt access. `apt-get update` alone is not enough as a
// pattern: the job also dies at `install` if the indexes could not be
// fetched beforehand.
const APT_PATTERNS = [
  /\bapt-get\b/,
  /\bapt\s+install\b/,
  /playwright\s+install\b[^\n]*--with-deps/,
];

/** A job's lines in order, with line number. */
function jobLines(text) {
  const lines = text.split("\n");
  const jobs = new Map();
  let job = null;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (m) {
      job = m[1];
      jobs.set(job, []);
      continue;
    }
    if (job) jobs.get(job).push({ line: i + 1, text: lines[i] });
  }
  return jobs;
}

const findings = [];
let jobsWithApt = 0;

// [OP-092 class] Without the action this check is pointless — and without
// this block it would be green, because then simply no job calls it.
if (!existsSync(ACTION)) {
  console.error(
    `\n✗ ${ACTION} is missing — without it no job can meet the requirement.\n`,
  );
  process.exit(1);
}

for (const file of readdirSync(WORKFLOW_DIR).filter((f) =>
  /\.ya?ml$/.test(f),
)) {
  const path = join(WORKFLOW_DIR, file);
  for (const [job, lines] of jobLines(readFileSync(path, "utf8"))) {
    const aptLines = lines.filter((z) =>
      APT_PATTERNS.some((re) => re.test(z.text)),
    );
    if (aptLines.length === 0) continue;
    jobsWithApt++;

    const calls = lines.filter((z) => z.text.includes(ACTION_CALL));
    if (calls.length === 0) {
      findings.push(
        `${path}: job \`${job}\` uses apt (line ${aptLines[0].line}) but does not call ` +
          `\`${ACTION_CALL}\`. Without it the job dies at the Google Chrome mirror ` +
          `of the runner image before a test runs (OP-253).`,
      );
      continue;
    }

    // Every apt location needs a call BEFORE it.
    const first = calls[0].line;
    for (const st of aptLines) {
      if (st.line < first) {
        findings.push(
          `${path}: job \`${job}\` uses apt in line ${st.line} but calls ` +
            `\`${ACTION_CALL}\` only in line ${first} — too late (OP-253).`,
        );
      }
    }
  }
}

console.log(`apt sources: ${jobsWithApt} job(s) access apt.`);
if (findings.length > 0) {
  console.error("\n✗ apt access without disabled third-party sources:\n");
  for (const b of findings) console.error(`  - ${b}`);
  console.error("");
  process.exit(1);
}
console.log(`\n✓ Every apt access disables the third-party sources first.`);
