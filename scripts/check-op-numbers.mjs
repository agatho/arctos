#!/usr/bin/env node
// check-op-numbers.mjs
//
// [ARCTOS-FULL-2026-08-31 · Wave 8f]
//
// THE FINDING THAT TRIGGERED THIS SCRIPT
//
// Wave 8b assigned OP-218 and OP-219 in the log and in the source code, but
// did not enter them in the register. While writing the next addendum I
// assigned the same two numbers to two OTHER items. After that the comment in
// `hooks/use-module-config.tsx` said something different about OP-218 than
// the register — and both sounded right.
//
// The register is the authoritative list. A number that only appears in the
// log and in the code is invisible to the next writer; that is exactly how
// the collision came about.
//
// WHAT THIS SCRIPT CHECKS
//
//   1. Within ONE table, every OP number occurs at most once. Across tables a
//      repetition is allowed and intended: the addenda carry an item's status
//      forward ("fixed"), and that is exactly why they name it again. Two
//      rows in the SAME table, on the other hand, are always two items with
//      one name.
//   2. Every OP number that is REFERENCED anywhere in the repository (code,
//      logs, scripts, CI) exists in the register. A reference to a number
//      that does not exist is either a typo or — as here — an item only the
//      reference knows about.
//
// Both are cheap to check and catch the class.
//
// Usage:
//   node scripts/check-op-numbers.mjs

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(process.cwd());
const REGISTER = "docs/OFFENE-PUNKTE-REGISTER.md";

const register = readFileSync(resolve(ROOT, REGISTER), "utf8");

// ── 1. The assigned numbers, table by table ───────────────────────────────
//
// A table is a contiguous block of lines starting with `|`. A blank line or
// a heading in between ends it.
const assigned = new Set(); // all numbers ever assigned
const duplicates = []; // [number, line number of the repetition]

let inTable = new Map(); // number → first line number in this table
const lines = register.split("\n");
for (let i = 0; i < lines.length; i++) {
  const z = lines[i];
  if (!z.startsWith("|")) {
    inTable = new Map();
    continue;
  }
  const m = /^\|\s*(OP-\d{3})\s*\|/.exec(z);
  if (!m) continue;
  assigned.add(m[1]);
  if (inTable.has(m[1])) {
    duplicates.push([m[1], `line ${i + 1}, previously ${inTable.get(m[1])}`]);
  } else {
    inTable.set(m[1], i + 1);
  }
}

// ── 2. All references in the repository ───────────────────────────────────
function git(args) {
  return execFileSync("git", args, {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
}

const files = git(["ls-files"])
  .split("\n")
  .filter(Boolean)
  .filter((f) => /\.(ts|tsx|mjs|js|md|yml|yaml|sql|sh)$/.test(f))
  .filter((f) => f !== REGISTER);

const references = new Map(); // number → Set(file)
for (const f of files) {
  let text;
  try {
    text = readFileSync(resolve(ROOT, f), "utf8");
  } catch {
    continue;
  }
  for (const m of text.matchAll(/\bOP-(\d{3})\b/g)) {
    const nr = `OP-${m[1]}`;
    if (!references.has(nr)) references.set(nr, new Set());
    references.get(nr).add(f);
  }
}

const unknown = [...references.entries()]
  .filter(([nr]) => !assigned.has(nr))
  .sort();

// ── Output ────────────────────────────────────────────────────────────────
console.log(
  `OP numbers: ${assigned.size} in the register, ${references.size} referenced in the ` +
    `repository (${files.length} files read).`,
);

let errors = 0;

if (duplicates.length > 0) {
  errors += duplicates.length;
  console.error(
    `\n✗ ${duplicates.length} number(s) duplicated in the SAME table:`,
  );
  for (const [nr, where] of duplicates) console.error(`  ✗ ${nr} — ${where}`);
  console.error(
    "\n  Two rows with the same number are two items with one name.\n" +
      "  The older entry keeps the number; the newer one gets the\n" +
      "  next free one.",
  );
}

if (unknown.length > 0) {
  errors += unknown.length;
  console.error(
    `\n✗ ${unknown.length} number(s) are referenced but are not in the register:`,
  );
  for (const [nr, refFiles] of unknown) {
    const list = [...refFiles].sort().slice(0, 4);
    console.error(
      `  ✗ ${nr} — ${list.join(", ")}${refFiles.size > 4 ? ` (+${refFiles.size - 4})` : ""}`,
    );
  }
  console.error(
    "\n  A number that only appears in the log and in the code is invisible\n" +
      "  to the next writer — that is exactly how the collision\n" +
      `  OP-218/OP-219 came about. Enter it in ${REGISTER}.`,
  );
}

if (errors > 0) process.exit(1);

console.log("\n✓ No duplicate and no unknown OP number.");
