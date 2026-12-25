// [OP-352] parseFile() reads an .xlsx whose worksheet is stored before its
// shared strings — the order exceljs' own writer produces on some runs and
// spreadsheet applications commonly use. Without moveWorksheetsLast the
// streaming reader lost the shared strings and workbook.xml and threw
// `Cannot read properties of undefined (reading 'sheets')`.
//
// The order is fixed here instead of left to the writer; see
// packages/shared/tests/excel-stream-reader.test.ts for the reader itself.

import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import { parseFile } from "@/lib/import-export/file-parser";

const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const LEADING = [
  "[Content_Types].xml",
  "_rels/.rels",
  "xl/_rels/workbook.xml.rels",
  "xl/worksheets/sheet1.xml",
  "xl/sharedStrings.xml",
];

async function workbookWithSheetFirst(): Promise<Buffer> {
  const ExcelJS = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Risks");
  sheet.addRow(["Title", "Category"]);
  sheet.addRow(["Supplier failure", "operational"]);
  sheet.addRow(["Data loss", "information_security"]);

  const source = await JSZip.loadAsync(await wb.xlsx.writeBuffer());
  const names = Object.keys(source.files).filter((n) => !source.files[n].dir);
  const ordered = [
    ...LEADING,
    ...names.filter((n) => !LEADING.includes(n) && n !== "xl/workbook.xml"),
    "xl/workbook.xml",
  ];
  const out = new JSZip();
  for (const name of ordered) {
    out.file(name, await source.file(name)!.async("uint8array"), {
      createFolders: false,
    });
  }
  return out.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

describe("OP-352 parseFile and archive entry order", () => {
  it("reads headers and rows of a workbook whose worksheet precedes the shared strings", async () => {
    const result = await parseFile(
      await workbookWithSheetFirst(),
      XLSX_MIME,
      "risks.xlsx",
    );
    expect(result.headers).toEqual(["Title", "Category"]);
    expect(result.rows).toEqual([
      { Title: "Supplier failure", Category: "operational" },
      { Title: "Data loss", Category: "information_security" },
    ]);
  });
});
