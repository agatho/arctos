import { describe, expect, it } from "vitest";
import {
  flowElementIds,
  laneRefs,
  openSession,
  operate,
} from "./helpers/harness";
import {
  BOUNDARY_PROCESS,
  COLLABORATION,
  DATA_PROCESS,
  SIMPLE_PROCESS,
} from "./helpers/fixtures";
import { boundsOf, waypointsOf } from "../../src/modeling/di";
import { boOf } from "../../src/modeling/util";
import type { BpmnShape } from "../../src/modeling/types";

/**
 * For **every** operation from item 2 of the assignment at least one test that
 * checks the invariants after the operation **and after undo**.
 *
 * That is done by `operate()` from the test bench: it executes, checks, undoes,
 * checks, redoes, checks. The individual `expect` calls below check the
 * *intent* of the operation — the consistency of the three trees is already
 * assured by the time `operate` returns.
 */

describe("shape.create", () => {
  it("creates node, DI and flowElements membership together", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const process = boOf(session.root());

    const shape = operate(session, "shape.create", () =>
      session.modeling.createShape(
        { type: "bpmn:ServiceTask", name: "Neu" },
        { x: 250, y: 400 },
        session.root() as never,
      ),
    ) as unknown as BpmnShape;

    expect(session.has(shape.id)).toBe(true);
    expect(boOf(shape)?.$type).toBe("bpmn:ServiceTask");
    expect(flowElementIds(process as never)).toContain(shape.id);
    expect(boundsOf(shape.di!)).toEqual({
      x: 200,
      y: 360,
      width: 100,
      height: 80,
    });
    session.destroy();
  });

  it("assigns IDs that are free across the whole document", async () => {
    const session = await openSession(COLLABORATION);
    const created = operate(session, "shape.create (id)", () =>
      session.modeling.createShape(
        { type: "bpmn:Task" },
        { x: 600, y: 130 },
        session.shape("Pool_A") as never,
      ),
    ) as unknown as BpmnShape;

    const all = session.elementRegistry.getAll().map((e) => e.id);
    expect(new Set(all).size).toBe(all.length);
    expect(created.id).not.toBe("Task_A1");
    expect(created.id).not.toBe("Task_B1");
    session.destroy();
  });

  it("puts a node in a sub-process into its flowElements", async () => {
    const session = await openSession(COLLABORATION);
    const sub = boOf(session.shape("Sub_A"));

    const created = operate(session, "shape.create (SubProcess)", () =>
      session.modeling.createShape(
        { type: "bpmn:Task" },
        { x: 460, y: 290 },
        session.shape("Sub_A") as never,
      ),
    ) as unknown as BpmnShape;

    expect(flowElementIds(sub as never)).toContain(created.id);
    session.destroy();
  });
});

