// [OP-352] exceljs' streaming WorkbookReader and archive entry order.
//
// The streaming tests in excel-to-bpmn-streaming.test.ts failed on some runs
// and passed on others. exceljs' writer stores xl/workbook.xml last, and
// whether the shared strings land before or after the worksheet varies from
// run to run. A worksheet stored before the shared strings is deferred by
// the reader, which then loses the entries after it: it throws
// `Cannot read properties of undefined (reading 'sheets')`, or yields text
// cells as unresolved `{ sharedString: n }`.
//
// These tests fix the entry order instead of leaving it to the writer, so
// they fail on every run without moveWorksheetsLast, not on some. There is
// deliberately no test pinning the upstream failure itself: how many
// entries exceljs loses depends on timing, and such a test would be flaky
// in exactly the way this one replaces.

import { describe, it, expect } from "vitest";
import { Readable } from "node:stream";
import JSZip from "jszip";
import { convertExcelToBPMN } from "../src/lib/excel-to-bpmn";
import { moveWorksheetsLast } from "../src/lib/excel-stream-reader";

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

/** The order exceljs writes on the runs that failed. */
const SHEET_BEFORE_SHARED_STRINGS = [
  "[Content_Types].xml",
  "_rels/.rels",
  "xl/_rels/workbook.xml.rels",
  "xl/worksheets/sheet1.xml",
  "xl/sharedStrings.xml",
];

/** Shared strings first, workbook.xml still last. */
const SHARED_STRINGS_BEFORE_SHEET = [
  "[Content_Types].xml",
  "_rels/.rels",
  "xl/_rels/workbook.xml.rels",
  "xl/sharedStrings.xml",
  "xl/worksheets/sheet1.xml",
];

async function sourceWorkbook(): Promise<JSZip> {
  const ExcelJS = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Process");
  sheet.addRow(COLUMNS);
  for (let i = 1; i <= 4; i++) {
    sheet.addRow([
      i,
      `Step ${i}`,
      i % 2 === 0 ? "Operations" : "Audit",
      "task",
      "",
      i < 4 ? String(i + 1) : "",
      "",
      "",
    ]);
  }
  return JSZip.loadAsync(await wb.xlsx.writeBuffer());
}

function storedNames(zip: JSZip): string[] {
  return Object.keys(zip.files).filter((n) => !zip.files[n]?.dir);
}

/**
 * A real .xlsx with four steps, repacked with the given entries first and
 * xl/workbook.xml last. `streamFiles` writes data descriptors after each
 * entry instead of sizes in the local header.
 */
async function buildWorkbook(
  leading: readonly string[],
  streamFiles = false,
  withWorkbookPart = true,
): Promise<Uint8Array> {
  const source = await sourceWorkbook();
  const names = storedNames(source);
  for (const name of [...leading, "xl/workbook.xml"]) {
    expect(names, `exceljs no longer writes ${name}`).toContain(name);
  }
  const ordered = [
    ...leading,
    ...names.filter((n) => !leading.includes(n) && n !== "xl/workbook.xml"),
    ...(withWorkbookPart ? ["xl/workbook.xml"] : []),
  ];

  const out = new JSZip();
  for (const name of ordered) {
    out.file(name, await source.file(name)!.async("uint8array"), {
      createFolders: false,
    });
  }
  const buffer = await out.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    streamFiles,
  });
  expect(
    storedNames(await JSZip.loadAsync(buffer)).slice(0, leading.length),
  ).toEqual(leading);
  return buffer;
}

async function readRows(bytes: Uint8Array): Promise<string[][]> {
  const ExcelJS = await import("exceljs");
  const created = new ExcelJS.stream.xlsx.WorkbookReader(
    Readable.from(
      Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    ),
    {
      entries: "emit",
      sharedStrings: "cache",
      hyperlinks: "ignore",
      styles: "ignore",
      worksheets: "emit",
    },
  );
  const reader = created;
  const rows: string[][] = [];
  for await (const worksheet of reader) {
    for await (const row of worksheet) {
      const values = row.values as unknown[];
      rows.push(
        values
          .slice(1)
          .map((v) =>
            typeof v === "object" && v ? JSON.stringify(v) : String(v ?? ""),
          ),
      );
    }
    break;
  }
  return rows;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer;
}

