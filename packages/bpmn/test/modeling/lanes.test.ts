import { describe, expect, it } from "vitest";
import { laneRefs, openSession, operate } from "./helpers/harness";
import {
  COLLABORATION,
  NESTED_LANES,
  SIMPLE_PROCESS,
} from "./helpers/fixtures";
import type { Bounds } from "../../src/modeling/types";
import { childLanes, laneFor, semanticLanesOf } from "../../src/modeling/lanes";
import { boOf } from "../../src/modeling/util";
import type { BpmnShape } from "../../src/modeling/types";

/**
 * Lane handling (assignment item 4).
 *
 * The interesting assurances are not the geometry but the **membership**:
 * that after every restructuring `flowNodeRef` has exactly one entry per
 * node, on the right level, in the right process. The invariants
 * `LANE_REF_DUPLICATE` and `LANE_REF_FOREIGN_PROCESS` check that after every
 * operation; the `expect` calls here check that the assignment is also
 * correct *in substance*.
 */

function poolHeight(session: Awaited<ReturnType<typeof openSession>>): number {
  return session.shape("Pool_A").height;
}

describe("lane.add", () => {
  it("inserts a lane, enlarges the pool and pushes the siblings", async () => {
    const session = await openSession(COLLABORATION);
    const before = poolHeight(session);
    const laneCountBefore = childLanes(session.shape("Pool_A")).length;

    operate(
      session,
      "lane.add (bottom)",
      () => {
        session.modeling.addLane(session.shape("Lane_A2"), "bottom");
      },
      {
        after: () => {
          expect(childLanes(session.shape("Pool_A"))).toHaveLength(
            laneCountBefore + 1,
          );
          expect(poolHeight(session)).toBeGreaterThan(before);
        },
        afterUndo: () => {
          expect(childLanes(session.shape("Pool_A"))).toHaveLength(
            laneCountBefore,
          );
          expect(poolHeight(session)).toBe(before);
        },
      },
    );
    session.destroy();
  });

  it("puts the new lane semantically into the process's LaneSet", async () => {
    const session = await openSession(COLLABORATION);
    const process = boOf(session.shape("Pool_A"))!["processRef"] as never;
    const before = semanticLanesOf(process).length;

    operate(session, "lane.add (LaneSet)", () => {
      session.modeling.addLane(session.shape("Lane_A1"), "top");
    });

    expect(semanticLanesOf(process)).toHaveLength(before + 1);
    session.destroy();
  });

  it("pushes the nodes below the insertion point along", async () => {
    const session = await openSession(COLLABORATION);
    const subBefore = session.shape("Sub_A").y;

    operate(
      session,
      "lane.add (push nodes along)",
      () => {
        session.modeling.addLane(session.shape("Lane_A1"), "top");
      },
      {
        after: () => {
          expect(session.shape("Sub_A").y).toBeGreaterThan(subBefore);
          // The subprocess stays in its lane.
          expect(laneRefs(session, "Lane_A2")).toContain("Sub_A");
        },
      },
    );
    session.destroy();
  });
});

describe("lane.split", () => {
  it("splits a lane into equal strips and keeps the original id", async () => {
    const session = await openSession(COLLABORATION);
    const lane = session.shape("Lane_A2");
    const height = lane.height;

    operate(
      session,
      "lane.split",
      () => {
        session.modeling.splitLane(lane, 3);
      },
      {
        after: () => {
          const lanes = childLanes(session.shape("Pool_A"));
          expect(lanes).toHaveLength(4);
          expect(session.has("Lane_A2")).toBe(true);
          expect(session.shape("Lane_A2").height).toBeLessThan(height);
        },
        afterUndo: () => {
          expect(childLanes(session.shape("Pool_A"))).toHaveLength(2);
          expect(session.shape("Lane_A2").height).toBe(height);
        },
      },
    );
    session.destroy();
  });

  it("creates the first lanes in a pool without lanes", async () => {
    const session = await openSession(COLLABORATION);
    const pool = session.modeling.createShape(
      { type: "bpmn:Participant" },
      { x: 120, y: 700, width: 600, height: 250 } as Bounds as never,
      session.root() as never,
    ) as unknown as BpmnShape;
    session.assertInvariants("pool created");

    operate(
      session,
      "lane.split (first rebuild)",
      () => {
        session.modeling.splitLane(pool, 2);
      },
      {
        after: () => {
          expect(childLanes(pool)).toHaveLength(2);
        },
      },
    );
    session.destroy();
  });
});