describe("shape.move", () => {
  it("updates the DI bounds", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const task = session.shape("Task_1");

    operate(session, "shape.move", () => {
      session.modeling.moveShape(
        task as never,
        { x: 40, y: 25 },
        task.parent as never,
      );
    });

    expect(boundsOf(task.di!)).toEqual({
      x: 290,
      y: 183,
      width: 100,
      height: 80,
    });
    session.destroy();
  });

  it("only moves flowNodeRef on a lane change, not flowElements", async () => {
    const session = await openSession(COLLABORATION);
    const task = session.shape("Task_A1");
    const process = boOf(session.shape("Pool_A"))!["processRef"] as Record<
      string,
      unknown
    >;

    expect(laneRefs(session, "Lane_A1")).toContain("Task_A1");

    operate(
      session,
      "shape.move (lane change)",
      () => {
        // 150 px downwards: from Lane_A1 (y 60–210) into Lane_A2 (y 210–360)
        session.modeling.moveShape(
          task as never,
          { x: 0, y: 160 },
          task.parent as never,
        );
      },
      {
        after: () => {
          expect(laneRefs(session, "Lane_A2")).toContain("Task_A1");
          expect(laneRefs(session, "Lane_A1")).not.toContain("Task_A1");
          // flowElements stays unchanged on the process — the key point.
          expect(flowElementIds(process)).toContain("Task_A1");
        },
        afterUndo: () => {
          expect(laneRefs(session, "Lane_A1")).toContain("Task_A1");
          expect(laneRefs(session, "Lane_A2")).not.toContain("Task_A1");
        },
      },
    );
    session.destroy();
  });

  it("changes the flowElements container on a move into a sub-process", async () => {
    const session = await openSession(COLLABORATION);
    const start = session.shape("Start_A");
    const processA = boOf(session.shape("Pool_A"))!["processRef"] as Record<
      string,
      unknown
    >;
    const sub = boOf(session.shape("Sub_A")) as unknown as Record<
      string,
      unknown
    >;

    operate(
      session,
      "shape.move (sub-process change)",
      () => {
        session.modeling.moveShape(
          start as never,
          { x: 200, y: 160 },
          session.shape("Sub_A") as never,
        );
      },
      {
        after: () => {
          expect(flowElementIds(sub)).toContain("Start_A");
          expect(flowElementIds(processA)).not.toContain("Start_A");
        },
        afterUndo: () => {
          expect(flowElementIds(processA)).toContain("Start_A");
          expect(flowElementIds(sub)).not.toContain("Start_A");
        },
      },
    );
    session.destroy();
  });
});

describe("shape.delete", () => {
  it("removes node, DI, edges and lane references together", async () => {
    const session = await openSession(COLLABORATION);
    const process = boOf(session.shape("Pool_A"))!["processRef"] as Record<
      string,
      unknown
    >;

    operate(
      session,
      "shape.delete",
      () => {
        session.modeling.removeShape(session.shape("Task_A1") as never);
      },
      {
        after: () => {
          expect(session.has("Task_A1")).toBe(false);
          // The attached edges went with it …
          expect(session.has("Flow_A1")).toBe(false);
          expect(session.has("Flow_A2")).toBe(false);
          expect(session.has("Message_1")).toBe(false);
          // … and so did the lane reference.
          expect(laneRefs(session, "Lane_A1")).not.toContain("Task_A1");
          expect(flowElementIds(process)).not.toContain("Task_A1");
        },
        afterUndo: () => {
          expect(session.has("Task_A1")).toBe(true);
          expect(session.has("Flow_A1")).toBe(true);
          expect(laneRefs(session, "Lane_A1")).toContain("Task_A1");
        },
      },
    );
    session.destroy();
  });

  it("deletes the host's boundary event and its flow along with the host", async () => {
    const session = await openSession(BOUNDARY_PROCESS);

    operate(
      session,
      "shape.delete (host with boundary)",
      () => {
        session.modeling.removeShape(session.shape("Task_A") as never);
      },
      {
        after: () => {
          expect(session.has("Boundary_1")).toBe(false);
          expect(session.has("Flow_B")).toBe(false);
        },
        afterUndo: () => {
          expect(session.has("Boundary_1")).toBe(true);
          expect(boOf(session.shape("Boundary_1"))?.["attachedToRef"]).toBe(
            boOf(session.shape("Task_A")),
          );
        },
      },
    );
    session.destroy();
  });

  it("clears the default flow when it is deleted", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const gateway = boOf(session.shape("Gateway_1"));
    expect(gateway?.["default"]).toBe(boOf(session.connection("Flow_3")));

    operate(
      session,
      "connection.delete (default)",
      () => {
        session.modeling.removeConnection(
          session.connection("Flow_3") as never,
        );
      },
      {
        after: () => {
          expect(gateway?.["default"]).toBeUndefined();
        },
        afterUndo: () => {
          expect(gateway?.["default"]).toBe(boOf(session.connection("Flow_3")));
        },
      },
    );
    session.destroy();
  });
});

