// [ARCTOS-FULL-2026-08-31 · Wave 5c · OP-114] The least protected import
// path of the product.
//
// `#S04-04` measured that a valid .xlsx with 1.85 million single-cell rows
// compresses to 9.3 MB — below the 10 MB limit of the upload route — and
// that `ExcelJS.Workbook.xlsx.load()` turned it into 2.26 GB RSS in 17.5 s.
// The CSV/XLSX import path (`apps/web/src/lib/import-export/file-parser.ts`)
// then got THREE layers: ZIP pre-check, streaming read, hard upper limits.
//
// `packages/shared/src/lib/excel-to-bpmn.ts` had only the first. Wave 5b
// re-measured that and recorded that the register text of OP-114 ("second
// and third layer catch it") did not hold for this caller. And layer 1 alone
// is not enough: it lets through every archive that decompresses to under
// 100 MB — a spreadsheet with 300,000 rows is far below that.
//
// This suite pins down the two missing layers. Against the state before this
// wave it fails: the row and cell limits did not exist (the conversion ran
// through and produced a result), and `xlsx.load()` was still in the source.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { convertExcelToBPMN } from "../src/lib/excel-to-bpmn";

const SOURCE = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../src/lib/excel-to-bpmn.ts",
);

const COLUMNS = [
  "Step Number",
  "Activity Name",
  "Responsible Role",
  "Activity Type",
  "Decision Options",
  "Next Step",
  "Documents",
  "Applications",
];

/** Builds a real .xlsx with `rowCount` data rows. */
async function buildWorkbook(
  rowCount: number,
  extraColumns = 0,
): Promise<ArrayBuffer> {
  const ExcelJS = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Prozess");
  const header = [...COLUMNS];
  for (let c = 0; c < extraColumns; c++) header.push(`Extra ${c + 1}`);
  sheet.addRow(header);

  for (let i = 1; i <= rowCount; i++) {
    const row: (string | number)[] = [
      i,
      `Schritt ${i}`,
      i % 2 === 0 ? "Fachbereich" : "Revision",
      "task",
      "",
      i < rowCount ? String(i + 1) : "",
      "",
      "",
    ];
    for (let c = 0; c < extraColumns; c++) row.push("x");
    sheet.addRow(row);
  }

  const buffer = await wb.xlsx.writeBuffer();
  // `writeBuffer()` returns Buffer or ArrayBuffer depending on the exceljs version.
  return buffer instanceof ArrayBuffer
    ? buffer
    : new Uint8Array(buffer as unknown as Uint8Array).slice().buffer;
}

// A budget, not a performance assertion: the first test in a file loads
// exceljs and jszip cold. On a loaded CI runner, with coverage
// instrumentation, that alone has exceeded vitest's 5 s default
// (2026-10-21, two files at once), and on 2026-12-26 it exceeded 30 s.
// A fast run never waits for it.
const EXCEL_TEST_BUDGET_MS = 120_000;

describe(
  "excel-to-bpmn: layer 2 — streaming read (OP-114)",
  { timeout: EXCEL_TEST_BUDGET_MS },
  () => {
    it("no longer reads the workbook with xlsx.load()", () => {
      const src = readFileSync(SOURCE, "utf8");
      // Without the comments: the file EXPLAINS `wb.xlsx.load()` in its
      // header, and a test that mistakes the file's own rationale for a
      // regression is worthless. What is checked is the code.
      const code = src
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .split("\n")
        .filter((line) => !/^\s*(\/\/|\*)/.test(line))
        .join("\n");
      // The call that #S04-04 measured at 2.26 GB RSS. It must no longer
      // appear in this file — not even as a fallback path.
      expect(
        /\.xlsx\.load\s*\(/.test(code),
        "excel-to-bpmn.ts calls Workbook.xlsx.load() again — the non-" +
          "streaming path that materialises the whole sheet",
      ).toBe(false);
      expect(
        code.includes("stream.xlsx.WorkbookReader"),
        "excel-to-bpmn.ts no longer reads via the streaming WorkbookReader",
      ).toBe(true);
    });

    it("converts an ordinary spreadsheet unchanged", async () => {
      const result = await convertExcelToBPMN(await buildWorkbook(4));

      expect(result.errors).toEqual([]);
      expect(result.activityCount).toBe(4);
      expect(result.laneCount).toBe(2);
      expect(result.bpmnXml).toContain('<bpmn:task id="Activity_1"');
      expect(result.bpmnXml).toContain('<bpmn:task id="Activity_4"');
      expect(result.bpmnXml).toContain("Fachbereich");
      expect(result.bpmnXml).toContain("Revision");
      // Start -> 1, 1->2, 2->3, 3->4, 4->End
      expect(result.bpmnXml.match(/<bpmn:sequenceFlow /g)?.length).toBe(5);
    });

    it("still reports an empty spreadsheet as such", async () => {
      const result = await convertExcelToBPMN(await buildWorkbook(0));
      expect(result.errors).toEqual(["Empty spreadsheet"]);
    });
  },
);

describe(
  "excel-to-bpmn: layer 3 — hard caps (OP-114)",
  { timeout: EXCEL_TEST_BUDGET_MS },
  () => {
    it("aborts as soon as more rows arrive than allowed", async () => {
      const buffer = await buildWorkbook(12);

      // Below the limit: unchanged behaviour.
      const ok = await convertExcelToBPMN(buffer, { maxRows: 12 });
      expect(ok.errors).toEqual([]);
      expect(ok.activityCount).toBe(12);

      // Above it: abort with an error message instead of a conversion.
      // Against the old state the same call returns a finished BPMN — the
      // second argument did not exist, and neither did a row limit.
      const tooMany = await convertExcelToBPMN(buffer, { maxRows: 5 });
      expect(tooMany.bpmnXml).toBe("");
      expect(tooMany.errors).toEqual([
        "Spreadsheet exceeds the import limit of 5 rows.",
      ]);
    });

    it("aborts as soon as more cells arrive than allowed", async () => {
      // Few rows, many columns — the second way of occupying a lot of memory
      // past a pure row limit.
      const buffer = await buildWorkbook(6, 40);

      const tooWide = await convertExcelToBPMN(buffer, {
        maxRows: 1000,
        maxCells: 60,
      });
      expect(tooWide.bpmnXml).toBe("");
      expect(tooWide.errors).toEqual([
        "Spreadsheet exceeds the import limit of 60 cells.",
      ]);
    });

    it("keeps a default limit smaller than the ZIP pre-check", async () => {
      // The default is deliberately orders of magnitude stricter than layer
      // 1: 100 MB decompressed (SPREADSHEET_ZIP_LIMITS) is around 1.4 million
      // rows of this shape, and they would all get through layer 1.
      const src = readFileSync(SOURCE, "utf8");
      const match = /const MAX_BPMN_IMPORT_ROWS = ([0-9_]+);/.exec(src);
      expect(match, "MAX_BPMN_IMPORT_ROWS is missing").not.toBeNull();
      const value = Number((match?.[1] ?? "").replace(/_/g, ""));
      expect(value).toBeGreaterThan(0);
      expect(value).toBeLessThanOrEqual(100_000);
    });
  },
);
