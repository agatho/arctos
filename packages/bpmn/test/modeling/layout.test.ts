import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openSession } from "./helpers/harness";
import {
  isDirectionHorizontal,
  manhattanOptions,
  preferredLayouts,
} from "../../src/modeling/BpmnLayouter";
import { fixImportDockings, lineIntersect } from "../../src/modeling/docking";
import type {
  BpmnConnection,
  BpmnShape,
  Point,
} from "../../src/modeling/types";

/**
 * Guards of edge routing — Wave 2a, OP-020 / OP-021 / OP-039.
 *
 * Three defects, three kinds of check:
 *
 *  1. **The decision table** (OP-020). The default for sequence flows was
 *     `["straight", "h:h"]`. In `ManhattanLayout`, `"straight"` is not a
 *     refinement but a precedence: it pulls axis-overlapping shapes onto a
 *     common axis and turns every multi-segment route into a two-point
 *     straight line. Measured, `waypoints/bpmn:SequenceFlow/count` in the
 *     comparison run fell from 34 to 9 through this alone. The table is
 *     checked directly here, because otherwise it quietly loses an entry
 *     again.
 *
 *  2. **The logical docking point** (OP-021). Imported DI knows no
 *     `original`; without it, every edge repair keeps calculating with the
 *     cropped point, and the docking point wanders with every edit. Checked
 *     against real numbers: anchor on the centre axis, exit on the contour.
 *
 *  3. **The vertical half** (OP-039). The corpus had no vertical pool;
 *     `synth-vertical-pool-lanes.bpmn` is one. Checked: that the table really
 *     swaps the axes and is not merely named that way.
 *
 * The counter-check for each block is named in the comment: which line has to
 * be reverted for exactly this test to turn red.
 */

const CORPUS = join(import.meta.dirname, "..", "corpus");

function corpus(name: string): string {
  return readFileSync(join(CORPUS, `${name}.bpmn`), "utf8");
}

describe("OP-020 — the decision table of edge routing", () => {
  it("routes an ordinary sequence flow horizontally and **not** straight", async () => {
    // Counter-check: reset `default: ["h:h"]` to `["straight", "h:h"]` —
    // this test turns red, and in the comparison run
    // `waypoints/bpmn:SequenceFlow/count` climbs back from 1 to 9.
    const session = await openSession(corpus("repo-prd-sales-with-gateway"));
    const flow = session.connection("Flow_1") as unknown as BpmnConnection;
    const layouts = preferredLayouts(flow);
    expect(layouts).toEqual(["h:h"]);
    expect(layouts).not.toContain("straight");
    session.destroy();
  });

  it("leaves a gateway vertically and enters one horizontally", async () => {
    // The typical diamond branch. Before, these two rows of the table did not
    // exist at all — every gateway edge ran `h:h` and hit the diamond at the
    // tip instead of at the flank.
    const session = await openSession(corpus("repo-prd-sales-with-gateway"));
    const outgoing = session.connection(
      "Flow_yes",
    ) as unknown as BpmnConnection;
    const incoming = session.connection("Flow_2") as unknown as BpmnConnection;
    expect(outgoing.source?.type).toBe("bpmn:ExclusiveGateway");
    expect(preferredLayouts(outgoing)).toEqual(["v:h"]);
    expect(incoming.target?.type).toBe("bpmn:ExclusiveGateway");
    expect(preferredLayouts(incoming)).toEqual(["h:v"]);
    session.destroy();
  });

  it("keeps the docking point of the other end on an expanded sub-process", () => {
    // `preserveDocking` did not exist before. Without it, growing a container
    // re-routes every adjacent edge — exactly what the auto-resize from
    // stage D triggers. The case is a stub and not a corpus document because
    // **no** corpus document has a sequence flow on an expanded subprocess:
    // `synth-boundary-events` and `synth-nested-subprocesses` collapse their
    // subprocesses (`isExpanded="false"`), and the only expanded one in the
    // corpus (`E_EventSub`) is attached to no edge. That is itself a finding
    // and is recorded as such in the log.
    const sub = shapeStub("Sub", 100, 100, 350, 200, "bpmn:SubProcess");
    const task = shapeStub("T", 600, 140, 100, 80);
    const flow = {
      id: "F",
      type: "bpmn:SequenceFlow",
      businessObject: { $type: "bpmn:SequenceFlow", id: "F" },
      waypoints: [
        { x: 450, y: 200 },
        { x: 600, y: 180 },
      ],
      source: sub,
      target: task,
    } as unknown as BpmnConnection;

    const fromSub = manhattanOptions(flow, sub, task, { x: 600, y: 180 });
    expect(fromSub?.preferredLayouts).toEqual(["straight", "h:h"]);
    expect(fromSub?.preserveDocking).toBe("target");

    // The other way round: if the edge points **into** the subprocess, the
    // docking point on the opposite side wins, i.e. `source`.
    const intoSub = manhattanOptions(flow, task, sub, { x: 450, y: 200 });
    expect(intoSub?.preserveDocking).toBe("source");
  });

  it("keeps an association straight and keeps its intermediate points", async () => {
    const session = await openSession(
      corpus("synth-data-objects-and-artifacts"),
    );
    const association = session
      .get<{ getAll(): unknown[] }>("elementRegistry")
      .getAll()
      .find(
        (element) => (element as BpmnConnection).type === "bpmn:Association",
      ) as BpmnConnection | undefined;
    expect(association).toBeDefined();
    expect(preferredLayouts(association as BpmnConnection)).toEqual([
      "straight",
    ]);
    session.destroy();
  });
});