describe("shape.resize", () => {
  it("updates the DI bounds", async () => {
    const session = await openSession(COLLABORATION);
    const sub = session.shape("Sub_A");

    operate(session, "shape.resize", () => {
      session.modeling.resizeShape(sub as never, {
        x: 290,
        y: 230,
        width: 400,
        height: 160,
      });
    });

    expect(boundsOf(sub.di!)).toEqual({
      x: 290,
      y: 230,
      width: 400,
      height: 160,
    });
    session.destroy();
  });

  it("keeps a boundary event on the host's border when shrinking", async () => {
    const session = await openSession(BOUNDARY_PROCESS);
    const host = session.shape("Task_A");
    const boundary = session.shape("Boundary_1");

    operate(
      session,
      "shape.resize (boundary on the border)",
      () => {
        session.modeling.resizeShape(host as never, {
          x: 200,
          y: 120,
          width: 100,
          height: 50,
        });
      },
      {
        after: () => {
          const centerY = boundary.y + boundary.height / 2;
          const bottom = host.y + host.height;
          expect(Math.abs(centerY - bottom)).toBeLessThanOrEqual(1);
        },
      },
    );
    session.destroy();
  });
});

describe("shape.toggleCollapse", () => {
  it("updates isExpanded in the DI", async () => {
    const session = await openSession(COLLABORATION);
    const sub = session.shape("Sub_A");
    expect(sub.di?.["isExpanded"]).toBe(true);

    operate(
      session,
      "shape.toggleCollapse",
      () => {
        session.modeling.toggleCollapse(sub as never);
      },
      {
        after: () => {
          expect(sub.collapsed).toBe(true);
          expect(sub.di?.["isExpanded"]).toBe(false);
        },
        afterUndo: () => {
          expect(sub.di?.["isExpanded"]).toBe(true);
        },
      },
    );
    session.destroy();
  });
});

describe("connection.create", () => {
  it("wires sourceRef/targetRef, both lists, flowElements and DI", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const start = session.shape("StartEvent_1");
    const gateway = session.shape("Gateway_1");
    const process = boOf(session.root()) as unknown as Record<string, unknown>;

    // First cut the existing path so that a new edge makes sense.
    session.modeling.removeConnection(session.connection("Flow_1") as never);
    session.assertInvariants("preparation");

    const connection = operate(session, "connection.create", () =>
      session.modeling.connect(start, gateway),
    );

    const bo = boOf(connection)!;
    expect(bo.$type).toBe("bpmn:SequenceFlow");
    expect(bo["sourceRef"]).toBe(boOf(start));
    expect(bo["targetRef"]).toBe(boOf(gateway));
    expect(flowElementIds(process)).toContain(connection.id);
    expect(waypointsOf(connection.di!).length).toBeGreaterThanOrEqual(2);
    session.destroy();
  });

  it("creates a message flow instead of a sequence flow between pools", async () => {
    const session = await openSession(COLLABORATION);
    const collaboration = boOf(session.root()) as unknown as Record<
      string,
      unknown
    >;

    // The source is an **activity**, no longer `Start_A`: since the direction
    // check (STUFE2-D) a start event may not send a message — it catches one.
    // The case this test means is the ordinary message flow between two
    // pools.
    const connection = operate(session, "connection.create (MessageFlow)", () =>
      session.modeling.connect(
        session.shape("Task_A1"),
        session.shape("Task_B1"),
      ),
    );

    expect(boOf(connection)?.$type).toBe("bpmn:MessageFlow");
    const flows = collaboration["messageFlows"] as Array<{ id?: string }>;
    expect(flows.map((f) => f.id)).toContain(connection.id);
    session.destroy();
  });

  it("creates a data association between activity and data object", async () => {
    const session = await openSession(DATA_PROCESS);

    const connection = operate(
      session,
      "connection.create (DataAssociation)",
      () =>
        session.modeling.connect(
          session.shape("Task_D"),
          session.shape("Data_1"),
        ),
    );

    expect(boOf(connection)?.$type).toBe("bpmn:DataOutputAssociation");
    const task = boOf(session.shape("Task_D"))!;
    expect(
      (task["dataOutputAssociations"] as Array<{ id?: string }>).map(
        (a) => a.id,
      ),
    ).toContain(connection.id);
    session.destroy();
  });
});

