#!/usr/bin/env node
// op-index.mjs
//
// [ARCTOS-FULL-2026-08-31 · Wave 8h]
//
// THE FINDING THAT TRIGGERED THIS SCRIPT
//
// Twice in one day I drew the wrong answer from
// `docs/OFFENE-PUNKTE-REGISTER.md` to the simplest question one can ask of a
// register: WHICH ITEMS ARE OPEN?
//
//   * Once, because I took the last occurrence of a number for the newest
//     (the addenda are inserted at the top, so it is the first).
//   * And once, because that is not true either: the addendum at line 566
//     is dated 2026-09-03 and sits above addenda from 2026-09-09. The file
//     is NOT consistently sorted newest-first.
//
// Result: I reported five items to the owner as open (OP-175, 176, 177,
// 179, 180), four of which had long been fixed, and listed one (OP-173) as
// open that the lint ratchet has demonstrably covered since Wave 4b-5.
//
// The cause is not inattention, but that the answer had to be inferred from
// a SORTING RULE instead of being written down somewhere.
//
// WHAT THIS SCRIPT DOES
//
// For each number it derives the NEWEST entry — by the DATE of the addendum,
// on a tie by position (further up = newer) — and from that writes
// `docs/OFFENE-PUNKTE-INDEX.md`: one table, one row per number, with status
// and location. After that the question can be looked up instead of
// inferred.
//
// Without an argument it checks that the checked-in index matches the
// register — the same mechanism as for the generated API docs. An index that
// nobody keeps up to date is worse than none.
//
// Usage:
//   node scripts/op-index.mjs            check (exit 1 on deviation)
//   node scripts/op-index.mjs --write    rewrite the index

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { format as prettierFormat, resolveConfig } from "prettier";
import { resolve } from "node:path";

const ROOT = resolve(process.cwd());
const REGISTER = "docs/OFFENE-PUNKTE-REGISTER.md";
const INDEX = "docs/OFFENE-PUNKTE-INDEX.md";
const WRITE = process.argv.includes("--write");

const lines = readFileSync(resolve(ROOT, REGISTER), "utf8").split("\n");

/** Date of the section a line is in. "" for the main table. */
const section = [];
let date = "";
let title = "";
for (const z of lines) {
  const m = /^###\s+Nachtrag\s+(\d{4}-\d{2}-\d{2})\s*—?\s*(.*)$/.exec(z);
  if (m) {
    date = m[1];
    title = m[2].trim();
  }
  section.push({ date, title });
}

/** All table rows with an OP number. */
const entries = new Map(); // number -> best row
for (let i = 0; i < lines.length; i++) {
  const m = /^\|\s*(OP-\d{3})\s*\|(.*)$/.exec(lines[i]);
  if (!m) continue;
  const fields = m[2].split("|").map((x) => x.trim());
  while (fields.length && fields[fields.length - 1] === "") fields.pop();
  const candidate = {
    nr: m[1],
    line: i + 1,
    date: section[i].date,
    section: section[i].title,
    title: (fields[0] ?? "").replace(/\*\*/g, ""),
    status: (fields[fields.length - 1] ?? "").replace(/\*\*/g, ""),
  };
  const current = entries.get(m[1]);
  // Newer = later date; on a tie the row further UP (addenda are inserted at
  // the top). The main table (date "") loses against every addendum.
  const isNewer =
    !current ||
    candidate.date > current.date ||
    (candidate.date === current.date && candidate.line < current.line);
  if (isNewer) entries.set(m[1], candidate);
}

/**
 * Rough classification of the status. The raw text stays next to it.
 *
 * Only the START of the cell is read (120 characters). The register's
 * convention puts the verdict first and the reasoning after it — and in the
 * reasoning "offen" (open) sometimes appears in a different sense. Measured
 * on OP-175: "**behoben** (fixed) — … but the pack leaves four roles 'offen'
 * (open)." Read over the whole cell, that wrongly became "teilweise"
 * (partially).
 */
