// The demo seed's report templates are the product's default templates
// (OP-317, OP-349).
//
// packages/db/sql/seed_demo_29_report_templates.sql is generated from
// DEFAULT_REPORT_TEMPLATES by scripts/gen-demo-report-templates.ts, because a
// deployed system applies the demo seeds with psql and cannot run the
// TypeScript that would install them. A generated copy is only safe while
// somebody notices that it went stale; this is that somebody.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_REPORT_TEMPLATES } from "../src/default-templates";

const SEED = join(
  __dirname,
  "..",
  "..",
  "db",
  "sql",
  "seed_demo_29_report_templates.sql",
);

function templatesInSeed(): unknown {
  const sql = readFileSync(SEED, "utf8");
  const match = sql.match(/\$templates\$([\s\S]*)\$templates\$/);
  if (!match) throw new Error("no $templates$ literal in the demo seed");
  return JSON.parse(match[1]);
}

describe("seed_demo_29_report_templates.sql", () => {
  it("holds exactly DEFAULT_REPORT_TEMPLATES -- regenerate it when this fails", () => {
    // Run: npx tsx scripts/gen-demo-report-templates.ts
    expect(templatesInSeed()).toEqual(
      JSON.parse(JSON.stringify(DEFAULT_REPORT_TEMPLATES)),
    );
  });
});