describe("OP-021 — the logical docking point of imported edges", () => {
  it("adds `original` on both ends, on the shape's centre axis", async () => {
    // Measured on `synth-foreign-camunda-extensions`: FF_1 runs from the
    // start event (152…188 × 102…138, centre 170/120) to the activity
    // (240…340 × 80…160, centre 290/120). The DI puts the drawn points on the
    // contours (188,120) and (240,120); the logical anchors are the two
    // centre points.
    const session = await openSession(
      corpus("synth-foreign-camunda-extensions"),
    );
    const flow = session.connection("FF_1") as unknown as BpmnConnection;
    const points = flow.waypoints as (Point & { original?: Point })[];
    expect(points[0]).toMatchObject({ x: 188, y: 120 });
    expect(points[0]?.original).toEqual({ x: 170, y: 120 });
    expect(points[points.length - 1]).toMatchObject({ x: 240, y: 120 });
    expect(points[points.length - 1]?.original).toEqual({ x: 290, y: 120 });
    session.destroy();
  });

  it("leaves a shape after a move at the middle of its side, not at the corner", async () => {
    // Counter-check: remove the call `fixImportDockings(connection)` in
    // `importer.ts` — then this reads (188,138) again, the bottom
    // **right corner** of a circle's bounding box, and in the comparison run
    // `waypoints/bpmn:SequenceFlow/position` climbs from 2 to 25.
    const session = await openSession(
      corpus("synth-foreign-camunda-extensions"),
    );
    // Drag F_Task down and to the left; F_Start stays put. The edge must then
    // leave the start event downwards.
    const task = session.shape("F_Task");
    session.modeling.moveElements([task] as never, { x: -140, y: 420 });
    const flow = session.connection("FF_1") as unknown as BpmnConnection;
    const start = flow.waypoints[0] as Point;
    expect(start).toMatchObject({ x: 170, y: 138 });
    session.destroy();
  });

  it("does not overwrite an existing `original`", () => {
    const source: BpmnShape = shapeStub("S", 0, 0, 100, 80);
    const target: BpmnShape = shapeStub("T", 300, 0, 100, 80);
    const kept = { x: 100, y: 40, original: { x: 7, y: 7 } };
    const connection = {
      id: "C",
      waypoints: [kept, { x: 300, y: 40 }],
      source,
      target,
    } as unknown as BpmnConnection;
    fixImportDockings(connection);
    expect((connection.waypoints[0] as { original?: Point }).original).toEqual({
      x: 7,
      y: 7,
    });
  });

  it("leaves parallel lines without an intersection alone", () => {
    // For an edge running exactly on the centre line, the calculation must
    // not return an invented point — `undefined` is the right answer, and the
    // caller then falls back to the drawn point.
    expect(
      lineIntersect(
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 0, y: 5 },
        { x: 10, y: 5 },
      ),
    ).toBeUndefined();
  });
});

