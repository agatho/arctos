#!/usr/bin/env node
// i18n-key-inventory.mjs
//
// [ARCTOS-FULL-2026-08-31 · Wave 8c]
//
// THE FINDING THAT TRIGGERED THIS SCRIPT
//
// While adding new translations in Wave 8b, 24 existing
// `esgAdvanced.materiality.*` keys were overwritten in BOTH languages. No
// check saw it, and that is no coincidence:
//
//   * `audit-i18n-coverage.mjs` compares DE against EN. A SYMMETRIC deletion
//     is invisible there by construction — both sides stay congruent.
//   * `audit-i18n-usage.mjs --max-unused` counts keys WITHOUT a static call
//     site. If an unused key disappears, that number FALLS. The check
//     becomes greener as a result, not redder.
//
// A vanished key is therefore the only change to the catalogue that no
// existing check can report — and at the same time the only one that is
// immediately visible: the user sees the raw key.
//
// WHAT THIS SCRIPT CHECKS
//
// It keeps a checked-in inventory (`.i18n-keys-ratchet.json`) with the
// number of keys per namespace and language. `--check` reports every
// namespace whose number has FALLEN. It may grow freely — new translations
// are the goal, not the problem.
//
// A reduction is not forbidden, but it has to be justified:
//   node scripts/i18n-key-inventory.mjs --update --reason "why this is the case now"
// The reason lands in `_history` and stays there.
//
// Usage:
//   node scripts/i18n-key-inventory.mjs            show inventory
//   node scripts/i18n-key-inventory.mjs --check    check (exit 1 on loss)
//   node scripts/i18n-key-inventory.mjs --update --reason "…"

import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname.replace(
  /^\/([A-Za-z]:)/,
  "$1",
);
// [OP-341] Every locale directory, not a fixed pair. The baseline records
// one count per namespace AND language, so a new language simply adds rows:
// `--check` only reports counts that FELL, and a row the baseline has never
// seen cannot have fallen. A language added without touching this file would
// therefore be inventoried but not yet protected, which is the right order --
// the protection starts at the first `--update`.
const MSG_DIR = join(ROOT, "apps/web/messages");
const LANGS = readdirSync(MSG_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
const BASELINE = join(ROOT, ".i18n-keys-ratchet.json");

const argv = process.argv.slice(2);
const CHECK = argv.includes("--check");
const UPDATE = argv.includes("--update");
const reasonIdx = argv.indexOf("--reason");
const REASON = reasonIdx !== -1 ? (argv[reasonIdx + 1] ?? "").trim() : "";

/** Leaf keys of a message tree, in dot notation. */
function leaves(obj, prefix = "", acc = []) {
  for (const [k, v] of Object.entries(obj ?? {})) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) leaves(v, full, acc);
    else acc.push(full);
  }
  return acc;
}

function measure() {
  /** @type {Record<string, Record<string, number>>} */
  const inventory = {};
  for (const lang of LANGS) {
    const dir = join(MSG_DIR, lang);
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
      const ns = file.replace(/\.json$/, "");
      let tree;
      try {
        tree = JSON.parse(readFileSync(join(dir, file), "utf8"));
      } catch (e) {
        console.error(`✗ ${lang}/${file} is not valid JSON: ${e.message}`);
        process.exit(1);
      }
      (inventory[ns] ??= {})[lang] = leaves(tree).length;
    }
  }
  return inventory;
}

function loadBaseline() {
  if (!existsSync(BASELINE)) return null;
  return JSON.parse(readFileSync(BASELINE, "utf8"));
}

const inventory = measure();
const total = Object.values(inventory).reduce(
  (s, perLang) => s + (perLang.de ?? 0) + (perLang.en ?? 0),
  0,
);
const nsCount = Object.keys(inventory).length;

if (UPDATE) {
  const previous = loadBaseline();
  const losses = [];
  if (previous) {
    for (const [ns, perLang] of Object.entries(previous.namespaces ?? {})) {
      for (const lang of LANGS) {
        const before = perLang[lang] ?? 0;
        const now = inventory[ns]?.[lang] ?? 0;
        if (now < before) losses.push(`${ns}/${lang}: ${before} → ${now}`);
      }
    }
  }
  if (losses.length > 0 && !REASON) {
    console.error(
      `✗ ${losses.length} namespace(s) lose keys:\n` +
        losses.map((v) => `    ${v}`).join("\n") +
        "\n\n  A lowering needs a justification in the file:\n" +
        '    node scripts/i18n-key-inventory.mjs --update --reason "why"\n' +
        "  The usual way is not the lowering but the finding:\n" +
        "  a vanished key is shown to the user as a raw key.",
    );
    process.exit(1);
  }
  const history = previous?._history ?? [];
  if (losses.length > 0) {
    history.push({
      date: new Date().toISOString().slice(0, 10),
      reason: REASON,
      losses,
    });
  }
  writeFileSync(
    BASELINE,
    JSON.stringify(
      {
        _comment:
          "Inventory of the i18n keys per namespace and language. Checked by " +
          "scripts/i18n-key-inventory.mjs. Growth is free; every lowering " +
          "requires --reason and is recorded in _history. Reason: a " +
          "symmetric deletion in DE AND EN is invisible to " +
          "audit-i18n-coverage.mjs and even lowers --max-unused.",
        _updatedAt: new Date().toISOString().slice(0, 10),
        _history: history,
        namespaces: inventory,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    `Inventory written: ${BASELINE}\n` +
      `  ${nsCount} namespaces, ${total} keys (${LANGS.join(" + ")}).`,
  );
  process.exit(0);
}

const previous = loadBaseline();

if (!previous) {
  console.error(
    `✗ No inventory at ${BASELINE}.\n` +
      "  Create it with: node scripts/i18n-key-inventory.mjs --update\n" +
      "  A check without input is either permanently red or permanently\n" +
      "  green. Both are worse than no check.",
  );
  process.exit(1);
}

const losses = [];
const vanished = [];
for (const [ns, perLang] of Object.entries(previous.namespaces ?? {})) {
  if (!inventory[ns]) {
    vanished.push(ns);
    continue;
  }
  for (const lang of LANGS) {
    const before = perLang[lang] ?? 0;
    const now = inventory[ns][lang] ?? 0;
    if (now < before)
      losses.push(
        `${ns}/${lang}: ${now} < inventory ${before} (−${before - now})`,
      );
  }
}

console.log(
  `i18n inventory: ${nsCount} namespaces, ${total} keys (${LANGS.join(" + ")}).`,
);

if (vanished.length > 0 || losses.length > 0) {
  console.error(
    `\n✗ Key loss in the catalogue (${vanished.length + losses.length}):`,
  );
  for (const ns of vanished)
    console.error(`  ✗ Namespace ${ns} no longer exists.`);
  for (const v of losses) console.error(`  ✗ ${v}`);
  console.error(
    "\n  A vanished key is shown to the user as a RAW KEY. The DE/EN\n" +
      "  comparison is blind to a symmetric deletion (measured: exit 0), and\n" +
      "  --max-unused only fires by chance — if the key was unused, the\n" +
      "  number FALLS and the check gets greener. That is exactly how the\n" +
      "  loss in Wave 8b went unnoticed.\n" +
      "  Restore it — or, if the deletion is intended:\n" +
      '    node scripts/i18n-key-inventory.mjs --update --reason "why"',
  );
  if (CHECK) process.exit(1);
} else {
  console.log("\n✓ No key loss against the inventory.");
}
