// Sprint 56: Excel-to-BPMN Converter
// Parses an Excel file (via ExcelJS) and generates valid BPMN 2.0 XML

import type { ExcelImportResult } from "../schemas/bpm-derived";
// #S04-04: decompression-bomb pre-flight, shared with the CSV/XLSX import
// pipeline (apps/web/src/lib/import-export/file-parser.ts).
import { assertZipWithinLimits } from "./zip-safety";
import {
  guardWorkbookReaderModel,
  moveWorksheetsLast,
} from "./excel-stream-reader";

interface ExcelRow {
  stepNumber: number;
  activityName: string;
  responsibleRole: string;
  activityType: "task" | "decision" | "event";
  decisionOptions: string;
  nextStep: string;
  documents: string;
  applications: string;
}

const REQUIRED_COLUMNS = [
  "Step Number",
  "Activity Name",
  "Responsible Role",
  "Activity Type",
  "Next Step",
];

// [OP-114 · Wave 5c] Upper limits of this import path.
//
// The import creates a BPMN node from every row. A process model with 10,000
// activities is no longer a business case but a memory attack: the
// generated XML string alone would be around one million characters before
// it goes into the database as a process version. The cell limit catches the
// second route — a few rows with tens of thousands of columns.
//
// Deliberately constants and not environment variables: a new `process.env`
// read would have to be added to `.env.example`
// (scripts/check-env-example.mjs), and a limit the operator can turn up is
// the wrong default for a protective barrier. Callers that need a different
// limit pass it as an argument.
const MAX_BPMN_IMPORT_ROWS = 10_000;
const CELLS_PER_ROW_ALLOWANCE = 32;

/**
 * Convert an Excel buffer to BPMN 2.0 XML.
 *
 * Expected columns: Step Number, Activity Name, Responsible Role,
 * Activity Type (task/decision/event), Decision Options (comma-separated),
 * Next Step (number or decision-dependent), Documents, Applications
 *
 * @param limits Upper limits for this call. If not given,
 *   {@link MAX_BPMN_IMPORT_ROWS} rows and 32 times that in cells apply.
 */
