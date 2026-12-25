// [Wave 5b · OP-051] The test that migration 0439 promised.
//
// `packages/db/drizzle/0439_work_item_type_catalog_gaps.sql:38-40` says:
//
//   `packages/db/tests/unit/work-item-type-registry.test.ts` holds the
//   cross-check permanently: a new `typeKey` in the code without a catalogue
//   entry turns the test red instead of producing a 500 later.
//
// The file did not exist (`find` empty, E2E-TRIAGE-3 §6 / -4 §9). The
// migration thereby cited evidence for something that did not exist — and
// the defect it fixed (five routes wrote `work_item` rows with a `type_key`
// the catalogue did not know) could come back at any time.
//
// The test needs no database: both sides live in the repository. The
// catalogue side is the `INSERT INTO work_item_type` statements of the
// migrations, the code side is the `typeKey: "…"` literals in the routes.

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "fs";
import { join, resolve } from "path";

const REPO = resolve(__dirname, "..", "..", "..", "..");
const DRIZZLE = join(REPO, "packages", "db", "drizzle");

// ── Catalogue side: which type_key do the migrations create? ─────────

/**
 * Reads the first column of every VALUES tuple from all
 * `INSERT INTO work_item_type` statements.
 *
 * Deliberately over all migrations and not just 0439: the catalogue is
 * built from 0005, 0301, 0310, 0369 and 0439 together.
 */
function catalogueKeys(): Set<string> {
  const keys = new Set<string>();
  for (const file of readdirSync(DRIZZLE).filter((f) => f.endsWith(".sql"))) {
    const sql = readFileSync(join(DRIZZLE, file), "utf8");
    if (!/INSERT\s+INTO\s+work_item_type/i.test(sql)) continue;
    // Every statement from `INSERT INTO work_item_type` up to the semicolon.
    // Strip comment lines FIRST, only then split at the semicolon: 0439
    // contains a `;` in an explanatory comment in the middle of the statement
    // ("… table audit_finding); this one hangs off …"). Splitting first cuts
    // the statement off there and reads five keys fewer — the test would
    // have been green because it found nothing.
    const stripped = sql
      .split("\n")
      .filter((l) => !l.trim().startsWith("--"))
      .join("\n");
    const statements = stripped
      .split(/INSERT\s+INTO\s+work_item_type/i)
      .slice(1);
    for (const code of statements) {
      const body = code.split(";")[0] ?? "";
      const values = body.slice(body.search(/VALUES/i));
      for (const m of values.matchAll(/\(\s*'([a-z0-9_]+)'\s*,/g)) {
        if (m[1]) keys.add(m[1]);
      }
    }
  }
  return keys;
}

// ── Code side: which type_key do the routes write? ───────────────────

function walk(dir: string, acc: string[] = []): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return acc;
  }
  for (const name of entries) {
    if (name === "node_modules" || name === "coverage" || name === ".next")
      continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, acc);
    else if (name.endsWith(".ts") || name.endsWith(".tsx")) acc.push(p);
  }
  return acc;
}

/**
 * `typeKey: "<key>"` in the Drizzle insert object. Only string literals —
 * this test cannot resolve a variable, and that is exactly why a literal is
 * the right way to write it at this point.
 */
function typeKeysUsedInCode(): Map<string, string[]> {
  const used = new Map<string, string[]>();
  for (const root of [
    join(REPO, "apps", "web", "src"),
    join(REPO, "apps", "worker", "src"),
  ]) {
    for (const file of walk(root)) {
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(/typeKey:\s*"([a-z0-9_]+)"/g)) {
        const key = m[1];
        if (!key) continue;
        const rel = file.slice(REPO.length + 1).replace(/\\/g, "/");
        used.set(key, [...(used.get(key) ?? []), rel]);
      }
    }
  }
  return used;
}

describe("work_item_type: catalogue and code agree (OP-051, migration 0439)", () => {
  const catalogue = catalogueKeys();
  const used = typeKeysUsedInCode();

  it("reads catalogue entries from the migrations at all", () => {
    // Without this safeguard a broken pattern would yield an empty set and
    // the test would pass green without checking anything.
    expect(catalogue.size).toBeGreaterThanOrEqual(20);
    // The four that 0439 added, plus two old ones as a sample.
    for (const key of [
      "data_breach",
      "dsr",
      "ropa_entry",
      "tia",
      "risk",
      "management_review_action",
    ]) {
      expect(catalogue.has(key), `catalogue entry '${key}' missing`).toBe(true);
    }
  });

  it("finds typeKey literals in the application code at all", () => {
    expect(used.size).toBeGreaterThanOrEqual(10);
  });

  it("every typeKey written in code is registered in the catalogue", () => {
    const missing = [...used.entries()]
      .filter(([key]) => !catalogue.has(key))
      .map(([key, files]) => `${key} (${files.join(", ")})`);
    expect(
      missing,
      "These typeKeys are written to work_item but created in work_item_type " +
        "by no migration. A row with an unknown type_key runs into a " +
        "foreign-key or display error depending on the route — exactly the " +
        "defect from 0439.",
    ).toEqual([]);
  });

  it("the check would also report a missing entry", () => {
    // Negative control. Eight gates were found in this audit that could not
    // trigger; a test that only shows the good direction does not prove that
    // it recognises the bad one.
    const invented = "this_type_does_not_exist";
    expect(catalogue.has(invented)).toBe(false);
    const missing = [invented].filter((k) => !catalogue.has(k));
    expect(missing).toEqual([invented]);
  });
});