describe("OP-039 — vertical pools", () => {
  it("detects the reading direction from the pool, not from the element", async () => {
    const session = await openSession(corpus("synth-vertical-pool-lanes"));
    expect(isDirectionHorizontal(session.shape("Task_Pruefen"))).toBe(false);
    expect(isDirectionHorizontal(session.shape("Task_Einreichen"))).toBe(false);
    session.destroy();
  });

  it("keeps a plain process without a pool horizontal", async () => {
    const session = await openSession(corpus("repo-prd-sales-with-gateway"));
    expect(isDirectionHorizontal(session.shape("Task_qualify"))).toBe(true);
    session.destroy();
  });

  it("swaps the table's axes in a vertical pool", async () => {
    // Counter-check: in `manhattanOptions` replace `VERTICAL_LAYOUTS` with
    // `HORIZONTAL_LAYOUTS` — all three expectations flip to their horizontal
    // counterparts, and the diagram would get edges running across its own
    // reading direction.
    const session = await openSession(corpus("synth-vertical-pool-lanes"));
    const plain = session.connection("Flow_V1") as unknown as BpmnConnection;
    const toGateway = session.connection(
      "Flow_V2",
    ) as unknown as BpmnConnection;
    const fromGateway = session.connection(
      "Flow_V3",
    ) as unknown as BpmnConnection;
    expect(preferredLayouts(plain)).toEqual(["v:v"]);
    expect(preferredLayouts(toGateway)).toEqual(["v:h"]);
    expect(preferredLayouts(fromGateway)).toEqual(["h:v"]);
    session.destroy();
  });

  it("routes a message flow between vertical pools horizontally", async () => {
    // The message flow should cross the pool boundary at a right angle.
    // With vertical pools the boundary is vertical, so the edge is
    // horizontal — the opposite of the horizontal case.
    const session = await openSession(corpus("synth-vertical-pool-lanes"));
    const message = session.connection(
      "MessageFlow_V1",
    ) as unknown as BpmnConnection;
    expect(preferredLayouts(message)).toEqual(["straight", "h:h"]);
    session.destroy();
  });

  it("routes an edge horizontally out of a boundary event attached at the side", async () => {
    // `Boundary_Frist` sits centred on the **right** edge of `Task_Pruefen`
    // (257…293 × 282…318 on 175…275 × 260…340). The edge must leave to the
    // right, otherwise it would run through its own host.
    const session = await openSession(corpus("synth-vertical-pool-lanes"));
    const escape = session.connection("Flow_V5") as unknown as BpmnConnection;
    expect(preferredLayouts(escape)[0]?.startsWith("r:")).toBe(true);
    session.destroy();
  });

  it("survives an edit in a vertical pool with all invariants", async () => {
    // The actual purpose of the new corpus document: until now not a single
    // operation of this layer had ever run against a vertical pool.
    const session = await openSession(corpus("synth-vertical-pool-lanes"));
    session.modeling.moveElements([session.shape("Task_Bescheiden")] as never, {
      x: 0,
      y: 40,
    });
    session.assertInvariants("after the move in the vertical pool");
    session.modeling.moveElements([session.shape("Task_Pruefen")] as never, {
      x: 20,
      y: -20,
    });
    session.assertInvariants("after the move with attacher");
    session.commandStack.undo();
    session.assertInvariants("after the undo");
    session.commandStack.undo();
    session.assertInvariants("after the second undo");
    session.destroy();
  });
});

function shapeStub(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  type = "bpmn:Task",
): BpmnShape {
  return {
    id,
    type,
    businessObject: { $type: type, id } as never,
    x,
    y,
    width,
    height,
    children: [],
    attachers: [],
    incoming: [],
    outgoing: [],
    labels: [],
  } as unknown as BpmnShape;
}