describe("pool in a process diagram", () => {
  it("is allowed — the root change happens along the way", async () => {
    // This used to be a prohibition rule: the transition Process →
    // Collaboration had not been built, and a pool that appears in the editor
    // and is missing from the file would be worse than a "not possible". The
    // transition has since been built (`behaviors/ParticipantBehavior.ts`,
    // `test/modeling/participant.test.ts`), so the prohibition goes.
    const session = await openSession(SIMPLE_PROCESS);
    const rules = session.get<{ allowed(a: string, c?: unknown): unknown }>(
      "rules",
    );
    const pool = session
      .get<{ createShape: (attrs: unknown) => BpmnShape }>("elementFactory")
      .createShape({ type: "bpmn:Participant" });
    expect(
      rules.allowed("shape.create", { shape: pool, target: session.root() }),
    ).toBe(true);
    session.destroy();
  });

  it("stays forbidden in a container", async () => {
    const session = await openSession(COLLABORATION);
    const rules = session.get<{ allowed(a: string, c?: unknown): unknown }>(
      "rules",
    );
    const pool = session
      .get<{ createShape: (attrs: unknown) => BpmnShape }>("elementFactory")
      .createShape({ type: "bpmn:Participant" });
    expect(
      rules.allowed("shape.create", {
        shape: pool,
        target: session.shape("Sub_A"),
      }),
    ).toBe(false);
    session.destroy();
  });
});

describe("lane.remove", () => {
  it("removes the lane and lets the neighbouring lane grow into the gap", async () => {
    const session = await openSession(COLLABORATION);
    const lane1Height = session.shape("Lane_A1").height;

    operate(
      session,
      "lane.remove",
      () => {
        session.modeling.removeLane(session.shape("Lane_A2"));
      },
      {
        after: () => {
          expect(session.has("Lane_A2")).toBe(false);
          expect(session.shape("Lane_A1").height).toBeGreaterThan(lane1Height);
          // The subprocess was in Lane_A2 and now belongs to Lane_A1.
          expect(laneRefs(session, "Lane_A1")).toContain("Sub_A");
        },
        afterUndo: () => {
          expect(session.has("Lane_A2")).toBe(true);
          expect(laneRefs(session, "Lane_A2")).toContain("Sub_A");
          expect(laneRefs(session, "Lane_A1")).not.toContain("Sub_A");
        },
      },
    );
    session.destroy();
  });

  it("leaves the nodes in place — they belong to the process, not to the lane", async () => {
    const session = await openSession(COLLABORATION);

    operate(
      session,
      "lane.remove (nodes stay)",
      () => {
        session.modeling.removeLane(session.shape("Lane_A1"));
      },
      {
        after: () => {
          expect(session.has("Start_A")).toBe(true);
          expect(session.has("Task_A1")).toBe(true);
        },
      },
    );
    session.destroy();
  });
});

describe("lane membership", () => {
  it("finds the innermost lane that contains a node", async () => {
    const session = await openSession(COLLABORATION);
    const lane = laneFor(session.shape("Task_A1"));
    expect(lane?.id).toBe("Lane_A1");
    session.destroy();
  });

  it("enters a newly created node at once into the lane it lands in", async () => {
    const session = await openSession(COLLABORATION);

    const created = operate(session, "shape.create in Lane", () =>
      session.modeling.createShape(
        { type: "bpmn:Task" },
        { x: 600, y: 290 },
        session.shape("Pool_A") as never,
      ),
    ) as unknown as BpmnShape;

    expect(laneRefs(session, "Lane_A2")).toContain(created.id);
    expect(laneRefs(session, "Lane_A1")).not.toContain(created.id);
    session.destroy();
  });

  it("keeps a node in exactly one lane, even after moving back and forth several times", async () => {
    const session = await openSession(COLLABORATION);
    const task = session.shape("Task_A1");

    for (let round = 0; round < 3; round += 1) {
      operate(session, `lane shuttle ${String(round)} down`, () => {
        session.modeling.moveShape(
          task as never,
          { x: 0, y: 160 },
          task.parent as never,
        );
      });
      operate(session, `lane shuttle ${String(round)} up`, () => {
        session.modeling.moveShape(
          task as never,
          { x: 0, y: -160 },
          task.parent as never,
        );
      });
    }

    expect(laneRefs(session, "Lane_A1")).toContain("Task_A1");
    expect(laneRefs(session, "Lane_A2")).not.toContain("Task_A1");
    session.destroy();
  });

  it("takes a node out of all lanes when it leaves the pool", async () => {
    const session = await openSession(COLLABORATION);
    const start = session.shape("Start_A");

    operate(
      session,
      "shape.move (leave pool)",
      () => {
        session.modeling.moveShape(
          start as never,
          { x: 200, y: 160 },
          session.shape("Sub_A") as never,
        );
      },
      {
        after: () => {
          expect(laneRefs(session, "Lane_A1")).not.toContain("Start_A");
        },
        afterUndo: () => {
          expect(laneRefs(session, "Lane_A1")).toContain("Start_A");
        },
      },
    );
    session.destroy();
  });
});