describe("connection.delete", () => {
  it("detaches both lists and the DI", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const start = boOf(session.shape("StartEvent_1"))!;
    const task = boOf(session.shape("Task_1"))!;

    operate(
      session,
      "connection.delete",
      () => {
        session.modeling.removeConnection(
          session.connection("Flow_1") as never,
        );
      },
      {
        after: () => {
          expect((start["outgoing"] as unknown[]) ?? []).toHaveLength(0);
          expect((task["incoming"] as unknown[]) ?? []).toHaveLength(0);
        },
        afterUndo: () => {
          expect((start["outgoing"] as unknown[]).length).toBe(1);
          expect((task["incoming"] as unknown[]).length).toBe(1);
        },
      },
    );
    session.destroy();
  });
});

describe("connection.reconnect", () => {
  it("moves sourceRef and both lists", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const flow = session.connection("Flow_3");
    const gateway = boOf(session.shape("Gateway_1"))!;
    const task = boOf(session.shape("Task_1"))!;

    // Establish the precondition: Task_1 may still receive an outgoing flow.
    operate(
      session,
      "connection.reconnect (source)",
      () => {
        session.modeling.reconnectStart(
          flow as never,
          session.shape("Task_1") as never,
          { x: 350, y: 198 },
        );
      },
      {
        after: () => {
          expect(boOf(flow)?.["sourceRef"]).toBe(task);
          expect((gateway["outgoing"] as unknown[]) ?? []).not.toContain(
            boOf(flow),
          );
          expect(task["outgoing"] as unknown[]).toContain(boOf(flow));
          // The gateway's default reference goes with it — otherwise it points
          // to a flow that no longer leaves the gateway.
          expect(gateway["default"]).toBeUndefined();
        },
        afterUndo: () => {
          expect(boOf(flow)?.["sourceRef"]).toBe(gateway);
          expect(gateway["outgoing"] as unknown[]).toContain(boOf(flow));
        },
      },
    );
    session.destroy();
  });

  it("moves targetRef", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const flow = session.connection("Flow_1");

    operate(session, "connection.reconnect (target)", () => {
      session.modeling.reconnectEnd(
        flow as never,
        session.shape("Gateway_1") as never,
        { x: 405, y: 198 },
      );
    });

    expect(boOf(flow)?.["targetRef"]).toBe(boOf(session.shape("Gateway_1")));
    session.destroy();
  });
});

describe("connection.layout / updateWaypoints", () => {
  it("writes new waypoints into the DI", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const flow = session.connection("Flow_1");

    operate(session, "connection.updateWaypoints", () => {
      session.modeling.updateWaypoints(flow as never, [
        { x: 196, y: 198 },
        { x: 220, y: 250 },
        { x: 250, y: 198 },
      ]);
    });

    expect(waypointsOf(flow.di!)).toEqual([
      { x: 196, y: 198 },
      { x: 220, y: 250 },
      { x: 250, y: 198 },
    ]);
    session.destroy();
  });

  it("updates the DI on rerouting too", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const flow = session.connection("Flow_1");

    operate(session, "connection.layout", () => {
      session.modeling.layoutConnection(flow as never);
    });

    // `waypointsOf` returns plain points; at docking points the graphic also
    // carries `original` (the docking of `diagram-js`). The coordinates are
    // what is compared.
    expect(waypointsOf(flow.di!)).toEqual(
      flow.waypoints.map((p) => ({ x: p.x, y: p.y })),
    );
    session.destroy();
  });
});

