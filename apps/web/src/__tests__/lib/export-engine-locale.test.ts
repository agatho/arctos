// [OP-497] The generic export engine writes CSV, XLSX and PDF for a reader:
// headers, enum values, dates and yes/no in the requested language. Before,
// headers were fixed German and values were the stored enum codes and ISO
// timestamps whatever the reader's language.

import { describe, it, expect, vi } from "vitest";

const CREATED = new Date("2026-05-15T12:00:00Z");

vi.mock("@grc/db", () => ({
  get db() {
    return {
      execute: vi.fn(async (q: unknown) => {
        const text = String(q);
        if (text.includes("information_schema")) return [{ "?column?": 1 }];
        return [
          {
            id: "r1",
            title: "Supplier outage",
            risk_category: "operational",
            risk_source: "erm",
            status: "identified",
            created_at: CREATED,
          },
        ];
      }),
    };
  },
  dataExportLog: {},
}));

vi.mock("drizzle-orm", () => ({
  sql: Object.assign(
    (strings: TemplateStringsArray, ...values: unknown[]) => ({
      strings,
      values,
    }),
    {
      raw: (s: string) => ({ raw: s }),
      identifier: (s: string) => ({ identifier: s }),
      join: (parts: unknown[], sep: unknown) => ({ parts, sep }),
    },
  ),
}));

async function csvOf(locale: "de" | "en"): Promise<string[]> {
  const { exportEntities } =
    await import("../../lib/import-export/export-engine");
  const result = await exportEntities("risk", "csv", {}, "org-1", locale);
  return result.data.toString("utf-8").split("\n");
}

describe("OP-497 export engine output language", () => {
  it("writes German headers, labels and dates for de", async () => {
    const [header, row] = await csvOf("de");
    expect(header.startsWith("Titel,Kategorie,Quelle,Status")).toBe(true);
    expect(row).toContain("Operativ");
    expect(row).toContain("Identifiziert");
    expect(row).toContain("15.05.2026");
    expect(row).not.toContain("operational");
  });

  it("writes English headers, labels and dates for en", async () => {
    const [header, row] = await csvOf("en");
    expect(header.startsWith("Title,Category,Source,Status")).toBe(true);
    expect(row).toContain("Operational");
    expect(row).toContain("Identified");
    expect(row).toContain("05/15/2026");
  });

  it("never treats the lang parameter as a column filter", async () => {
    const { exportEntities } =
      await import("../../lib/import-export/export-engine");
    await expect(
      exportEntities("risk", "csv", { lang: "en" }, "org-1", "en"),
    ).resolves.toMatchObject({ rowCount: 1 });
  });

  it("writes XLSX headers and labels per language, dates as Date cells", async () => {
    const { exportEntities } =
      await import("../../lib/import-export/export-engine");
    const ExcelJS = await import("exceljs");
    for (const [locale, header, label, numFmt] of [
      ["de", "Kategorie", "Operativ", "dd.mm.yyyy hh:mm"],
      ["en", "Category", "Operational", "mm/dd/yyyy hh:mm"],
    ] as const) {
      const result = await exportEntities("risk", "xlsx", {}, "org-1", locale);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(result.data as never);
      const ws = wb.getWorksheet("risk");
      if (!ws) throw new Error("worksheet missing");
      const headers = (ws.getRow(1).values as unknown[]).slice(1);
      expect(headers[1]).toBe(header);
      const created = headers.length; // createdAt is the last column
      expect(ws.getRow(2).getCell(2).value).toBe(label);
      const dateCell = ws.getRow(2).getCell(created);
      expect(dateCell.value).toBeInstanceOf(Date);
      expect(dateCell.numFmt).toBe(numFmt);
    }
  });
});
