import { describe, expect, it } from "vitest";
import { openSession } from "./helpers/harness";
import {
  BOUNDARY_PROCESS,
  COLLABORATION,
  DATA_PROCESS,
  SIMPLE_PROCESS,
} from "./helpers/fixtures";
import type { ModelingSession } from "../../src/modeling/session";
import type { BpmnElement } from "../../src/modeling/types";

/**
 * The rules are the only place in this layer whose defects the user sees
 * immediately. They are queried here through the `rules` service of
 * `diagram-js` — that is, exactly the way the palette, ContextPad and dragging
 * do it later, and not through the exported predicates. A test against the
 * predicates would only prove that the predicates are true to themselves.
 */

interface RulesLike {
  allowed(action: string, context?: unknown): unknown;
}

function rules(session: ModelingSession): RulesLike {
  return session.get<RulesLike>("rules");
}

function connectionType(
  session: ModelingSession,
  source: BpmnElement,
  target: BpmnElement,
): string | false {
  const result = rules(session).allowed("connection.create", {
    source,
    target,
  });
  if (result && typeof result === "object" && "type" in result) {
    return String((result as { type: unknown }).type);
  }
  return false;
}

describe("sequence flows", () => {
  it("allows the ordinary case inside a process", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    expect(
      connectionType(
        session,
        session.shape("StartEvent_1"),
        session.shape("Task_1"),
      ),
    ).toBe("bpmn:SequenceFlow");
    session.destroy();
  });

  it("forbids an incoming flow on a start event", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    expect(
      connectionType(
        session,
        session.shape("Task_1"),
        session.shape("StartEvent_1"),
      ),
    ).toBe(false);
    session.destroy();
  });

  it("forbids an outgoing flow on an end event", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    expect(
      connectionType(
        session,
        session.shape("EndEvent_1"),
        session.shape("Task_1"),
      ),
    ).toBe(false);
    session.destroy();
  });

  it("forbids a sequence flow across the pool boundary", async () => {
    const session = await openSession(COLLABORATION);
    // Between the pools only a message flow is permitted.
    expect(
      connectionType(
        session,
        session.shape("Task_A1"),
        session.shape("Task_B1"),
      ),
    ).toBe("bpmn:MessageFlow");
    session.destroy();
  });

  it("forbids a sequence flow across the sub-process boundary", async () => {
    const session = await openSession(COLLABORATION);
    expect(
      connectionType(
        session,
        session.shape("Task_A1"),
        session.shape("Sub_Start"),
      ),
    ).toBe(false);
    session.destroy();
  });

  it("allows a sequence flow inside the same sub-process", async () => {
    const session = await openSession(COLLABORATION);
    expect(
      connectionType(
        session,
        session.shape("Sub_Start"),
        session.shape("Sub_End"),
      ),
    ).toBe("bpmn:SequenceFlow");
    session.destroy();
  });

  it("allows a flow out of a boundary event but none into it", async () => {
    const session = await openSession(BOUNDARY_PROCESS);
    expect(
      connectionType(
        session,
        session.shape("Boundary_1"),
        session.shape("End_A"),
      ),
    ).toBe("bpmn:SequenceFlow");
    expect(
      connectionType(
        session,
        session.shape("Task_A"),
        session.shape("Boundary_1"),
      ),
    ).toBe(false);
    session.destroy();
  });

  it("forbids sequence flows on an event sub-process", async () => {
    const session = await openSession(COLLABORATION);
    session.modeling.updateProperties(session.shape("Sub_A"), {
      triggeredByEvent: true,
    });
    expect(
      connectionType(session, session.shape("Task_A1"), session.shape("Sub_A")),
    ).toBe(false);
    expect(
      connectionType(session, session.shape("Sub_A"), session.shape("Task_A1")),
    ).toBe(false);
    session.destroy();
  });

  it("forbids connecting an element to itself", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    expect(
      connectionType(session, session.shape("Task_1"), session.shape("Task_1")),
    ).toBe(false);
    session.destroy();
  });
});

describe("message flows", () => {
  it("allows them only between different pools", async () => {
    const session = await openSession(COLLABORATION);
    expect(
      connectionType(session, session.shape("Pool_A"), session.shape("Pool_B")),
    ).toBe("bpmn:MessageFlow");
    // Within a pool a sequence flow results, not a message flow.
    expect(
      connectionType(
        session,
        session.shape("Start_A"),
        session.shape("Task_A1"),
      ),
    ).toBe("bpmn:SequenceFlow");
    session.destroy();
  });

  it("forbids them without a pool", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    expect(
      connectionType(
        session,
        session.shape("Task_1"),
        session.shape("EndEvent_1"),
      ),
    ).toBe("bpmn:SequenceFlow");
    session.destroy();
  });
});

