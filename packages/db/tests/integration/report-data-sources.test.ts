import { describe, it, expect } from "vitest";
import { DEFAULT_REPORT_TEMPLATES } from "../../../reporting/src/default-templates";
import {
  fetchTableData,
  fetchChartData,
  fetchKPIValue,
} from "../../../reporting/src/section-data-fetcher";

/**
 * [OP-349] Every data source the default report templates name must run
 * against the real schema.
 *
 * Five of them did not: they selected element_id from risk and control,
 * effectiveness_score, test_frequency and last_test_date from control, and
 * category from security_incident -- none of which exist. Four of the eight
 * default templates failed in the generator with "column ... does not
 * exist". Nobody saw it, because no organisation had a template (nothing
 * called seedDefaultTemplates()) and the fetcher's unit test mocks
 * db.execute to return [] -- a mock cannot know which columns exist.
 *
 * This runs each source against a migrated database for an organisation
 * that does not exist. No rows are needed: an unknown column fails when the
 * statement is planned, so an empty result proves the SQL is valid.
 */
const ORG_WITHOUT_DATA = "00000000-0000-4000-8000-0000000003a9";

const sources = new Map<string, "table" | "chart" | "kpi">();
for (const template of DEFAULT_REPORT_TEMPLATES) {
  for (const section of template.sectionsJson) {
    const dataSource = (section.config as { dataSource?: string }).dataSource;
    if (
      dataSource &&
      (section.type === "table" ||
        section.type === "chart" ||
        section.type === "kpi")
    ) {
      sources.set(dataSource, section.type);
    }
  }
}

const FETCH = {
  table: fetchTableData,
  chart: fetchChartData,
  kpi: fetchKPIValue,
} as const;

describe("report data sources against the real schema (OP-349)", () => {
  it("the default templates name data sources at all", () => {
    expect(sources.size).toBeGreaterThan(10);
  });

  it.each([...sources.entries()])("%s (%s) runs", async (dataSource, type) => {
    const ctx = { orgId: ORG_WITHOUT_DATA, parameters: {} };
    await expect(
      FETCH[type](dataSource, ctx as Parameters<typeof fetchTableData>[1]),
    ).resolves.toBeDefined();
  });
});
