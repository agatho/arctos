#!/usr/bin/env node
// check-workflow-script-deps.mjs
//
// [ARCTOS-FULL-2026-08-31 · Wave 8g]
//
// THE FINDING THAT TRIGGERED THIS SCRIPT
//
// The `i18n-parity` job in `.github/workflows/i18n-coverage.yml` installed no
// dependencies — for a long time it needed none. In Wave 8c
// `scripts/audit-i18n-coverage.mjs` got a `prettier` import (OP-220, so that
// the checked-in report does not turn the format gate red). From then on the
// job ended with `ERR_MODULE_NOT_FOUND` before anything had been checked —
// and the step below it, which checks for key loss, never ran.
//
// The change was right locally and wrong in the job, and nothing connected
// the two. That is exactly what this script checks.
//
// WHAT IT CHECKS
//
// For every job in `.github/workflows/*.yml`:
//   1. Does the job install dependencies (`npm ci` / `npm install`)?
//   2. Which scripts from `scripts/` does it call?
//   3. If NO to (1): does one of these scripts import anything other than
//      `node:` modules and relative paths? Then the job fails in CI as soon as
//      it runs — here it shows up one stage earlier.
//
// Deliberately coarse: it reads the import lines, not the module graph. A
// script that imports another repository script which in turn pulls in a
// package slips through this net. That is named, not claimed — and the class
// it catches is the one that actually occurred.
//
// Usage: node scripts/check-workflow-script-deps.mjs

import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(process.cwd());
const WF_DIR = join(ROOT, ".github/workflows");

/** Imported specifiers of an .mjs/.js file, roughly from the source text. */
function importsOf(file) {
  const text = readFileSync(file, "utf8");
  const specs = new Set();
  for (const m of text.matchAll(/^\s*import\s[^"']*from\s*["']([^"']+)["']/gm))
    specs.add(m[1]);
  for (const m of text.matchAll(/^\s*import\s*["']([^"']+)["']/gm))
    specs.add(m[1]);
  for (const m of text.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g))
    specs.add(m[1]);
  for (const m of text.matchAll(/\brequire\(\s*["']([^"']+)["']\s*\)/g))
    specs.add(m[1]);
  return [...specs];
}

const isBuiltIn = (spec) =>
  spec.startsWith("node:") ||
  spec.startsWith(".") ||
  spec.startsWith("/") ||
  spec.startsWith("#");

/**
 * Job blocks from a workflow file, without a YAML parser: the indentation
 * carries the structure. `jobs:` at column 0, job names at 2, everything
 * below belongs to the job.
 */
function jobs(text) {
  const lines = text.split("\n");
  const start = lines.findIndex((z) => /^jobs:\s*$/.test(z));
  if (start === -1) return [];
  const found = [];
  let current = null;
  for (let i = start + 1; i < lines.length; i++) {
    const z = lines[i];
    if (/^\S/.test(z) && z.trim() !== "") break; // end of jobs:
    const m = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(z);
    if (m) {
      if (current) found.push(current);
      current = { name: m[1], lines: [] };
      continue;
    }
    if (current) current.lines.push(z);
  }
  if (current) found.push(current);
  return found;
}

const findings = [];
let checked = 0;

for (const file of readdirSync(WF_DIR).filter((f) => /\.ya?ml$/.test(f))) {
  const text = readFileSync(join(WF_DIR, file), "utf8");
  for (const job of jobs(text)) {
    const body = job.lines.join("\n");
    // Comment lines do not count as an installation.
    const withoutComments = body.replace(/^\s*#.*$/gm, "");
    const installs =
      /\bnpm\s+(ci|install|i)\b/.test(withoutComments) ||
      /\bpnpm\s+(install|i)\b/.test(withoutComments) ||
      /\byarn\s+install\b/.test(withoutComments) ||
      // [OP-319] The install moved into a composite action, so the literal
      // `npm ci` no longer appears in the job body. Ten jobs install through
      // that action; without this clause every one of them looks like a job
      // that installs nothing, and the gate reports a gap that is not there.
      withoutComments.includes("./.github/actions/install-deps");

    const scripts = new Set();
    for (const m of withoutComments.matchAll(
      /\b(?:node|npx tsx|tsx)\s+(scripts\/[\w.-]+\.(?:mjs|js|ts))/g,
    ))
      scripts.add(m[1]);

    if (scripts.size === 0) continue;
    checked++;
    if (installs) continue;

    for (const rel of scripts) {
      const path = join(ROOT, rel);
      if (!existsSync(path)) {
        findings.push(
          `${file} · job "${job.name}" calls ${rel} — the file does not exist.`,
        );
        continue;
      }
      const external = importsOf(path).filter((s) => !isBuiltIn(s));
      if (external.length > 0) {
        findings.push(
          `${file} · job "${job.name}" installs nothing but calls ${rel},\n` +
            `      and that imports: ${external.join(", ")}.\n` +
            "      Either the job installs (`npm ci --ignore-scripts`),\n" +
            "      or the script manages without packages. Silently cutting\n" +
            "      back the script is the worse answer — it withdraws a\n" +
            "      capability instead of closing the gap.",
        );
      }
    }
  }
}

console.log(`Workflow scripts: ${checked} job(s) call scripts from scripts/.`);

if (findings.length > 0) {
  console.error(
    `\n✗ ${findings.length} job(s) call a script that cannot run there:\n`,
  );
  for (const b of findings) console.error(`  ✗ ${b}`);
  console.error(
    "\n  A job that dies on a missing module has checked NOTHING —\n" +
      "  and the steps below it do not even run. That is exactly how the\n" +
      "  key-loss check from Wave 8c never got to run.",
  );
  process.exit(1);
}

console.log(
  "\n✓ Every script called manages in its job without missing packages.",
);