describe("data associations and associations", () => {
  it("connects activity and data object in both directions with the right type", async () => {
    const session = await openSession(DATA_PROCESS);
    expect(
      connectionType(session, session.shape("Task_D"), session.shape("Data_1")),
    ).toBe("bpmn:DataOutputAssociation");
    expect(
      connectionType(session, session.shape("Data_1"), session.shape("Task_D")),
    ).toBe("bpmn:DataInputAssociation");
    session.destroy();
  });

  it("connects text annotations via an association", async () => {
    const session = await openSession(DATA_PROCESS);
    expect(
      connectionType(session, session.shape("Note_1"), session.shape("Task_D")),
    ).toBe("bpmn:Association");
    session.destroy();
  });
});

describe("attaching and dropping", () => {
  it("attaches boundary events only to activities", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const boundary = session
      .get<{
        createShape: (attrs: unknown) => BpmnElement;
      }>("elementFactory")
      .createShape({ type: "bpmn:BoundaryEvent" });

    expect(
      rules(session).allowed("shape.attach", {
        shape: boundary,
        target: session.shape("Task_1"),
      }),
    ).toBe("attach");
    expect(
      rules(session).allowed("shape.attach", {
        shape: boundary,
        target: session.shape("Gateway_1"),
      }),
    ).toBe(false);
    session.destroy();
  });

  it("drops pools only onto the root", async () => {
    const session = await openSession(COLLABORATION);
    const pool = session
      .get<{
        createShape: (attrs: unknown) => BpmnElement;
      }>("elementFactory")
      .createShape({ type: "bpmn:Participant" });

    expect(
      rules(session).allowed("shape.create", {
        shape: pool,
        target: session.root(),
      }),
    ).toBe(true);
    expect(
      rules(session).allowed("shape.create", {
        shape: pool,
        target: session.shape("Pool_A"),
      }),
    ).toBe(false);
    session.destroy();
  });

  it("does not let lanes leave their pool", async () => {
    const session = await openSession(COLLABORATION);
    expect(
      rules(session).allowed("elements.move", {
        shapes: [session.shape("Lane_A1")],
        target: session.shape("Pool_B"),
      }),
    ).toBe(false);
    expect(
      rules(session).allowed("elements.move", {
        shapes: [session.shape("Lane_A1")],
        target: session.shape("Pool_A"),
      }),
    ).toBe(true);
    session.destroy();
  });

  it("allows resizing only for containers, not for events", async () => {
    const session = await openSession(COLLABORATION);
    // The answer is truthy **and** it names the lower bound: `diagram-js`
    // reads it from `context.minDimensions`, and without it the bound would
    // be 10 × 10 — a pool that shows neither name nor lanes.
    expect(
      rules(session).allowed("shape.resize", { shape: session.shape("Sub_A") }),
    ).toEqual({ minDimensions: { width: 140, height: 120 } });
    expect(
      rules(session).allowed("shape.resize", {
        shape: session.shape("Pool_A"),
      }),
    ).toEqual({ minDimensions: { width: 300, height: 60 } });
    expect(
      rules(session).allowed("shape.resize", {
        shape: session.shape("Start_A"),
      }),
    ).toBe(false);
    session.destroy();
  });

  it("formulates align, distribute and copy — otherwise they lock", async () => {
    // `CommandStack.canExecute` returns `false` for a command without a
    // handler: an unformulated rule **forbids** the function. These three
    // were missing (`STUFE2-B1-EDITOR.md` §6, item 1) and silently made
    // aligning, distributing and the entire clipboard ineffective.
    const session = await openSession(COLLABORATION);
    const task = session.shape("Task_A1");
    const pool = session.shape("Pool_A");

    expect(
      rules(session).allowed("elements.align", { elements: [task, pool] }),
    ).toEqual([task]);
    expect(
      rules(session).allowed("elements.distribute", {
        elements: [task, pool],
      }),
    ).toEqual([task]);
    expect(rules(session).allowed("element.copy", { element: task })).toBe(
      true,
    );
    expect(
      rules(session).allowed("element.copy", {
        element: session.root(),
      }),
    ).toBe(false);
    session.destroy();
  });
});

describe("reconnecting", () => {
  it("allows it only if the same edge type would result", async () => {
    const session = await openSession(COLLABORATION);
    const flow = session.connection("Flow_A1");
    // Reconnecting a sequence flow to an element in the other pool: forbidden.
    expect(
      rules(session).allowed("connection.reconnect", {
        connection: flow,
        source: session.shape("Start_A"),
        target: session.shape("Task_B1"),
      }),
    ).toBe(false);
    // Within the pool: allowed.
    expect(
      rules(session).allowed("connection.reconnect", {
        connection: flow,
        source: session.shape("Start_A"),
        target: session.shape("Sub_A"),
      }),
    ).toBe(true);
    session.destroy();
  });
});

describe("Modeling.connect", () => {
  it("refuses a connection that breaks the rules instead of silently creating a sequence flow", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    expect(() =>
      session.modeling.connect(
        session.shape("EndEvent_1"),
        session.shape("StartEvent_1"),
      ),
    ).toThrow(/allow no connection/);
    session.assertInvariants("after the refused connect");
    session.destroy();
  });
});
