import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { laneRefs, openSession } from "./helpers/harness";
import { COLLABORATION, NESTED_LANES } from "./helpers/fixtures";
import { childLanes } from "../../src/modeling/lanes";
import type { BpmnConnection, BpmnShape } from "../../src/modeling/types";

/**
 * Geometry guard — Wave 2a, OP-040 / OP-041 / OP-042.
 *
 * Three items from `STUFE2-A1-MODELING.md` §7 ("only partially viable") that
 * have one thing in common: **the result is visibly wrong and still valid**,
 * which is why no invariant catches them. A label at the old position, a
 * child lane sticking out of its parent lane, and a waypoint outside its
 * container are all three well-formed BPMN.
 */

const CORPUS = join(import.meta.dirname, "..", "corpus");

function corpus(name: string): string {
  return readFileSync(join(CORPUS, `${name}.bpmn`), "utf8");
}

describe("OP-040 — `moveShape` takes label and attachers along", () => {
  it("moves the external label of an event along", async () => {
    // Cross-check: in `BpmnModeling.moveShape` remove the branch that
    // redirects to `moveElements` — then `label.x` stays at 250 while the
    // event moves to 400.
    const session = await openSession(corpus("synth-all-event-types"));
    const event = session.shape("E_Start_Message");
    const label = event.label as BpmnShape | undefined;
    expect(
      label,
      "the fixture needs an element with an external label",
    ).toBeDefined();
    const before = { x: (label as BpmnShape).x, y: (label as BpmnShape).y };

    session.modeling.moveShape(event as never, { x: 120, y: 40 } as never);

    expect((label as BpmnShape).x).toBe(before.x + 120);
    expect((label as BpmnShape).y).toBe(before.y + 40);
    session.assertInvariants("after moveShape with label");
    session.destroy();
  });

  it("moves the attachers of a host along", async () => {
    const session = await openSession(corpus("synth-boundary-events"));
    const host = session.shape("Task_Freigabe");
    const boundary = session.shape("Boundary_Timer");
    expect(boundary.host?.id).toBe("Task_Freigabe");
    const before = { x: boundary.x, y: boundary.y };

    session.modeling.moveShape(host as never, { x: 60, y: -30 } as never);

    expect(boundary.x).toBe(before.x + 60);
    expect(boundary.y).toBe(before.y - 30);
    session.assertInvariants("after moveShape with attacher");
    session.destroy();
  });

  it("sends a shape without attachments down the simple path unchanged", async () => {
    // The redirect must not become an end in itself: a shape without a label
    // and without attachers should still produce exactly one command, so
    // that an undo still goes back exactly one step.
    const session = await openSession(corpus("repo-prd-sales-with-gateway"));
    const shape = session.shape("Task_qualify");
    expect(shape.labels.length).toBe(0);
    expect(shape.attachers.length).toBe(0);
    const before = shape.x;
    session.modeling.moveShape(shape as never, { x: 10, y: 10 } as never);
    expect(shape.x).toBe(before + 10);
    // **One** undo is enough: the redirect must not produce a composite
    // command for every shape.
    session.commandStack.undo();
    expect(shape.x).toBe(before);
    session.assertInvariants("after undoing a simple move");
    session.destroy();
  });
});

