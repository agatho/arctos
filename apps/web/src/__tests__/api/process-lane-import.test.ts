// process-lane-import.test.ts — the guard for OP-002.
//
// [ARCTOS-FULL-2026-08-31 · OP-002]
//
// Three parts, and the first is the most important:
//
//   A  **The defect, measured.** The geometric lane determination
//      (`laneOf` from `packages/bpmn/src/grc/graph.ts`) assigns a step to
//      the wrong lane when frames overlap. The test builds exactly this
//      geometry and measures the result instead of asserting it.
//   B  **The fix, isolated.** `parseBpmnLanes` +
//      `assignLaneMembership` read the same assignment from the model
//      (`bpmn:flowNodeRef`) — and return the correct lane.
//   C  **The write path.** `syncProcessLanes` creates rows, updates names,
//      does NOT overwrite the carrier and sets `lane_step_id`.
//
// Part C runs against a small SQL test double instead of a real database:
// the unit suite of `apps/web` runs without a DB (vitest.config.ts excludes
// `rls-route-chain` for exactly that reason). What is checked is the
// sequence of statements and their effect on an existing data set — and
// that is where the defect was.

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { buildGrcGraph, laneOf } from "@grc/bpmn/grc";
import type { Scene } from "@grc/bpmn/draw";
import type { SQL } from "drizzle-orm";
import {
  assignLaneMembership,
  parseBpmnLanes,
} from "@/app/api/v1/processes/_lib/bpmn-lanes";
import { syncProcessLanes } from "@/app/api/v1/processes/_lib/sync-process-lanes";

// ───────────────────────────────────────────────────────────────────────────
// The diagram used for the measurement
//
// Two lanes of one pool whose frames overlap — the shape produced by every
// editor that lets lanes be moved freely (and by every tool that
// recalculates the frame height on re-import).
//
//   Lane_Fach   x 160…760, y   80…280   (area 600 × 200 = 120,000)
//   Lane_IT     x 160…660, y  180…380   (area 500 × 200 = 100,000)
//
// `Task_Pruefung` sits at x 300…400, y 200…280 — centre (350, 240).
// That lies in BOTH frames. The geometric rule takes the one with the
// smallest area, i.e. `Lane_IT`. The model says otherwise:
// `Lane_Fach` lists `Task_Pruefung` as a `flowNodeRef`.
// ───────────────────────────────────────────────────────────────────────────

const XML_OVERLAPPING_LANES = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  id="Defs_1" targetNamespace="http://arctos.test">
  <bpmn:collaboration id="Collab_1">
    <bpmn:participant id="Pool_Haus" name="Eigenes Haus" processRef="Proc_1" />
  </bpmn:collaboration>
  <bpmn:process id="Proc_1" isExecutable="false">
    <bpmn:laneSet id="LaneSet_1">
      <bpmn:lane id="Lane_Fach" name="Fachbereich">
        <bpmn:flowNodeRef>Start_1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_Pruefung</bpmn:flowNodeRef>
      </bpmn:lane>
      <bpmn:lane id="Lane_IT" name="IT-Betrieb">
        <bpmn:flowNodeRef>Task_Buchung</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>End_1</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="Start_1" name="Antrag" />
    <bpmn:userTask id="Task_Pruefung" name="Antrag pruefen" />
    <bpmn:serviceTask id="Task_Buchung" name="Buchung anstossen" />
    <bpmn:endEvent id="End_1" name="Fertig" />
  </bpmn:process>
</bpmn:definitions>`;

/** Nested lanes plus a second, empty pool (black box). */
const XML_NESTED = `<?xml version="1.0" encoding="UTF-8"?>
<ns0:definitions xmlns:ns0="http://www.omg.org/spec/BPMN/20100524/MODEL"
                 id="Defs_2" targetNamespace="http://arctos.test">
  <ns0:collaboration id="Collab_2">
    <ns0:participant id="Pool_Haus" name="Eigenes Haus" processRef="Proc_2" />
    <ns0:participant id="Pool_Extern" name="Dienstleister" />
  </ns0:collaboration>
  <ns0:process id="Proc_2" isExecutable="false">
    <ns0:laneSet id="LaneSet_2">
      <ns0:lane id="Lane_Sach" name="Sachbearbeitung">
        <ns0:flowNodeRef>Task_A</ns0:flowNodeRef>
        <ns0:flowNodeRef>Task_B</ns0:flowNodeRef>
        <ns0:childLaneSet id="ChildSet_1">
          <ns0:lane id="Lane_Nord" name="Team Nord">
            <ns0:flowNodeRef>Task_B</ns0:flowNodeRef>
          </ns0:lane>
        </ns0:childLaneSet>
      </ns0:lane>
    </ns0:laneSet>
    <ns0:userTask id="Task_A" name="A" />
    <ns0:userTask id="Task_B" name="B" />
    <ns0:userTask id="Task_C" name="C" />
  </ns0:process>
