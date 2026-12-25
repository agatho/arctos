// [OP-357] The pure half of the BI report renderer: text checks on saved
// queries, widget → document mapping, and the three file formats. The
// database half (loadBiReportContent under grc_app) is proven by
// apps/worker/tests/crons/bi-report-executor.db.test.ts.

import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import {
  biSqlRejection,
  biReportDocument,
  renderBiReport,
  renderBiReportCsv,
  BiReportRenderError,
  type BiReportContent,
} from "../src/bi-report";

function content(widgets: BiReportContent["widgets"]): BiReportContent {
  return {
    reportId: "r1",
    name: "Quarterly report",
    description: "Risk and control status",
    generatedAt: "2026-11-03T08:00:00.000Z",
    branding: {
      primaryColor: "#112233",
      footerText: "Footer",
      confidentialityLabel: "Internal",
      logoUrl: null,
    },
    widgets,
  };
}

const text = {
  id: "w0",
  widgetType: "text_block",
  title: "Context",
  config: { text: "Figures at quarter end." },
  columns: [],
  rows: null,
};
const bar = {
  id: "w1",
  widgetType: "bar_chart",
  title: "Risks per category",
  config: { xField: "risk_category", yField: "risks" },
  columns: ["risk_category", "risks", "avg_residual"],
  rows: [
    ["cyber", 4, 12.5],
    ["legal", 2, 8],
  ],
};
const table = {
  id: "w2",
  widgetType: "table",
  title: "Average residual",
  config: { columns: ["risk_category", "avg_residual"] },
  columns: ["risk_category", "risks", "avg_residual"],
  rows: [["=cmd|'/C calc'!A1", 4, 12.5]],
};
const kpi = {
  id: "w3",
  widgetType: "kpi_card",
  title: "Open findings",
  config: { valueField: "n" },
  columns: ["n"],
  rows: [[7]],
};

describe("biSqlRejection", () => {
  it("accepts a single SELECT", () => {
    expect(biSqlRejection("  select 1 AS x ")).toBeNull();
  });
  it.each([
    ["DELETE FROM risk", "only SELECT"],
    ["SELECT 1; SELECT 2", "multi-statement"],
    ["SELECT 1 -- c", "comments"],
    ["SELECT /* c */ 1", "comments"],
  ])("rejects %s", (q, reason) => {
    expect(biSqlRejection(q)).toContain(reason);
  });
});

describe("biReportDocument", () => {
  it("maps report, text block, chart, table and KPI widgets", () => {
    const doc = biReportDocument(content([text, bar, table, kpi]));
    expect(doc.generatedAt).toBe("2026-11-03T08:00:00.000Z");
    expect(doc.branding).toEqual({
      primaryColor: "#112233",
      footerText: "Footer",
      confidentiality: "Internal",
      logoUrl: null,
    });
    expect(doc.sections).toEqual([
      { kind: "heading", text: "Quarterly report" },
      { kind: "paragraph", text: "Risk and control status" },
      { kind: "heading", text: "Context" },
      { kind: "paragraph", text: "Figures at quarter end." },
      {
        kind: "chart",
        title: "Risks per category",
        chartType: "bar",
        labels: ["cyber", "legal"],
        datasets: [{ label: "risks", data: [4, 2] }],
      },
      {
        kind: "table",
        title: "Average residual",
        headers: ["risk_category", "avg_residual"],
        rows: [["=cmd|'/C calc'!A1", 12.5]],
      },
      { kind: "kpi", label: "Open findings", value: 7 },
    ]);
  });

  it("falls back to a table for a chart with one column and to all columns", () => {
    const doc = biReportDocument(
      content([
        {
          id: "w",
          widgetType: "donut_chart",
          title: null,
          config: {},
          columns: ["n"],
          rows: [[1], [null]],
        },
      ]),
    );
    expect(doc.branding.primaryColor).toBe("#112233");
    expect(doc.sections.at(-1)).toEqual({
      kind: "table",
      title: undefined,
      headers: ["n"],
      rows: [[1], [null]],
    });
  });
});

describe("file formats", () => {
  it("CSV: one block per data widget, formula triggers neutralised", () => {
    const csv = renderBiReportCsv(content([text, bar, table])).toString("utf8");
    expect(csv.startsWith("﻿")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines.slice(0, 4)).toEqual([
      "Risks per category",
      "risk_category,risks,avg_residual",
      "cyber,4,12.5",
      "legal,2,8",
    ]);
    expect(lines).toContain(`'=cmd|'/C calc'!A1,4,12.5`);
    expect(csv).not.toContain("Figures at quarter end.");
  });

  it("XLSX: one worksheet per data widget", async () => {
    const file = await renderBiReport(content([text, bar, table]), "xlsx");
    expect(file.extension).toBe("xlsx");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.buffer as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      "Risks per category",
      "Average residual",
    ]);
    expect(wb.worksheets[0]!.getRow(2).values).toEqual([
      undefined,
      "cyber",
      4,
      12.5,
    ]);
  });

  it("XLSX without data widgets still opens", async () => {
    const file = await renderBiReport(content([text]), "xlsx");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.buffer as unknown as ArrayBuffer);
    expect(wb.worksheets).toHaveLength(1);
  });

  it("PDF: a real PDF document", async () => {
    const file = await renderBiReport(content([text, bar, table, kpi]), "pdf");
    expect(file.contentType).toBe("application/pdf");
    expect(file.buffer.subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("CSV through renderBiReport", async () => {
    const file = await renderBiReport(content([kpi]), "csv");
    expect(file.contentType).toContain("text/csv");
    expect(file.buffer.toString("utf8")).toContain("Open findings");
  });

  it("pptx is refused, not substituted", async () => {
    await expect(renderBiReport(content([]), "pptx")).rejects.toBeInstanceOf(
      BiReportRenderError,
    );
  });
});