export async function convertExcelToBPMN(
  buffer: ArrayBuffer,
  limits: { maxRows?: number; maxCells?: number } = {},
): Promise<ExcelImportResult> {
  const maxRows = limits.maxRows ?? MAX_BPMN_IMPORT_ROWS;
  const maxCells = limits.maxCells ?? maxRows * CELLS_PER_ROW_ALLOWANCE;

  // #S04-04 (ARCTOS-FULL-2026-08-31) Layer 1: the ZIP central directory
  // states the uncompressed size of every entry. An archive that would blow
  // the spreadsheet limits is rejected before a single byte is decompressed.
  // Throws ZipBombError, which the calling route returns as 4xx.
  //
  // [OP-114 · Wave 5c] Until this wave, layer 1 was the ONLY layer here —
  // unlike the CSV/XLSX import path
  // (apps/web/src/lib/import-export/file-parser.ts), which has three. And
  // layer 1 alone is not enough: it trusts the central directory, and it lets
  // through every file that decompresses to under 100 MB. A spreadsheet with
  // 300,000 rows is far below that and would still have let `wb.xlsx.load()`
  // build the whole object graph. That is why the two other layers are now
  // here as well.
  assertZipWithinLimits(new Uint8Array(buffer));

  // Dynamic import of exceljs to keep bundling optional
  const ExcelJS = await import("exceljs");
  // `node:stream` is dynamic as well: this module is re-exported via
  // `packages/shared/src/index.ts` and is therefore reachable from client
  // components. Measured on 2026-09-05, Next 16.2.11 (Turbopack) also builds
  // a static `node:` import at this point without error — the warning in
  // index.ts dates from the webpack era. The dynamic call still keeps the
  // STATIC module graph free of Node built-in modules, costs nothing (the function
  // is async anyway and already loads exceljs this way) and thus also holds
  // should anyone build with `--webpack` again.
  const { Readable } = await import("node:stream");

  // #S04-04 Layer 2: streaming read. `Workbook.xlsx.load(buffer)` builds the
  // whole sheet as an object graph before the first row is visible;
  // `WorkbookReader` delivers row by row, so that the limits below can abort
  // midway.
  // [OP-352] Worksheets moved behind the other parts first: a worksheet
  // stored before the shared strings made this reader lose the entries after
  // it (see excel-stream-reader.ts).
  const ordered = moveWorksheetsLast(new Uint8Array(buffer));
  const reader = guardWorkbookReaderModel(
    new ExcelJS.stream.xlsx.WorkbookReader(
      Readable.from(
        Buffer.from(ordered.buffer, ordered.byteOffset, ordered.byteLength),
      ),
      {
        entries: "emit",
        sharedStrings: "cache",
        hyperlinks: "ignore",
        styles: "ignore",
        worksheets: "emit",
      },
    ),
  );

  const rawData: Record<string, string>[] = [];
  const headers: string[] = [];
  let sawSheet = false;
  let cellCount = 0;
  let limitExceeded: string | null = null;

  sheets: for await (const worksheet of reader) {
    sawSheet = true;
    for await (const row of worksheet) {
      if (row.number === 1) {
        row.eachCell((cell, colNumber) => {
          headers[colNumber] = String(cell.value ?? "").trim();
        });
        continue;
      }

      // #S04-04 Layer 3: hard upper limits, checked BEFORE the row is kept.
      // Even a file that gets past layer 1 thus cannot make the result grow
      // without bound.
      if (rawData.length >= maxRows) {
        limitExceeded = `Spreadsheet exceeds the import limit of ${maxRows} rows.`;
        break sheets;
      }

      const record: Record<string, string> = {};
      row.eachCell((cell, colNumber) => {
        cellCount++;
        const header = headers[colNumber];
        if (header) {
          record[header] = String(cell.value ?? "").trim();
        }
      });

      if (cellCount > maxCells) {
        limitExceeded = `Spreadsheet exceeds the import limit of ${maxCells} cells.`;
        break sheets;
      }

      // Only include rows that have at least one non-empty value
      if (Object.values(record).some((v) => v !== "")) {
        rawData.push(record);
      }
    }
    // Only the first worksheet is imported — the same behaviour as the
    // former `wb.worksheets[0]`. The break here also stops the reader from
    // reading the remaining sheets of a multi-sheet bomb at all.
    break;
  }

  const warnings: string[] = [];
  const errors: string[] = [];

  if (limitExceeded) {
    return {
      bpmnXml: "",
      activityCount: 0,
      laneCount: 0,
      warnings,
      errors: [limitExceeded],
    };
  }

  if (!sawSheet) {
    return {
      bpmnXml: "",
      activityCount: 0,
      laneCount: 0,
      warnings,
      errors: ["No worksheet found in file"],
    };
  }

  // Validate columns
  if (rawData.length === 0) {
    return {
      bpmnXml: "",
      activityCount: 0,
      laneCount: 0,
      warnings,
      errors: ["Empty spreadsheet"],
    };
  }

  // [OP-065] `rawData.length === 0` is caught directly above; `?? {}` spells
  // that out without adding a reachable branch.
  const columns = Object.keys(rawData[0] ?? {});
  for (const required of REQUIRED_COLUMNS) {
    if (!columns.includes(required)) {
      errors.push(`Missing required column: ${required}`);
    }
  }

  if (errors.length > 0) {
    return { bpmnXml: "", activityCount: 0, laneCount: 0, warnings, errors };
  }

  // Parse rows
  const rows: ExcelRow[] = [];
  // [OP-065] Over the values instead of the index: `raw` was declared as
  // `Record<string, unknown>` and could be `undefined`, in which case
  // `raw["Step Number"]` would have thrown. `entries()` delivers row number
  // and row together and knows no `undefined`.
  for (const [i, raw] of rawData.entries()) {
    const stepNumber = parseInt(String(raw["Step Number"] ?? ""), 10);
    if (isNaN(stepNumber)) {
      warnings.push(`Row ${i + 2}: Invalid step number, skipping`);
      continue;
    }

    const activityName = String(raw["Activity Name"] ?? "").trim();
    if (!activityName) {
      warnings.push(`Row ${i + 2}: Missing activity name, skipping`);
      continue;
    }

    const responsibleRole = String(raw["Responsible Role"] ?? "Default").trim();
    const activityType = normalizeActivityType(
      String(raw["Activity Type"] ?? "task"),
    );
    const nextStep = String(raw["Next Step"] ?? "").trim();

    if (!nextStep && i < rawData.length - 1) {
      warnings.push(`Row ${i + 2}: Missing 'Next Step' reference`);
    }

    rows.push({
      stepNumber,
      activityName,
      responsibleRole,
      activityType,
      decisionOptions: String(raw["Decision Options"] ?? ""),
      nextStep,
      documents: String(raw["Documents"] ?? ""),
      applications: String(raw["Applications"] ?? ""),
    });
  }

  if (rows.length === 0) {
    return {
      bpmnXml: "",
      activityCount: 0,
      laneCount: 0,
      warnings,
      errors: ["No valid rows found"],
    };
  }

  // Extract unique lanes
  const uniqueRoles = [...new Set(rows.map((r) => r.responsibleRole))];

  // Generate BPMN XML
  const bpmnXml = generateBPMNXml(rows, uniqueRoles);

  return {
    bpmnXml,
    activityCount: rows.filter((r) => r.activityType === "task").length,
    laneCount: uniqueRoles.length,
    warnings,
    errors,
  };
}