</ns0:definitions>`;

// ── Part A · the defect ────────────────────────────────────────────────────

function frame(
  id: string,
  type: string,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  // `businessObject` is not read by `buildGrcGraph`/`laneOf` — the rule is
  // purely geometric. That is exactly the finding.
  return {
    id,
    type,
    x,
    y,
    width,
    height,
    businessObject: { id },
  } as unknown as Scene["shapes"][number];
}

describe("OP-002 · part A — the geometric lane detection guesses", () => {
  const scene = {
    shapes: [
      frame("Pool_Haus", "bpmn:Participant", 150, 60, 640, 340),
      frame("Lane_Fach", "bpmn:Lane", 160, 80, 600, 200),
      frame("Lane_IT", "bpmn:Lane", 160, 180, 500, 200),
      frame("Task_Pruefung", "bpmn:UserTask", 300, 200, 100, 80),
    ],
    connections: [],
    labels: [],
    bounds: { x: 0, y: 0, width: 1000, height: 500 },
    warnings: [],
    root: undefined,
  } as unknown as Scene;

  it("picks the smaller frame when frames overlap — not the one the model names", () => {
    const graph = buildGrcGraph(scene);
    const geometric = laneOf(graph, "Task_Pruefung");

    // The centre (350, 240) lies in both frames …
    expect(350).toBeGreaterThan(160);
    expect(240).toBeGreaterThan(80);
    expect(240).toBeLessThan(280); // in Lane_Fach
    expect(240).toBeGreaterThan(180);
    expect(240).toBeLessThan(380); // in Lane_IT

    // … and the area decides.
    expect(600 * 200).toBeGreaterThan(500 * 200);
    expect(geometric?.id).toBe("Lane_IT");

    // The model says "Fachbereich" (business department). The geometry says
    // "IT-Betrieb" (IT operations). In a GRC product that means: the
    // responsibility for the review step is attributed to the wrong unit.
    const { laneByFlowNode } = assignLaneMembership(
      parseBpmnLanes(XML_OVERLAPPING_LANES),
    );
    expect(laneByFlowNode.get("Task_Pruefung")).toBe("Lane_Fach");
    expect(laneByFlowNode.get("Task_Pruefung")).not.toBe(geometric?.id);
  });
});

// ── Part B · the reader ────────────────────────────────────────────────────

describe("OP-002 · part B — parseBpmnLanes reads the model", () => {
  it("finds pool and lanes with their members", () => {
    const parsed = parseBpmnLanes(XML_OVERLAPPING_LANES);
    expect(parsed.lanes.map((l) => l.bpmnElementId)).toEqual([
      "Pool_Haus",
      "Lane_Fach",
      "Lane_IT",
    ]);
    const pool = parsed.lanes[0];
    expect(pool.kind).toBe("pool");
    expect(pool.processRef).toBe("Proc_1");
    expect(parsed.lanes[1].kind).toBe("lane");
    expect(parsed.lanes[1].flowNodeRefs).toEqual(["Start_1", "Task_Pruefung"]);
    expect(parsed.flowNodesByProcess.get("Proc_1")).toEqual([
      "Start_1",
      "Task_Pruefung",
      "Task_Buchung",
      "End_1",
    ]);
  });

  it("assigns every step to exactly one lane", () => {
    const { laneByFlowNode, ambiguous } = assignLaneMembership(
      parseBpmnLanes(XML_OVERLAPPING_LANES),
    );
    expect(Object.fromEntries(laneByFlowNode)).toEqual({
      Start_1: "Lane_Fach",
      Task_Pruefung: "Lane_Fach",
      Task_Buchung: "Lane_IT",
      End_1: "Lane_IT",
    });
    expect(ambiguous).toEqual([]);
  });

  it("the deeper child lane wins over the parent lane", () => {
    const parsed = parseBpmnLanes(XML_NESTED);
    const northLane = parsed.lanes.find((l) => l.bpmnElementId === "Lane_Nord");
    expect(northLane?.parentBpmnElementId).toBe("Lane_Sach");

    const { laneByFlowNode } = assignLaneMembership(parsed);
    expect(laneByFlowNode.get("Task_A")).toBe("Lane_Sach");
    // Task_B is in both — the more specific statement wins.
    expect(laneByFlowNode.get("Task_B")).toBe("Lane_Nord");
  });

  it("falls back to the pool for lane-less steps, not to nothing", () => {
    const { laneByFlowNode } = assignLaneMembership(parseBpmnLanes(XML_NESTED));
    // Task_C is named by no lane, but it is in Proc_2, which Pool_Haus
    // points to.
    expect(laneByFlowNode.get("Task_C")).toBe("Pool_Haus");
  });

  it("reads ns0: prefixes (JAXB) as well as bpmn: — the namespace decides", () => {
    // The fixed point for OP-037: a prefix comparison would have rejected XML_NESTED.
    expect(parseBpmnLanes(XML_NESTED).lanes.length).toBe(4);
  });

  it("a diagram without lanes is not an error", () => {
    const plain = `<?xml version="1.0"?><bpmn:definitions
      xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d">
      <bpmn:process id="p"><bpmn:startEvent id="s"/></bpmn:process>
      </bpmn:definitions>`;
    const parsed = parseBpmnLanes(plain);
    expect(parsed.lanes).toEqual([]);
    expect(assignLaneMembership(parsed).laneByFlowNode.size).toBe(0);
  });
});

// ── Part C · the write path ────────────────────────────────────────────────

/**
 * An SQL test double that understands exactly as much as `syncProcessLanes`
 * uses: SELECT on `process_lane`, INSERT … RETURNING, UPDATE, DELETE and
 * the UPDATE on `process_step`.
 */
interface LaneRow {
  id: string;
  bpmnElementId: string;
  name: string | null;
  kind: string;
  sequenceOrder: number;
  parentLaneId: string | null;
  vendorId: string | null;
}

function makeExecutor(seed: LaneRow[] = []) {
  const lanes = new Map<string, LaneRow>(seed.map((r) => [r.id, r]));
  const stepLane = new Map<string, string | null>();
  const statements: string[] = [];
  let nextId = seed.length + 1;

  const executor = {
    async execute(query: SQL): Promise<unknown> {
      // `sql` from drizzle stores the text pieces as `StringChunk` (whose
      // `value` is an array) and the bound values as raw primitives in
      // between — measured on `sql\`… ${"x"} … ${null} …\``.
      const chunks = (query as unknown as { queryChunks: unknown[] })
        .queryChunks;
      const isText = (c: unknown): c is { value: string[] } =>
        typeof c === "object" &&
        c !== null &&
        Array.isArray((c as { value?: unknown }).value);
      const text = chunks
        .filter(isText)
        .map((c) => c.value.join(""))
        .join(" ")
        .replace(/\s+/g, " ");
      const params = chunks.filter((c) => !isText(c));
      statements.push(text.trim().slice(0, 40));

      if (text.includes("DELETE FROM process_lane")) {
        lanes.delete((params as string[])[0]);
        return { rows: [] };
      }
      if (text.includes("SELECT id, bpmn_element_id")) {
        return {
          rows: [...lanes.values()].map((r) => ({
            id: r.id,
            bpmnElementId: r.bpmnElementId,
            hasCarrier: r.vendorId !== null,
          })),
        };
      }
      if (text.includes("INSERT INTO process_lane")) {
        const [, , bpmnElementId, name, kind, sequenceOrder] = params as [
          string,
          string,
          string,
          string | null,
          string,
          number,
        ];
        const id = `lane-${nextId++}`;
        lanes.set(id, {
          id,
          bpmnElementId,
          name,
          kind,
          sequenceOrder,
          parentLaneId: null,
          vendorId: null,
        });
        return { rows: [{ id }] };
      }
      if (text.includes("UPDATE process_lane SET name")) {
        const [name, kind, sequenceOrder, , id] = params as [
          string | null,
          string,
          number,
          string,
          string,
        ];
        const row = lanes.get(id);
        if (row) Object.assign(row, { name, kind, sequenceOrder });
        return { rows: [] };
      }
      if (text.includes("UPDATE process_lane SET parent_lane_id")) {
        const [parentId, id] = params as [string | null, string];
        const row = lanes.get(id);
        if (row) row.parentLaneId = parentId;
        return { rows: [] };
      }
      if (text.includes("UPDATE process_step")) {
        const [laneId, stepId] = params as [string | null, string];
        const before = stepLane.get(stepId) ?? null;
        if (before === laneId) return { rows: [] };
        stepLane.set(stepId, laneId);
        return { rows: [{ id: stepId }] };
      }
      throw new Error(`unerwartete Anweisung: ${text.slice(0, 80)}`);
    },
  };

  return { executor, lanes, stepLane, statements };
}

