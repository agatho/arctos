// [OP-535] Every module key that SQL writes into module_definition must be a
// key of MODULE_KEYS. A row outside that list is shown on the modules admin
// screen with a switch, and the switch fails: PUT
// /api/v1/organizations/:id/modules/:key rejects keys outside MODULE_KEYS.
// 'identity' (0032) was such a row until 0536 removed it.
//
// Migrations may insert a key that a later migration deletes again. Seed
// files run after all migrations, so a key they insert is never removed.
// No database needed: the SQL is read as text.

import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { MODULE_KEYS } from "@grc/shared";

const DB_ROOT = join(__dirname, "..", "..");
const MIGRATIONS = join(DB_ROOT, "drizzle");
const SEEDS = join(DB_ROOT, "sql");

/** SQL text with comments and string contents blanked, positions preserved. */
function maskSql(sql: string): string {
  let out = "";
  let i = 0;
  while (i < sql.length) {
    if (sql.startsWith("--", i)) {
      const end = sql.indexOf("\n", i);
      const stop = end === -1 ? sql.length : end;
      out += " ".repeat(stop - i);
      i = stop;
    } else if (sql[i] === "'") {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === "'" && sql[j + 1] === "'") j += 2;
        else if (sql[j] === "'") break;
        else j++;
      }
      out += "'" + " ".repeat(Math.max(0, j - i - 1)) + "'";
      i = j + 1;
    } else {
      out += sql[i];
      i++;
    }
  }
  return out;
}

/** The first string literal of every VALUES tuple of each module_definition insert. */
function insertedModuleKeys(sql: string): string[] {
  const masked = maskSql(sql);
  const keys: string[] = [];
  const insert = /INSERT\s+INTO\s+"?module_definition"?\s*\(/gi;
  let m: RegExpExecArray | null;
  while ((m = insert.exec(masked)) !== null) {
    const end = masked.indexOf(";", m.index);
    const stop = end === -1 ? masked.length : end;
    const values = masked.slice(m.index, stop).search(/\bVALUES\b/i);
    if (values === -1) continue;
    let depth = 0;
    let wantKey = false;
    for (let i = m.index + values; i < stop; i++) {
      const c = masked[i];
      if (c === "(") {
        depth++;
        if (depth === 1) wantKey = true;
      } else if (c === ")") {
        depth--;
      } else if (c === "'" && wantKey && depth === 1) {
        const close = masked.indexOf("'", i + 1);
        keys.push(sql.slice(i + 1, close));
        wantKey = false;
        i = close;
      }
    }
  }
  return keys;
}

/** Keys removed by `DELETE FROM module_definition WHERE module_key = '...'`. */
function deletedModuleKeys(sql: string): string[] {
  const del =
    /DELETE\s+FROM\s+"?module_definition"?\s+WHERE\s+"?module_key"?\s*=\s*'([^']+)'/gi;
  return [...sql.matchAll(del)].map((d) => d[1]!);
}

function sqlFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .map((f) => join(dir, f));
}

describe("insertedModuleKeys", () => {
  it("reads the first literal of every tuple, ignoring comments and strings", () => {
    const sql = `-- INSERT INTO module_definition (module_key) VALUES ('comment');
      INSERT INTO module_definition (module_key, display_name_de, nav_order)
      VALUES ('erm', 'Risiko (ERM); ''quoted''', 10),
             ('isms', 'Informationssicherheit', 20)
      ON CONFLICT (module_key) DO NOTHING;
      INSERT INTO "module_definition" ("module_key") VALUES ('bpm');`;
    expect(insertedModuleKeys(sql)).toEqual(["erm", "isms", "bpm"]);
  });

  it("finds keys removed by a later delete", () => {
    expect(
      deletedModuleKeys(
        "DELETE FROM module_definition WHERE module_key = 'identity';",
      ),
    ).toEqual(["identity"]);
  });
});

describe("module_definition keys written by SQL", () => {
  const known = new Set<string>(MODULE_KEYS);

  it("migrations leave no key outside MODULE_KEYS", () => {
    const inserted = new Set<string>();
    const deleted = new Set<string>();
    for (const file of sqlFiles(MIGRATIONS)) {
      const sql = readFileSync(file, "utf8");
      for (const k of insertedModuleKeys(sql)) inserted.add(k);
      for (const k of deletedModuleKeys(sql)) deleted.add(k);
    }
    expect(inserted.size).toBeGreaterThan(0);
    const orphans = [...inserted].filter(
      (k) => !deleted.has(k) && !known.has(k),
    );
    expect(orphans).toEqual([]);
  });

  it("seed files insert no key outside MODULE_KEYS", () => {
    const orphans: string[] = [];
    let total = 0;
    for (const file of sqlFiles(SEEDS)) {
      for (const k of insertedModuleKeys(readFileSync(file, "utf8"))) {
        total++;
        if (!known.has(k)) orphans.push(`${k} (${file.split(/[\\/]/).pop()})`);
      }
    }
    expect(total).toBeGreaterThan(0);
    expect(orphans).toEqual([]);
  });

  it("the identity row of 0032 is removed by a migration", () => {
    const deleted = sqlFiles(MIGRATIONS).flatMap((f) =>
      deletedModuleKeys(readFileSync(f, "utf8")),
    );
    expect(deleted).toContain("identity");
  });
});