describe("OP-041 — child lanes grow with their parent lane", () => {
  it("distributes the new height of a lane across its child lanes without gaps", async () => {
    // Cross-check: unregister `LaneResizeBehavior` from `modeling/index.ts` —
    // `Lane_Innen1`/`Lane_Innen2` then stay at 100 px while `Lane_Aussen`
    // grows to 300, and 100 px of the parent lane no longer belong to any
    // child lane. A node there loses its `flowNodeRef`.
    const session = await openSession(NESTED_LANES);
    const outer = session.shape("Lane_Aussen");
    expect(outer.height).toBe(200);

    session.modeling.resizeShape(
      outer as never,
      {
        x: outer.x,
        y: outer.y,
        width: outer.width,
        height: 300,
      } as never,
    );

    const inner = childLanes(outer).sort((a, b) => a.y - b.y);
    expect(inner.map((lane) => lane.id)).toEqual([
      "Lane_Innen1",
      "Lane_Innen2",
    ]);
    // Gap-free and congruent with the parent lane: that is the property it
    // all hinges on.
    expect(inner[0]?.y).toBe(outer.y);
    expect((inner[0]?.y ?? 0) + (inner[0]?.height ?? 0)).toBe(inner[1]?.y);
    expect((inner[1]?.y ?? 0) + (inner[1]?.height ?? 0)).toBe(
      outer.y + outer.height,
    );
    // In the previous ratio (100:100) — both the same height.
    expect(inner[0]?.height).toBe(150);
    expect(inner[1]?.height).toBe(150);
    session.assertInvariants("after enlarging a lane with children");
    session.destroy();
  });

  it("pulls the child lanes back on undo", async () => {
    const session = await openSession(NESTED_LANES);
    const outer = session.shape("Lane_Aussen");
    session.modeling.resizeShape(
      outer as never,
      {
        x: outer.x,
        y: outer.y,
        width: outer.width,
        height: 300,
      } as never,
    );
    session.commandStack.undo();
    const inner = childLanes(outer).sort((a, b) => a.y - b.y);
    expect(inner[0]?.height).toBe(100);
    expect(inner[1]?.height).toBe(100);
    session.assertInvariants("after the undo");
    session.destroy();
  });

  it("leaves a lane without children alone", async () => {
    const session = await openSession(NESTED_LANES);
    const leaf = session.shape("Lane_Unten");
    expect(childLanes(leaf).length).toBe(0);
    session.modeling.resizeShape(
      leaf as never,
      {
        x: leaf.x,
        y: leaf.y,
        width: leaf.width,
        height: 160,
      } as never,
    );
    expect(leaf.height).toBe(160);
    session.assertInvariants("after enlarging a leaf lane");
    session.destroy();
  });
});

describe("OP-024 — lane contents move with their lane", () => {
  it("keeps the lane assignment when the pool grows", async () => {
    // [ARCTOS-FULL-2026-08-31 · OP-024] The registry entry says "5 px"; the
    // measurement shows something different. `Participant_Bank` from 260 to
    // 390 px: before, `Task_Bank_Entscheiden` belonged to `Lane_Genehmigung`,
    // afterwards to `Lane_Sachbearbeitung` — because the lane edge moved away
    // under the node and `syncLaneMembership` recomputes membership from the
    // geometry. In this product the lane says **who** performs the step. A
    // resize somewhere else must not change that.
    //
    // Cross-check: remove the `else` branch with `moveLaneContents` in
    // `redistributeLanes` — `Task_Bank_Entscheiden` is then in
    // `Lane_Sachbearbeitung` again, and `End_Bank` (y=252) lies above the top
    // edge of its own lane (y=275).
    const session = await openSession(
      corpus("synth-collaboration-pools-lanes"),
    );
    const pool = session.shape("Participant_Bank");
    const before = laneRefs(session, "Lane_Genehmigung").sort();
    expect(before).toEqual(["End_Bank", "Task_Bank_Entscheiden"]);

    session.modeling.resizeShape(
      pool as never,
      {
        x: pool.x,
        y: pool.y,
        width: pool.width,
        height: pool.height + 130,
      } as never,
    );

    expect(laneRefs(session, "Lane_Genehmigung").sort()).toEqual(before);
    expect(laneRefs(session, "Lane_Sachbearbeitung").sort()).toEqual([
      "Start_Bank",
      "Task_Bank_Pruefen",
    ]);
    // And afterwards the node also lies geometrically in its lane.
    const lane = session.shape("Lane_Genehmigung");
    const end = session.shape("End_Bank");
    expect(end.y).toBeGreaterThanOrEqual(lane.y);
    expect(end.y + end.height).toBeLessThanOrEqual(lane.y + lane.height);
    session.assertInvariants("after the pool growth");
    session.destroy();
  });

  it("reverts the content shift on undo", async () => {
    const session = await openSession(
      corpus("synth-collaboration-pools-lanes"),
    );
    const pool = session.shape("Participant_Bank");
    const before = session.shape("End_Bank").y;
    session.modeling.resizeShape(
      pool as never,
      {
        x: pool.x,
        y: pool.y,
        width: pool.width,
        height: pool.height + 130,
      } as never,
    );
    expect(session.shape("End_Bank").y).not.toBe(before);
    session.commandStack.undo();
    expect(session.shape("End_Bank").y).toBe(before);
    session.assertInvariants("after the undo");
    session.destroy();
  });
});