// A budget, not a performance assertion: the first test in a file loads
// exceljs and jszip cold. On a loaded CI runner, with coverage
// instrumentation, that alone has exceeded vitest's 5 s default
// (2026-10-21, two files at once). A fast run never waits for it.
const EXCEL_TEST_BUDGET_MS = 30_000;

describe(
  "OP-352: moveWorksheetsLast",
  { timeout: EXCEL_TEST_BUDGET_MS },
  () => {
    const cases = [
      [
        "worksheet before the shared strings",
        SHEET_BEFORE_SHARED_STRINGS,
        false,
      ],
      [
        "shared strings before the worksheet",
        SHARED_STRINGS_BEFORE_SHEET,
        false,
      ],
      ["data descriptors", SHEET_BEFORE_SHARED_STRINGS, true],
    ] as const;
    for (const [label, leading, streamFiles] of cases) {
      it(`the reader gets every row and cell (${label})`, async () => {
        const rows = await readRows(
          moveWorksheetsLast(await buildWorkbook(leading, streamFiles)),
        );
        expect(rows).toHaveLength(5);
        expect(rows[0]).toEqual(COLUMNS);
        expect(rows[4]?.slice(0, 4)).toEqual([
          "4",
          "Step 4",
          "Operations",
          "task",
        ]);
      });
    }

    it("stores the worksheets last and changes no entry's content", async () => {
      const before = await buildWorkbook(SHEET_BEFORE_SHARED_STRINGS, true);
      const after = moveWorksheetsLast(before);
      expect(after).not.toBe(before);
      expect(after.byteLength).toBe(before.byteLength);

      const a = await JSZip.loadAsync(before);
      const b = await JSZip.loadAsync(after);
      const names = storedNames(b);
      const firstSheet = names.findIndex((n) => n.startsWith("xl/worksheets/"));
      expect(firstSheet).toBeGreaterThan(0);
      expect(
        names.slice(firstSheet).every((n) => n.startsWith("xl/worksheets/")),
      ).toBe(true);
      expect([...names].sort()).toEqual(storedNames(a).sort());
      for (const name of names) {
        expect(await b.file(name)!.async("string")).toBe(
          await a.file(name)!.async("string"),
        );
      }
    });

    it("returns the input itself when nothing has to move", async () => {
      const once = moveWorksheetsLast(
        await buildWorkbook(SHEET_BEFORE_SHARED_STRINGS),
      );
      expect(moveWorksheetsLast(once)).toBe(once);
    });

    it("returns the input itself for data that is not an archive", () => {
      const text = new TextEncoder().encode("Step Number,Activity Name\n1,x\n");
      expect(moveWorksheetsLast(text)).toBe(text);
      const empty = new Uint8Array(0);
      expect(moveWorksheetsLast(empty)).toBe(empty);
    });
  },
);

describe(
  "OP-352: convertExcelToBPMN",
  { timeout: EXCEL_TEST_BUDGET_MS },
  () => {
    const cases = [
      ["worksheet before the shared strings", SHEET_BEFORE_SHARED_STRINGS],
      ["shared strings before the worksheet", SHARED_STRINGS_BEFORE_SHEET],
    ] as const;
    for (const [label, leading] of cases) {
      it(`converts the workbook (${label})`, async () => {
        const result = await convertExcelToBPMN(
          toArrayBuffer(await buildWorkbook(leading)),
        );
        expect(result.errors).toEqual([]);
        expect(result.activityCount).toBe(4);
        expect(result.laneCount).toBe(2);
      });
    }
  },
);

describe(
  "OP-352: guardWorkbookReaderModel",
  { timeout: EXCEL_TEST_BUDGET_MS },
  () => {
    it("an archive without xl/workbook.xml converts instead of crashing", async () => {
      const bytes = await buildWorkbook(
        SHEET_BEFORE_SHARED_STRINGS,
        false,
        false,
      );
      await expect(readRows(moveWorksheetsLast(bytes))).rejects.toThrow(
        /reading 'sheets'/,
      );
      const result = await convertExcelToBPMN(toArrayBuffer(bytes));
      expect(result.activityCount).toBe(4);
    });
  },
);
