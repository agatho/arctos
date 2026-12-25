// [OP-462] The gate against raw SQL that names columns or tables that do not
// exist, tested against the defects it was written for: `d.dsr_type` on a
// `dsr` table whose column is `request_type`, and `FROM cve_alert`, a table
// no migration creates. Postgres rejects such a statement and the route
// answers 500 on every call.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";

const SCRIPT = path.resolve(
  __dirname,
  "../../../../scripts/audit-sql-columns.mjs",
);

interface Violation {
  kind: "relation" | "column" | "array";
  ref: string;
}

let root: string;

function write(rel: string, content: string) {
  const p = path.join(root, rel);
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, content);
}

function scan(): Violation[] {
  const out = execFileSync(
    process.execPath,
    [SCRIPT, "--json", "--root", root],
    {
      encoding: "utf8",
    },
  );
  return (JSON.parse(out) as { violations: Violation[] }).violations;
}

const ROUTE = "apps/web/src/app/api/v1/a/route.ts";

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), "sql-columns-"));
  write(
    "packages/db/src/schema/dsr.ts",
    `export const dsr = pgTable("dsr", {
  id: uuid("id").primaryKey(),
  requestType: varchar("request_type", { length: 20 }),
  deadline: timestamp("deadline"),
});`,
  );
  write(
    "packages/db/drizzle/0002_more.sql",
    `ALTER TABLE dsr ADD COLUMN IF NOT EXISTS closed_at timestamptz;
CREATE OR REPLACE VIEW v_dsr_open AS SELECT * FROM dsr;`,
  );
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("audit-sql-columns", () => {
  it("reports a qualified column the table does not have", () => {
    write(ROUTE, "const q = sql`SELECT d.dsr_type FROM dsr d`;");
    expect(scan()).toEqual([
      expect.objectContaining({ kind: "column", ref: "dsr.dsr_type" }),
    ]);
  });

  it("reports a table that neither schema nor migrations create", () => {
    write(ROUTE, "const q = sql`SELECT ca.id FROM cve_alert ca`;");
    expect(scan()).toEqual([
      expect.objectContaining({ kind: "relation", ref: "cve_alert" }),
    ]);
  });

  it("accepts columns added by a migration, views, CTEs and functions", () => {
    write(
      ROUTE,
      "const q = sql`WITH RECURSIVE tree(id) AS (SELECT d.id FROM dsr d) " +
        "SELECT d.closed_at, d.deadline, t.id, v.anything, extract(year FROM d.deadline) " +
        "FROM dsr d JOIN tree t ON t.id = d.id JOIN v_dsr_open v ON v.id = d.id " +
        "CROSS JOIN generate_series(1, 3) g " +
        "-- a comment: rows from discovered nodes\n" +
        "WHERE d.id IN (SELECT id FROM information_schema.tables)`;",
    );
    expect(scan()).toEqual([]);
  });

  it("[OP-468] checks bare columns in a single-table SELECT list", () => {
    write(
      ROUTE,
      [
        // `dsr_type` is not a column; expressions, literals and aliases are skipped.
        "const a = sql`SELECT id, dsr_type, deadline AS due, count(*) AS n, 'x' AS k FROM dsr WHERE id = ${id}`;",
        // Two relations: the list is not attributed to either.
        "const b = sql`SELECT anything FROM dsr d JOIN dsr e ON e.id = d.id`;",
      ].join("\n"),
    );
    expect(scan()).toEqual([
      expect.objectContaining({ kind: "column", ref: "dsr.dsr_type" }),
    ]);
  });

  it("[OP-465] checks unqualified columns in a single-table WHERE", () => {
    write(
      ROUTE,
      [
        // The OP-464 shape: a scalar subquery over one table.
        "const a = sql`SELECT (SELECT COUNT(*) FROM dsr WHERE deadline < now() AND due_date < now())`;",
        // Named arguments, nested subqueries and literals are not columns.
        "const b = sql`DELETE FROM dsr WHERE closed_at < now() - make_interval(days => ${n}) AND id IN (SELECT id FROM dsr WHERE request_type = 'x')`;",
      ].join("\n"),
    );
    expect(scan()).toEqual([
      expect.objectContaining({ kind: "column", ref: "dsr.due_date" }),
    ]);
  });

  it("[OP-463] reports a JavaScript array in ANY() and accepts pgArray", () => {
    write(
      ROUTE,
      [
        "const a = sql`SELECT 1 FROM dsr d WHERE d.request_type = ANY(${types})`;",
        'const b = sql`SELECT 1 FROM dsr d WHERE d.request_type = ANY(${pgArray(types, "text[]")})`;',
        "const c = sql`SELECT 1 FROM dsr d WHERE d.request_type = ANY(${dsr.requestType})`;",
        "// sql`… = ANY(${types})` in a comment is fine",
      ].join("\n"),
    );
    expect(scan()).toEqual([
      expect.objectContaining({ kind: "array", ref: "types" }),
    ]);
  });

  // [OP-538] `INSERT INTO risk (…, inherent_score, …) VALUES (…)` has no
  // FROM, and its column list is unqualified: the checks above skipped it,
  // and two ERM sync routes failed with 42703 on every call.
  it("[OP-538] checks the column list of an INSERT", () => {
    write(
      ROUTE,
      [
        "const a = sql`INSERT INTO dsr (id, request_type, dsr_type) VALUES (${id}, ${t}, ${x}) RETURNING id`;",
        'const b = sql`INSERT INTO "dsr" ("id", closed_at) VALUES (${id}, now())`;',
        // An interpolated column list is not a name: skipped.
        "const c = sql`INSERT INTO dsr (${cols}) VALUES (${vals})`;",
        // A view has no known columns: skipped.
        "const d = sql`INSERT INTO v_dsr_open (anything) VALUES (1)`;",
      ].join("\n"),
    );
    expect(scan()).toEqual([
      expect.objectContaining({ kind: "column", ref: "dsr.dsr_type" }),
    ]);
  });

  it("[OP-538] checks the targets of UPDATE … SET, not their values", () => {
    write(
      ROUTE,
      [
        "const a = sql`UPDATE dsr SET request_type = ${t}, deadline = COALESCE(${d}, deadline), dsr_status = 'x' WHERE id = ${id}`;",
        "const b = sql`UPDATE dsr d SET closed_at = now() FROM dsr x WHERE d.id = x.id`;",
        // The value side may hold anything: functions, strings with '=',
        // subqueries; and a tuple assignment is skipped.
        "const c = sql`UPDATE dsr SET request_type = 'a=b, c', (deadline, closed_at) = (now(), now()) RETURNING id`;",
        "const e = sql`UPDATE dsr SET deadline = (SELECT max(deadline) FROM dsr), request_type = upper(${t})`;",
      ].join("\n"),
    );
    expect(scan()).toEqual([
      expect.objectContaining({ kind: "column", ref: "dsr.dsr_status" }),
    ]);
  });

  it("ignores test files", () => {
    write(ROUTE, "const q = sql`SELECT 1`;");
    write(
      "apps/web/src/app/api/v1/a/route.test.ts",
      "const q = sql`SELECT d.nope FROM dsr d`;",
    );
    expect(scan()).toEqual([]);
  });
});