describe("OP-042 — `connection.move` across container boundaries", () => {
  it("updates `flowElements` and keeps the waypoints absolute", async () => {
    // [ARCTOS-FULL-2026-08-31 · OP-042] The registry entry reads: "updates
    // `flowElements`, but the waypoints are not re-relativised".
    //
    // Re-measured, this is **not a defect but the specification.** BPMN DI
    // has no container-relative coordinates: the `dc:Point` of a
    // `bpmndi:BPMNEdge` is in the coordinate system of the `BPMNPlane`, and
    // there is one `BPMNPlane` per diagram level, not per subprocess
    // rectangle. "Relativising" an edge on a container change would mean
    // shifting its waypoints by the origin of the new container — afterwards
    // it would be at a different position in the picture than before,
    // without anyone having moved it. The report `STUFE2-A1-MODELING.md`
    // §7.10 says so itself ("BPMN DI is absolute, so correct in that
    // respect") and records that the case was never observed in the corpus.
    //
    // What was missing is not the conversion but the **guard**: that a
    // container change takes the edge along semantically and the geometry
    // stays consistent while doing so. That is exactly what is here.
    const session = await openSession(COLLABORATION);
    const flow = session.connection("Sub_Flow") as unknown as BpmnConnection;
    const start = session.shape("Sub_Start");
    const end = session.shape("Sub_End");
    const lane = session.shape("Lane_A1");

    expect(semanticParentId(flow)).toBe("Sub_A");
    const before = flow.waypoints.map((point) => ({ x: point.x, y: point.y }));
    const delta = { x: 20, y: -140 };

    session.modeling.moveElements(
      [start, end, flow] as never,
      delta as never,
      lane as never,
    );

    // (1) The semantic container has been updated.
    expect(semanticParentId(flow)).toBe("Process_A");
    // (2) The waypoints have moved by the same delta as the shapes —
    //     absolute, not relative. Relativisation would produce a jump here by
    //     the origin of `Sub_A` (290/230).
    expect(flow.waypoints.map((p) => ({ x: p.x, y: p.y }))).toEqual(
      before.map((p) => ({ x: p.x + delta.x, y: p.y + delta.y })),
    );
    // (3) And they still dock at their end points.
    expect(touches(flow.waypoints[0] as { x: number; y: number }, start)).toBe(
      true,
    );
    expect(
      touches(
        flow.waypoints[flow.waypoints.length - 1] as { x: number; y: number },
        end,
      ),
    ).toBe(true);
    session.assertInvariants("after an edge changed container");
    session.destroy();
  });
});

/** The `bpmn:Process`/`bpmn:SubProcess` in whose `flowElements` the element sits. */
function semanticParentId(element: BpmnConnection): string | undefined {
  const parent = (element.businessObject as { $parent?: { id?: unknown } })
    .$parent;
  return typeof parent?.id === "string" ? parent.id : undefined;
}

/** Does the point lie on or in the shape (tolerance 1 px)? */
function touches(point: { x: number; y: number }, shape: BpmnShape): boolean {
  return (
    point.x >= shape.x - 1 &&
    point.x <= shape.x + shape.width + 1 &&
    point.y >= shape.y - 1 &&
    point.y <= shape.y + shape.height + 1
  );
}
