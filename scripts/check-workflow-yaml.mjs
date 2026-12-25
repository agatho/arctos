#!/usr/bin/env node
// check-workflow-yaml.mjs
//
// [ARCTOS-FULL-2026-08-31 · Wave 8i]
//
// THE FINDING THAT TRIGGERED THIS SCRIPT
//
// In `.github/workflows/ci.yml` I gave a step an `env:` that already had
// one — two `env:` keys in the same mapping. After that GitHub reported only
// this for EVERY run:
//
//   This run likely failed because of a workflow file issue.
//
// As a result the entire CI workflow did not start at all for three commits,
// and the pull request overview still showed green checks — those of the
// other, independent workflows.
//
// I had checked it. With `yaml.safe_load`. And that is exactly the point:
// the YAML specification forbids duplicate keys, but most loaders — PyYAML as
// well as `js-yaml` by default — silently accept them and keep the last one.
// My check COULD not find the error. It was green because it was blind.
//
// WHAT THIS SCRIPT CHECKS
//
// Every file under `.github/workflows/` is read with a loader that aborts on
// duplicate keys. In addition, the two form errors that GitHub likewise only
// acknowledges with "workflow file issue": a job without `steps`, and a step
// without `uses` and without `run`.
//
// Usage: node scripts/check-workflow-yaml.mjs

import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { load, CORE_SCHEMA } from "js-yaml";

const DIR = resolve(process.cwd(), ".github/workflows");
const findings = [];
let checked = 0;

for (const file of readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f))) {
  const path = join(DIR, file);
  let doc;
  try {
    // `json: false` is the default and does NOT allow duplicate keys —
    // js-yaml throws then. That is exactly what is wanted here.
    doc = load(readFileSync(path, "utf8"), {
      filename: file,
      schema: CORE_SCHEMA,
      json: false,
    });
  } catch (e) {
    findings.push(`${file}: ${String(e.message).split("\n")[0]}`);
    continue;
  }
  checked++;

  const jobs = doc?.jobs;
  if (!jobs || typeof jobs !== "object") {
    findings.push(`${file}: no \`jobs\` block.`);
    continue;
  }
  for (const [name, job] of Object.entries(jobs)) {
    // [OP-305] A key that is written but left empty -- `env:` with nothing
    // under it, after its last entry was moved elsewhere -- parses as null.
    // js-yaml accepts it, this script accepted it, and GitHub refuses the
    // whole file: the run is created, ends in the same second, carries ZERO
    // jobs and has no log to read. Found exactly that way on 2026-10-09, run
    // 37971368685, after the last entry of a job's `env:` block moved into a
    // step.
    for (const key of ["env", "with", "defaults", "services", "strategy"]) {
      if (key in (job ?? {}) && (job[key] === null || job[key] === undefined)) {
        findings.push(
          `${file} · job "${name}": \`${key}:\` is present but empty — ` +
            "remove the key or give it an entry.",
        );
      }
    }
    // [OP-305] A service container that publishes a FIXED host port makes its
    // job unable to share the machine. Two such jobs cannot run at the same
    // time -- the second container fails to bind -- and on a runner that only
    // ever runs one job at a time that is invisible, because nothing is ever
    // concurrent. It surfaces the day a second runner is added, as a flake
    // with no obvious cause.
    //
    // `ports: - 5432` (no host side) lets the runner pick a free port and
    // publishes it as `job.services.<id>.ports['5432']`. Nothing in this
    // repository needs the host side pinned.
    for (const [svc, cfg] of Object.entries(job?.services ?? {})) {
      for (const port of cfg?.ports ?? []) {
        const text = String(port);
        if (/^[0-9]+:[0-9]+$/.test(text)) {
          findings.push(
            `${file} · job "${name}", service "${svc}": fixed host port ` +
              `\`${text}\` — publish \`${text.split(":")[1]}\` alone and read ` +
              `the assigned port from \`job.services.${svc}.ports\`.`,
          );
        }
      }
    }
    if (job?.uses) continue; // reusable workflow, has no steps
    if (!Array.isArray(job?.steps)) {
      findings.push(`${file} · job "${name}": no \`steps\` field.`);
      continue;
    }
    job.steps.forEach((s, i) => {
      for (const key of ["env", "with"]) {
        if (key in (s ?? {}) && (s[key] === null || s[key] === undefined)) {
          findings.push(
            `${file} · job "${name}", step ${i + 1}` +
              (s?.name ? ` ("${s.name}")` : "") +
              `: \`${key}:\` is present but empty.`,
          );
        }
      }
      if (!s || (!s.uses && !s.run)) {
        findings.push(
          `${file} · job "${name}", step ${i + 1}` +
            (s?.name ? ` ("${s.name}")` : "") +
            ": neither `uses` nor `run`.",
        );
      }
    });
  }
}

console.log(`Workflow files checked: ${checked}.`);

if (findings.length > 0) {
  console.error(`\n✗ ${findings.length} finding(s):\n`);
  for (const b of findings) console.error(`  ✗ ${b}`);
  console.error(
    "\n  GitHub acknowledges all three cases with the same line:\n" +
      '    "This run likely failed because of a workflow file issue."\n' +
      "  The workflow then does NOT START AT ALL — and the pull request\n" +
      "  overview still looks partly green, because the other workflows\n" +
      "  know nothing about it.\n" +
      "  A `yaml.safe_load` does not find the first case: duplicate keys\n" +
      "  are forbidden by the specification, but most loaders silently\n" +
      "  accept them.",
  );
  process.exit(1);
}

console.log(
  "\n✓ No duplicate keys, every job has steps, every step has `uses` or `run`." +
    "\n✓ No service container pins a host port, and no key is written and left empty.",
);