const STEP_IDS = new Map<string, string>([
  ["Start_1", "step-start"],
  ["Task_Pruefung", "step-pruefung"],
  ["Task_Buchung", "step-buchung"],
  ["End_1", "step-end"],
]);

describe("OP-002 · part C — syncProcessLanes writes", () => {
  it("creates pool and lanes and assigns every step to its lane", async () => {
    const { executor, lanes, stepLane } = makeExecutor();
    const stats = await syncProcessLanes({
      tx: executor,
      processId: "proc-1",
      orgId: "org-1",
      userId: "user-1",
      bpmnXml: XML_OVERLAPPING_LANES,
      stepIdByBpmnElement: STEP_IDS,
    });

    expect(stats.lanesInserted).toBe(3);
    expect(stats.lanesUpdated).toBe(0);
    expect(stats.stepsAssigned).toBe(4);
    expect(stats.ambiguous).toEqual([]);

    const byElement = new Map(
      [...lanes.values()].map((r) => [r.bpmnElementId, r]),
    );
    expect(byElement.get("Pool_Haus")?.kind).toBe("pool");
    expect(byElement.get("Lane_Fach")?.name).toBe("Fachbereich");

    // And the assignment follows the model, not the geometry.
    expect(stepLane.get("step-pruefung")).toBe(
      byElement.get("Lane_Fach")?.id ?? null,
    );
    expect(stepLane.get("step-buchung")).toBe(
      byElement.get("Lane_IT")?.id ?? null,
    );
  });

  it("chains child lanes via parent_lane_id", async () => {
    const { executor, lanes } = makeExecutor();
    await syncProcessLanes({
      tx: executor,
      processId: "proc-2",
      orgId: "org-1",
      userId: "user-1",
      bpmnXml: XML_NESTED,
      stepIdByBpmnElement: new Map([["Task_B", "step-b"]]),
    });
    const byElement = new Map(
      [...lanes.values()].map((r) => [r.bpmnElementId, r]),
    );
    expect(byElement.get("Lane_Nord")?.parentLaneId).toBe(
      byElement.get("Lane_Sach")?.id,
    );
    expect(byElement.get("Lane_Sach")?.parentLaneId).toBeNull();
  });

  it("does NOT overwrite the holder of an existing lane", async () => {
    // The statement "this lane is operated by service provider X" is not in
    // the XML. Saving the version must not delete it.
    const { executor, lanes } = makeExecutor([
      {
        id: "lane-existing",
        bpmnElementId: "Lane_IT",
        name: "Alter Name",
        kind: "lane",
        sequenceOrder: 9,
        parentLaneId: null,
        vendorId: "vendor-42",
      },
    ]);
    const stats = await syncProcessLanes({
      tx: executor,
      processId: "proc-1",
      orgId: "org-1",
      userId: "user-1",
      bpmnXml: XML_OVERLAPPING_LANES,
      stepIdByBpmnElement: STEP_IDS,
    });
    expect(stats.lanesUpdated).toBe(1);
    expect(stats.lanesInserted).toBe(2);
    const row = lanes.get("lane-existing");
    expect(row?.name).toBe("IT-Betrieb"); // the name comes from the XML …
    expect(row?.vendorId).toBe("vendor-42"); // … the carrier stays.
  });

  it("deletes a vanished lane without a holder, keeps the one with a holder", async () => {
    const { executor, lanes } = makeExecutor([
      {
        id: "lane-gone-plain",
        bpmnElementId: "Lane_Weg",
        name: "Weg",
        kind: "lane",
        sequenceOrder: 0,
        parentLaneId: null,
        vendorId: null,
      },
      {
        id: "lane-gone-carrier",
        bpmnElementId: "Lane_WegMitTraeger",
        name: "Weg",
        kind: "lane",
        sequenceOrder: 1,
        parentLaneId: null,
        vendorId: "vendor-7",
      },
    ]);
    const stats = await syncProcessLanes({
      tx: executor,
      processId: "proc-1",
      orgId: "org-1",
      userId: "user-1",
      bpmnXml: XML_OVERLAPPING_LANES,
      stepIdByBpmnElement: STEP_IDS,
    });
    expect(stats.lanesDeleted).toBe(1);
    expect(stats.orphaned).toBe(1);
    expect(lanes.has("lane-gone-plain")).toBe(false);
    expect(lanes.get("lane-gone-carrier")?.vendorId).toBe("vendor-7");
  });

  it("resets lane_step_id to NULL when the model loses the lane", async () => {
    const { executor, stepLane } = makeExecutor();
    await syncProcessLanes({
      tx: executor,
      processId: "proc-1",
      orgId: "org-1",
      userId: "user-1",
      bpmnXml: XML_OVERLAPPING_LANES,
      stepIdByBpmnElement: STEP_IDS,
    });
    expect(stepLane.get("step-pruefung")).not.toBeNull();

    const laneless = `<?xml version="1.0"?><bpmn:definitions
      xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d">
      <bpmn:process id="Proc_1"><bpmn:userTask id="Task_Pruefung"/></bpmn:process>
      </bpmn:definitions>`;
    const stats = await syncProcessLanes({
      tx: executor,
      processId: "proc-1",
      orgId: "org-1",
      userId: "user-1",
      bpmnXml: laneless,
      stepIdByBpmnElement: STEP_IDS,
    });
    expect(stats.stepsCleared).toBe(4);
    expect(stepLane.get("step-pruefung")).toBeNull();
  });
});

