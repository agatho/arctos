import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { _internal } from "@/lib/dashboard/widget-data";

/**
 * [OP-346] Every data source the widget catalogue names must be served by a
 * route.
 *
 * api/v1/dashboards/[id]/data fetches a widget's `dataSource` literally.
 * Fifteen of the twenty widgets shipped by migration 0030 named a path that
 * did not exist; they never showed data, and the data route reported each 404
 * as "Module not activated". Nothing noticed, because nothing compared the
 * catalogue with the routes. This test does: it reads every `"dataSource"`
 * in the migrations and seed SQL and requires a route.ts for it.
 */

const REPO = join(__dirname, "..", "..", "..", "..", "..");
const APP = join(REPO, "apps", "web", "src", "app");
const SQL_DIRS = [
  join(REPO, "packages", "db", "drizzle"),
  join(REPO, "packages", "db", "sql"),
];

// SQL files whose "dataSource" is not a widget's. Each needs a reason.
const NOT_WIDGETS = new Map([
  [
    // [OP-349] Report templates, generated from DEFAULT_REPORT_TEMPLATES. Their
    // dataSource is a key of the reporting package's registry
    // ("erm.risk_count"), not a URL; packages/reporting/tests/
    // default-templates-demo-seed.test.ts and packages/db/tests/integration/
    // report-data-sources.test.ts check them.
    "seed_demo_29_report_templates.sql",
    "report templates, not widgets",
  ],
  [
    // [OP-349] The backfill of the same templates for existing organizations,
    // a 2026-10-20 snapshot of DEFAULT_REPORT_TEMPLATES.
    "0496_op349_default_templates_and_feeds_backfill.sql",
    "report templates, not widgets",
  ],
  [
    // [OP-537] install_default_report_templates(): the same templates for
    // organizations created with SQL; packages/reporting/tests/
    // default-templates-sql-function.test.ts compares them with the constant.
    "0538_op537_default_report_templates_function.sql",
    "report templates, not widgets",
  ],
]);

function catalogueDataSources(): Map<string, string> {
  const found = new Map<string, string>(); // path -> first file naming it
  for (const dir of SQL_DIRS) {
    for (const f of readdirSync(dir).filter(
      (n) => n.endsWith(".sql") && !NOT_WIDGETS.has(n),
    )) {
      const text = readFileSync(join(dir, f), "utf8");
      for (const m of text.matchAll(/"dataSource"\s*:\s*"([^"?]+)/g)) {
        const path = m[1]!;
        if (!found.has(path)) found.set(path, f);
      }
    }
  }
  return found;
}

describe("widget catalogue data sources (OP-346)", () => {
  const sources = catalogueDataSources();

  it("finds the catalogue at all", () => {
    // A rename of the key or a move of the migrations must not turn this
    // test into one that passes by finding nothing.
    expect(sources.size).toBeGreaterThanOrEqual(20);
  });

  it("has a route for every data source", () => {
    const missing = [...sources]
      .filter(([path]) => !existsSync(join(APP, path, "route.ts")))
      .map(([path, file]) => `${path} (named in ${file})`);
    expect(missing).toEqual([]);
  });

  it("names only internal API paths", () => {
    const external = [...sources.keys()].filter(
      (p) => !p.startsWith("/api/v1/"),
    );
    expect(external).toEqual([]);
  });
});

describe("widget-data helpers", () => {
  it("lists the last months oldest first, across a year boundary", () => {
    expect(_internal.lastMonths(3, new Date(Date.UTC(2026, 0, 15)))).toEqual([
      "2025-11",
      "2025-12",
      "2026-01",
    ]);
  });

  it("fills months without rows with zero", () => {
    expect(
      _internal.byMonth(
        ["2026-01", "2026-02", "2026-03"],
        [{ month: "2026-02", count: "4" }],
      ),
    ).toEqual([
      { name: "2026-01", value: 0 },
      { name: "2026-02", value: 4 },
      { name: "2026-03", value: 0 },
    ]);
  });

  it("does not claim 100 % from zero items", () => {
    expect(_internal.slaShare(0, 0)).toEqual({ value: "–", unit: "%" });
    expect(_internal.slaShare(4, 1)).toEqual({ value: 75, unit: "%" });
  });
});