describe("nested lanes", () => {
  it("attaches flowNodeRef to the innermost lane", async () => {
    const session = await openSession(NESTED_LANES);
    expect(laneRefs(session, "Lane_Innen1")).toEqual(["Task_N1"]);
    expect(laneRefs(session, "Lane_Innen2")).toEqual(["Task_N2"]);
    // The outer lane does **not** claim the nodes of its children.
    expect(laneRefs(session, "Lane_Aussen")).toEqual([]);
    expect(laneFor(session.shape("Task_N1"))?.id).toBe("Lane_Innen1");
    session.destroy();
  });

  it("lets the sibling lane grow when an inner lane is removed — not the pool", async () => {
    const session = await openSession(NESTED_LANES);
    const poolHeightBefore = session.shape("Pool_N").height;
    const outerHeightBefore = session.shape("Lane_Aussen").height;

    operate(
      session,
      "remove inner lane",
      () => {
        session.modeling.removeLane(session.shape("Lane_Innen1"));
      },
      {
        after: () => {
          expect(session.has("Lane_Innen1")).toBe(false);
          // The sibling lane fills the gap.
          expect(session.shape("Lane_Innen2").height).toBe(200);
          // Neither the pool nor the outer lane changes its size.
          expect(session.shape("Pool_N").height).toBe(poolHeightBefore);
          expect(session.shape("Lane_Aussen").height).toBe(outerHeightBefore);
          // The node of the removed lane now belongs to the sibling lane.
          expect(laneRefs(session, "Lane_Innen2").sort()).toEqual([
            "Task_N1",
            "Task_N2",
          ]);
        },
        afterUndo: () => {
          expect(session.has("Lane_Innen1")).toBe(true);
          expect(laneRefs(session, "Lane_Innen1")).toEqual(["Task_N1"]);
          expect(laneRefs(session, "Lane_Innen2")).toEqual(["Task_N2"]);
        },
      },
    );
    session.destroy();
  });

  it("shrinks nothing when the last lane of a level is removed", async () => {
    const session = await openSession(NESTED_LANES);
    session.modeling.removeLane(session.shape("Lane_Innen1"));
    session.assertInvariants("first inner lane gone");
    const outerBefore = session.shape("Lane_Aussen").height;
    const poolBefore = session.shape("Pool_N").height;

    operate(
      session,
      "remove last inner lane",
      () => {
        session.modeling.removeLane(session.shape("Lane_Innen2"));
      },
      {
        after: () => {
          // The outer lane loses its subdivision, not its size.
          expect(session.shape("Lane_Aussen").height).toBe(outerBefore);
          expect(session.shape("Pool_N").height).toBe(poolBefore);
          expect(childLanes(session.shape("Lane_Aussen"))).toHaveLength(0);
          // The nodes now hang off the outer lane.
          expect(laneRefs(session, "Lane_Aussen").sort()).toEqual([
            "Task_N1",
            "Task_N2",
          ]);
        },
      },
    );
    session.destroy();
  });

  it("keeps the pool size unchanged when its last lane is removed", async () => {
    const session = await openSession(NESTED_LANES);
    const poolBefore = { ...boundsOfShape(session.shape("Pool_N")) };

    session.modeling.removeLane(session.shape("Lane_Aussen"));
    session.assertInvariants("outer lane gone");
    session.modeling.removeLane(session.shape("Lane_Unten"));
    session.assertInvariants("last lane gone");

    expect(boundsOfShape(session.shape("Pool_N"))).toEqual(poolBefore);
    expect(childLanes(session.shape("Pool_N"))).toHaveLength(0);
    // The node that lay in the last lane is still there.
    expect(session.has("Task_N3")).toBe(true);
    session.destroy();
  });

  it("takes the child lanes along when an outer lane is removed", async () => {
    const session = await openSession(NESTED_LANES);

    operate(
      session,
      "remove outer lane with children",
      () => {
        session.modeling.removeLane(session.shape("Lane_Aussen"));
      },
      {
        after: () => {
          expect(session.has("Lane_Innen1")).toBe(false);
          expect(session.has("Lane_Innen2")).toBe(false);
          // The nodes stay — they belong to the process.
          expect(session.has("Task_N1")).toBe(true);
          expect(session.has("Task_N2")).toBe(true);
        },
        afterUndo: () => {
          expect(session.has("Lane_Innen1")).toBe(true);
          expect(laneRefs(session, "Lane_Innen1")).toEqual(["Task_N1"]);
        },
      },
    );
    session.destroy();
  });
});

function boundsOfShape(shape: BpmnShape): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  return { x: shape.x, y: shape.y, width: shape.width, height: shape.height };
}
