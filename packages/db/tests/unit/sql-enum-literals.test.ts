// [OP-457] The gate against enum literals in raw SQL, tested against the
// defect it was written for: `f.status NOT IN ('closed', 'cancelled')` on a
// `finding_status` column without `cancelled` made Postgres reject the whole
// statement, and four routes answered 500 on every call.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";

const SCRIPT = path.resolve(
  __dirname,
  "../../../../scripts/audit-sql-enum-literals.mjs",
);

interface Violation {
  file: string;
  column: string;
  literal: string;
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
    { encoding: "utf8" },
  );
  return (JSON.parse(out) as { violations: Violation[] }).violations;
}

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), "sql-enum-"));
  write(
    "packages/db/src/schema/finding.ts",
    `export const findingStatusEnum = pgEnum("finding_status", [
  "identified",
  "closed", // a comment must not end the list
]);
export const finding = pgTable("finding", {
  status: findingStatusEnum("status"),
});
export const exitPlan = pgTable("vendor_exit_plan", {
  status: varchar("status"),
});`,
  );
  write(
    "packages/db/drizzle/0002_more.sql",
    "ALTER TYPE finding_status ADD VALUE IF NOT EXISTS 'verified';",
  );
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("audit-sql-enum-literals", () => {
  it("reports a value the enum does not have", () => {
    write(
      "apps/web/src/app/api/v1/a/route.ts",
      "const q = sql`SELECT 1 FROM finding f WHERE f.status NOT IN ('closed', 'cancelled')`;",
    );
    const v = scan();
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({
      column: "finding.status",
      literal: "cancelled",
    });
  });

  it("accepts values added by a migration", () => {
    write(
      "apps/web/src/app/api/v1/a/route.ts",
      "const q = sql`SELECT 1 FROM finding WHERE status = 'verified'`;",
    );
    expect(scan()).toHaveLength(0);
  });

  it("resolves an unqualified column to its subquery's own table", () => {
    // `vendor_exit_plan.status` is free text; 'approved' is valid there even
    // though the statement also reads the enum-typed `finding.status`.
    write(
      "apps/web/src/app/api/v1/a/route.ts",
      "const q = sql`SELECT (SELECT COUNT(*) FROM finding WHERE status = 'closed'), (SELECT COUNT(*) FROM vendor_exit_plan WHERE status = 'approved')`;",
    );
    expect(scan()).toHaveLength(0);
  });

  it("ignores interpolated values and test files", () => {
    write(
      "apps/web/src/app/api/v1/a/route.ts",
      "const q = sql`SELECT 1 FROM finding WHERE status = ${s}`;",
    );
    write(
      "apps/web/src/app/api/v1/a/route.test.ts",
      "const q = sql`SELECT 1 FROM finding WHERE status = 'nope'`;",
    );
    expect(scan()).toHaveLength(0);
  });
});
