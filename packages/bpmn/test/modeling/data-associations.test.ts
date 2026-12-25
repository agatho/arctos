import { describe, expect, it } from "vitest";
import { openSession, operate } from "./helpers/harness";
import { DATA_PROCESS } from "./helpers/fixtures";
import { asArray, boOf } from "../../src/modeling/util";
import { checkSchema } from "../../src/verify/schema";
import type { ModdleElement } from "../../src/modeling/types";

/**
 * Guard for data associations — Wave 2a, OP-044.
 *
 * `bpmn:DataAssociation` types `sourceRef` and `targetRef` as
 * `bpmn:ItemAwareElement`. A `bpmn:Task` is not one. ARCTOS let both
 * directions point at the activity; that is well-formed XML and invalid BPMN
 * — exactly the kind of defect that only shows up on exchange, i.e. at the
 * worst possible moment.
 *
 * That is why not only the structure is checked but the **export**: the
 * document a foreign tool gets to see.
 */

function properties(bo: ModdleElement | undefined): ModdleElement[] {
  return asArray(bo?.["properties"]);
}

describe("OP-044 — data associations point to ItemAwareElements", () => {
  it("creates the `__targetRef_placeholder` for an incoming association", async () => {
    // Cross-check: in `BpmnUpdater.wireEndpoints`, set the
    // `bpmn:DataInputAssociation` branch back to `targetRef: targetBo` —
    // then `targetRef` points at `Task_D`, and the export carries
    // `targetRef="Task_D"`, which the schema does not allow.
    const session = await openSession(DATA_PROCESS);
    const connection = operate(
      session,
      "connection.create (DataInputAssociation)",
      () =>
        session.modeling.connect(
          session.shape("Data_1"),
          session.shape("Task_D"),
        ),
    );
    const bo = boOf(connection);
    expect(bo?.$type).toBe("bpmn:DataInputAssociation");

    const task = boOf(session.shape("Task_D"));
    const placeholder = properties(task).find(
      (property) => property["name"] === "__targetRef_placeholder",
    );
    expect(
      placeholder,
      "the activity needs the placeholder property as a valid target",
    ).toBeDefined();
    expect(bo?.["targetRef"]).toBe(placeholder);
    // The source stays the data object — it *is* an ItemAwareElement.
    expect(asArray(bo?.["sourceRef"])[0]).toBe(boOf(session.shape("Data_1")));
    session.destroy();
  });

  it("creates **one** property for several incoming associations", async () => {
    const session = await openSession(DATA_PROCESS);
    session.modeling.connect(session.shape("Data_1"), session.shape("Task_D"));
    // A second data object next to it, so that really two associations are
    // created and not the same one twice.
    const second = session.modeling.createShape(
      session
        .get<{ createShape(attrs: unknown): unknown }>("elementFactory")
        .createShape({ type: "bpmn:DataObjectReference" }) as never,
      { x: 400, y: 320 } as never,
      session.root() as never,
    );
    session.modeling.connect(second as never, session.shape("Task_D"));
    const task = boOf(session.shape("Task_D"));
    expect(
      properties(task).filter(
        (property) => property["name"] === "__targetRef_placeholder",
      ),
    ).toHaveLength(1);
    session.assertInvariants("after two incoming data associations");
    session.destroy();
  });

  it("leaves `sourceRef` of an outgoing association empty instead of entering the activity", async () => {
    // `sourceRef` is 0..*, and the activity is already there as `$parent`
    // anyway. Writing it into `sourceRef` as well was the second part of the
    // same type error.
    const session = await openSession(DATA_PROCESS);
    const connection = session.modeling.connect(
      session.shape("Task_D"),
      session.shape("Data_1"),
    );
    const bo = boOf(connection);
    expect(bo?.$type).toBe("bpmn:DataOutputAssociation");
    expect(asArray(bo?.["sourceRef"])).toEqual([]);
    expect(bo?.["targetRef"]).toBe(boOf(session.shape("Data_1")));
    session.destroy();
  });

  it("writes a document that passes the schema check", async () => {
    // The actual evidence: not the structure in memory but the file. Before
    // the repair this said `targetRef="Task_D"`.
    const session = await openSession(DATA_PROCESS);
    session.modeling.connect(session.shape("Data_1"), session.shape("Task_D"));
    session.modeling.connect(session.shape("Task_D"), session.shape("Data_1"));
    const xml = await session.exportXml();

    expect(xml).toContain("__targetRef_placeholder");
    expect(xml).not.toMatch(/targetRef="Task_D"/);
    expect(checkSchema(xml)).toEqual([]);
    session.destroy();
  });

  it("takes the placeholder property back on undo", async () => {
    const session = await openSession(DATA_PROCESS);
    const task = boOf(session.shape("Task_D"));
    const before = properties(task).length;
    session.modeling.connect(session.shape("Data_1"), session.shape("Task_D"));
    expect(properties(task).length).toBe(before + 1);
    session.commandStack.undo();
    expect(properties(task).length).toBe(before);
    session.assertInvariants("after the undo");
    session.destroy();
  });
});