// ── Part D · no fourth write path without lane synchronisation ─────────────
//
// The finding of OP-002 was not "a function is missing" but "three write
// paths write `process_step` and none of them writes `process_lane`".
// A guard over the single location would not have seen the fourth path.
// This one checks the rule: **whoever writes steps from BPMN XML also
// writes lanes.**

describe("OP-002 · part D — every write path synchronises lanes", () => {
  const API_ROOT = join(__dirname, "../../app/api/v1/processes");

  function routeFiles(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) routeFiles(p, out);
      else if (entry.name === "route.ts") out.push(p);
    }
    return out;
  }

  it("every route under /processes that writes process_step from BPMN XML calls the synchronisation", () => {
    const offenders: string[] = [];
    for (const file of routeFiles(API_ROOT)) {
      const src = readFileSync(file, "utf8");
      const writesSteps =
        /parseBpmnXml\(/.test(src) || /promoteWorkingVersion\(\{/.test(src);
      if (!writesSteps) continue;
      if (/\b(syncProcessLanes|syncLanesFromCurrentVersion)\(\{/.test(src))
        continue;
      offenders.push(relative(API_ROOT, file));
    }
    expect(offenders).toEqual([]);
  });

  it("the synchronisation runs inside the audit transaction, not next to it", () => {
    // `withAuditContext` opens the transaction in which the audit trigger
    // finds its actor. A call outside it would write lanes without an
    // originator into an audited table.
    for (const file of routeFiles(API_ROOT)) {
      const src = readFileSync(file, "utf8");
      // Check for the CALL, not for the word: the read route
      // `lanes/route.ts` mentions `syncProcessLanes` in a comment and
      // needs no audit frame because it writes nothing.
      if (!/\b(syncProcessLanes|syncLanesFromCurrentVersion)\(\{/.test(src))
        continue;
      expect(src, relative(API_ROOT, file)).toMatch(/withAuditContext/);
    }
  });

  /**
   * Handover list. `promoteWorkingVersion()` in
   * `apps/web/src/lib/process-working-version.ts` synchronises `process_step`
   * itself, but not `process_lane` — the file lies outside the file
   * ownership of this wave. Both calling routes catch up on that immediately
   * afterwards (see above). If the synchronisation is one day moved into the
   * library function, this entry MUST disappear — an exception list that
   * cannot shrink is not one.
   */
  it("the known gap in lib/process-working-version.ts still exists — and only it", () => {
    const lib = readFileSync(
      join(__dirname, "../../lib/process-working-version.ts"),
      "utf8",
    );
    expect(/parseBpmnXml/.test(lib)).toBe(true);
    expect(/syncProcessLanes/.test(lib)).toBe(false);
  });
});