function classify(status) {
  const s = status.toLowerCase().slice(0, 120);
  if (!s) return "ohne Stand";
  if (/\boffen\b/.test(s) && /behoben|erledigt/.test(s)) return "teilweise";
  if (/\boffen\b/.test(s)) return "offen";
  if (/behoben|erledigt|geschlossen|bricht jetzt ab|verweigert jetzt/.test(s))
    return "behoben";
  if (/entscheidung|eigent[uü]mer|betreiber|anwaltlich|gesch[aä]fts/.test(s))
    return "Entscheidung";
  return "ohne Stand";
}

const all = [...entries.values()].sort((a, b) => a.nr.localeCompare(b.nr));
const groups = {
  offen: [],
  teilweise: [],
  Entscheidung: [],
  behoben: [],
  "ohne Stand": [],
};
for (const e of all) groups[classify(e.status)].push(e);

function shorten(t, n) {
  const oneLine = t.replace(/\s+/g, " ").trim();
  return oneLine.length > n ? oneLine.slice(0, n - 1) + "…" : oneLine;
}

const md = [];
md.push("# Offene Punkte — Index");
md.push("");
md.push(
  "**Erzeugt von `scripts/op-index.mjs`. Nicht von Hand ändern** — die eine",
);
md.push(
  "Zeile je Nummer wird aus `OFFENE-PUNKTE-REGISTER.md` abgeleitet: der Eintrag",
);
md.push(
  "mit dem **jüngsten Nachtragsdatum**, bei Gleichstand der weiter oben stehende.",
);
md.push("");
md.push(
  "Der Grund für diese Datei steht im Kopf des Skripts: die Frage „was ist noch",
);
md.push(
  "offen?" +
    '" war bisher nur über eine Sortierregel zu beantworten, und die Regel galt',
);
md.push(
  "nicht einmal durchgehend — ein Nachtrag vom 2026-09-03 steht über welchen vom",
);
md.push("2026-09-09. Zweimal an einem Tag kam so eine falsche Liste heraus.");
md.push("");
md.push(`Nummern: **${all.length}**`);
md.push("");
const order = ["offen", "teilweise", "Entscheidung", "ohne Stand", "behoben"];
for (const g of order) {
  const rows = groups[g];
  md.push(`## ${g} (${rows.length})`);
  md.push("");
  if (rows.length === 0) {
    md.push("_keine_");
    md.push("");
    continue;
  }
  md.push("| Nr | Titel | Stand laut Register | Nachtrag |");
  md.push("| --- | --- | --- | --- |");
  for (const e of rows) {
    md.push(
      `| ${e.nr} | ${shorten(e.title, 110)} | ${shorten(e.status, 90) || "—"} | ${e.date || "Haupttabelle"} |`,
    );
  }
  md.push("");
}

// [Wave 8h] The index is checked in and therefore falls under the format
// step from ci.yml. The same finding as OP-220 and OP-232: a generator that
// writes raw Markdown turns the format gate red without anything pointing to
// it. It therefore formats itself — and because the comparison below runs
// against the same formatted text, file and check cannot drift apart.
const cfg = (await resolveConfig(resolve(ROOT, INDEX))) ?? {};
const text = await prettierFormat(md.join("\n") + "\n", {
  ...cfg,
  filepath: INDEX,
  parser: "markdown",
});
const indexPath = resolve(ROOT, INDEX);

if (WRITE) {
  writeFileSync(indexPath, text);
  console.log(`Index written: ${INDEX}`);
  for (const g of order) console.log(`  ${g}: ${groups[g].length}`);
  process.exit(0);
}

if (!existsSync(indexPath)) {
  console.error(
    `✗ ${INDEX} is missing.\n  Create it with: node scripts/op-index.mjs --write`,
  );
  process.exit(1);
}

if (readFileSync(indexPath, "utf8") !== text) {
  console.error(
    `✗ ${INDEX} deviates from the register.\n` +
      "  Regenerate it and commit it along:\n" +
      "    node scripts/op-index.mjs --write\n" +
      "  An index that nobody keeps up to date is worse than none — it\n" +
      "  answers the question wrongly instead of not at all.",
  );
  process.exit(1);
}

console.log(`✓ ${INDEX} matches the register (${all.length} numbers).`);
for (const g of order) console.log(`  ${g}: ${groups[g].length}`);