function normalizeActivityType(value: string): "task" | "decision" | "event" {
  const v = value.toLowerCase().trim();
  if (v === "decision" || v === "gateway") return "decision";
  if (v === "event" || v === "start" || v === "end") return "event";
  return "task";
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function generateBPMNXml(rows: ExcelRow[], lanes: string[]): string {
  const processId = "Process_1";
  const collaborationId = "Collaboration_1";
  const participantId = "Participant_1";

  // Build node IDs
  const nodeIds = new Map<number, string>();
  const startEventId = "StartEvent_1";
  const endEventId = "EndEvent_1";

  for (const row of rows) {
    const prefix = row.activityType === "decision" ? "Gateway" : "Activity";
    nodeIds.set(row.stepNumber, `${prefix}_${row.stepNumber}`);
  }

  // Build lane -> flow node refs mapping
  const laneFlowRefs = new Map<string, string[]>();
  for (const lane of lanes) {
    laneFlowRefs.set(lane, []);
  }
  for (const row of rows) {
    const refs = laneFlowRefs.get(row.responsibleRole) ?? [];
    refs.push(nodeIds.get(row.stepNumber)!);
    laneFlowRefs.set(row.responsibleRole, refs);
  }

  // Generate lane XML
  const laneXml = lanes
    .map((lane, idx) => {
      const refs = laneFlowRefs.get(lane) ?? [];
      const flowNodeRefXml = refs
        .map((r) => `          <bpmn:flowNodeRef>${r}</bpmn:flowNodeRef>`)
        .join("\n");
      return `        <bpmn:lane id="Lane_${idx + 1}" name="${escapeXml(lane)}">\n${flowNodeRefXml}\n        </bpmn:lane>`;
    })
    .join("\n");

  // Generate task/gateway elements
  const elementXml = rows
    .map((row) => {
      const id = nodeIds.get(row.stepNumber)!;
      if (row.activityType === "decision") {
        return `      <bpmn:exclusiveGateway id="${id}" name="${escapeXml(row.activityName)}" />`;
      }
      return `      <bpmn:task id="${id}" name="${escapeXml(row.activityName)}" />`;
    })
    .join("\n");

  // Generate sequence flows
  const flowLines: string[] = [];
  let flowIdx = 1;

  // Start event -> first step
  // [OP-065] Before: `nodeIds.get(rows[0].stepNumber)!`. Two assumptions in
  // one line — that there is a first row and that its number is in the map.
  // Both hold, but in the failure case `!` would have written the word
  // "undefined" into the generated BPMN XML instead of omitting the flow.
  // Now the first row is taken out and the flow is only created if there is
  // a target for it.
  const firstRow = rows[0];
  const firstNodeId =
    firstRow === undefined ? undefined : nodeIds.get(firstRow.stepNumber);
  if (firstNodeId !== undefined) {
    flowLines.push(
      `      <bpmn:sequenceFlow id="Flow_${flowIdx++}" sourceRef="${startEventId}" targetRef="${firstNodeId}" />`,
    );
  }

  // Step -> Next Step flows
  for (const row of rows) {
    const sourceId = nodeIds.get(row.stepNumber)!;
    const nextSteps = row.nextStep
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    if (nextSteps.length === 0 && row.activityType !== "decision") {
      // Last step -> end event
      flowLines.push(
        `      <bpmn:sequenceFlow id="Flow_${flowIdx++}" sourceRef="${sourceId}" targetRef="${endEventId}" />`,
      );
      continue;
    }

    const options = row.decisionOptions.split(",").map((o) => o.trim());

    for (const [i, nextStep] of nextSteps.entries()) {
      const targetNum = parseInt(nextStep, 10);
      const targetId = nodeIds.get(targetNum);
      if (targetId) {
        const label = options[i] ?? "";
        const nameAttr = label ? ` name="${escapeXml(label)}"` : "";
        flowLines.push(
          `      <bpmn:sequenceFlow id="Flow_${flowIdx++}" sourceRef="${sourceId}" targetRef="${targetId}"${nameAttr} />`,
        );
      }
    }
  }

  const flowXml = flowLines.join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
                  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
                  id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:collaboration id="${collaborationId}">
    <bpmn:participant id="${participantId}" processRef="${processId}" />
  </bpmn:collaboration>
  <bpmn:process id="${processId}" isExecutable="false">
    <bpmn:laneSet id="LaneSet_1">
${laneXml}
    </bpmn:laneSet>
    <bpmn:startEvent id="${startEventId}" name="Start" />
    <bpmn:endEvent id="${endEventId}" name="End" />
${elementXml}
${flowXml}
  </bpmn:process>
</bpmn:definitions>`;
}

/**
 * Generate Excel template content for process import.
 * Returns column headers that the import wizard expects.
 */
export function getExcelTemplateColumns(): string[] {
  return [
    "Step Number",
    "Activity Name",
    "Responsible Role",
    "Activity Type",
    "Decision Options",
    "Next Step",
    "Documents",
    "Applications",
  ];
}
