// [OP-537] The SQL function that installs the default report templates
// installs the product's default templates.
//
// public.install_default_report_templates(org_id) is the SQL counterpart of
// seedDefaultTemplates() for organizations created with SQL
// (deploy/create-tenant.sh, the demo seeds). Its template JSON is a copy of
// DEFAULT_REPORT_TEMPLATES. A migration is history, so a change of the
// constant needs a NEW migration that replaces the function; this test reads
// the latest migration that defines it and fails until that migration
// exists.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_REPORT_TEMPLATES } from "../src/default-templates";

const DRIZZLE = join(__dirname, "..", "..", "db", "drizzle");
const DEFINITION =
  /CREATE OR REPLACE FUNCTION public\.install_default_report_templates\(/;

function latestDefinition(): { file: string; sql: string } {
  const files = readdirSync(DRIZZLE)
    .filter((f) => f.endsWith(".sql"))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .filter((f) => DEFINITION.test(readFileSync(join(DRIZZLE, f), "utf8")));
  const file = files.at(-1);
  if (!file) throw new Error("no migration defines the function");
  return { file, sql: readFileSync(join(DRIZZLE, file), "utf8") };
}

describe("install_default_report_templates()", () => {
  it("holds exactly DEFAULT_REPORT_TEMPLATES -- add a migration that replaces it when this fails", () => {
    const { file, sql } = latestDefinition();
    const match = sql.match(/\$templates\$([\s\S]*)\$templates\$/);
    expect(match, file).not.toBeNull();
    expect(JSON.parse(match![1]!)).toEqual(
      JSON.parse(JSON.stringify(DEFAULT_REPORT_TEMPLATES)),
    );
  });

  it("keeps the guard of seedDefaultTemplates()", () => {
    const { sql } = latestDefinition();
    // Nothing for an organization that has a default template already.
    expect(sql).toMatch(
      /IF EXISTS \(\s*SELECT 1 FROM report_template r\s+WHERE r\.org_id = p_org_id AND r\.is_default\s*\) THEN\s+RETURN 0;/,
    );
  });

  it("is called where organizations are created with SQL", () => {
    const root = join(__dirname, "..", "..", "..");
    const callers = [
      "deploy/create-tenant.sh",
      "packages/db/sql/seed_demo_29_report_templates.sql",
      "scripts/gen-demo-report-templates.ts",
    ];
    for (const path of callers) {
      expect(readFileSync(join(root, path), "utf8"), path).toContain(
        "public.install_default_report_templates(",
      );
    }
  });
});