describe("element.updateProperties", () => {
  it("writes semantic properties and undoes them exactly", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const task = session.shape("Task_1");
    const bo = boOf(task)!;

    operate(
      session,
      "element.updateProperties",
      () => {
        session.modeling.updateProperties(task, {
          name: "Review application thoroughly",
          isForCompensation: true,
        });
      },
      {
        after: () => {
          expect(bo["name"]).toBe("Review application thoroughly");
          expect(bo["isForCompensation"]).toBe(true);
        },
        afterUndo: () => {
          expect(bo["name"]).toBe("Antrag pruefen");
          // Properties that were never set must not remain behind as
          // `undefined` after the undo — otherwise writing produces an empty
          // attribute.
          expect(Object.hasOwn(bo, "isForCompensation")).toBe(false);
        },
      },
    );
    session.destroy();
  });

  it("changes the id in all three trees", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const task = session.shape("Task_1");

    operate(
      session,
      "element.updateProperties (id)",
      () => {
        session.modeling.updateProperties(task, { id: "Task_geprueft" });
      },
      {
        after: () => {
          expect(session.has("Task_geprueft")).toBe(true);
          expect(session.has("Task_1")).toBe(false);
          expect(boOf(task)?.id).toBe("Task_geprueft");
        },
        afterUndo: () => {
          expect(session.has("Task_1")).toBe(true);
        },
      },
    );
    session.destroy();
  });
});

describe("element.updateLabel", () => {
  it("creates an external label for a named event and removes it again", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const gateway = session.shape("Gateway_1");
    expect(gateway.labels).toHaveLength(1);

    operate(
      session,
      "element.updateLabel (clear)",
      () => {
        session.modeling.updateLabel(gateway, "");
      },
      {
        after: () => {
          expect(gateway.labels).toHaveLength(0);
          expect(boOf(gateway)?.["name"]).toBe("");
        },
        afterUndo: () => {
          expect(gateway.labels).toHaveLength(1);
        },
      },
    );
    session.destroy();
  });

  it("labels a text annotation via `text`, not via `name`", async () => {
    const session = await openSession(DATA_PROCESS);
    const note = session.shape("Note_1");

    operate(session, "element.updateLabel (TextAnnotation)", () => {
      session.modeling.updateLabel(note, "Sechs-Augen-Prinzip");
    });

    expect(boOf(note)?.["text"]).toBe("Sechs-Augen-Prinzip");
    expect(boOf(note)?.["name"]).toBeUndefined();
    session.destroy();
  });

  it("writes the label box into the DI when the label is moved", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const label = session.shape("StartEvent_1").labels[0]!;

    operate(session, "shape.move (Label)", () => {
      session.modeling.moveShape(
        label as never,
        { x: 0, y: 20 },
        label.parent as never,
      );
    });

    const di = session.shape("StartEvent_1").di!;
    const labelDi = di["label"] as Record<string, unknown>;
    expect(boundsOf(labelDi as never)?.y).toBe(label.y);
    session.destroy();
  });
});

describe("element.updateAttachment", () => {
  it("updates attachedToRef on reattaching", async () => {
    const session = await openSession(BOUNDARY_PROCESS);
    const boundary = session.shape("Boundary_1");

    // Second activity as the new host.
    const host2 = session.modeling.createShape(
      { type: "bpmn:Task", id: "Task_B" },
      { x: 600, y: 160 },
      session.root() as never,
    ) as unknown as BpmnShape;
    session.assertInvariants("preparation");

    operate(
      session,
      "element.updateAttachment",
      () => {
        session.modeling.updateAttachment(boundary as never, host2 as never);
      },
      {
        after: () => {
          expect(boOf(boundary)?.["attachedToRef"]).toBe(boOf(host2));
          expect(host2.attachers).toContain(boundary);
        },
        afterUndo: () => {
          expect(boOf(boundary)?.["attachedToRef"]).toBe(
            boOf(session.shape("Task_A")),
          );
        },
      },
    );
    session.destroy();
  });
});
