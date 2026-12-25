import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openSession, operate } from "./helpers/harness";
import {
  BOUNDARY_PROCESS,
  COLLABORATION,
  SIMPLE_PROCESS,
} from "./helpers/fixtures";
import { boundsOf } from "../../src/modeling/di";
import { asArray, boOf, isModdleElement } from "../../src/modeling/util";
import type { BpmnShape, ModdleElement } from "../../src/modeling/types";

/**
 * `shape.replace` — type change (assignment: "blocks the ContextPad").
 *
 * The tests do not check that the type changes — that would be the easy
 * half. They check what **has to be preserved** across a type change:
 * properties, `extensionElements` (where `arctos:grcMetadata` lives), the ID,
 * the edges, the attachers and the lane membership. Each of these items is a
 * place where the three trees can drift apart without it being visible in the
 * picture.
 */

const CORPUS = join(import.meta.dirname, "..", "corpus");
const corpus = (name: string): string =>
  readFileSync(join(CORPUS, `${name}.bpmn`), "utf8");

describe("type change", () => {
  it("swaps the type and keeps name, ID and geometry", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const before = { ...boundsOf(session.shape("Task_1").di!)! };

    const replaced = operate(session, "shape.replace", () =>
      session.modeling.replaceShape(session.shape("Task_1"), {
        type: "bpmn:ServiceTask",
      }),
    );

    expect(boOf(replaced)?.$type).toBe("bpmn:ServiceTask");
    expect(replaced.id).toBe("Task_1");
    expect(boOf(replaced)?.["name"]).toBe("Antrag pruefen");
    expect(boundsOf(replaced.di!)).toEqual(before);
    session.destroy();
  });

  it("takes the edges along", async () => {
    const session = await openSession(SIMPLE_PROCESS);

    operate(
      session,
      "shape.replace with edges",
      () => {
        session.modeling.replaceShape(session.shape("Task_1"), {
          type: "bpmn:UserTask",
        });
      },
      {
        after: () => {
          const task = session.shape("Task_1");
          expect(task.incoming.map((c) => c.id)).toEqual(["Flow_1"]);
          expect(task.outgoing.map((c) => c.id)).toEqual(["Flow_2"]);
          expect(boOf(session.connection("Flow_1"))?.["targetRef"]).toBe(
            boOf(task),
          );
        },
        afterUndo: () => {
          expect(session.shape("Task_1").incoming.map((c) => c.id)).toEqual([
            "Flow_1",
          ]);
        },
      },
    );
    session.destroy();
  });

  it("moves boundary events to the new host", async () => {
    const session = await openSession(BOUNDARY_PROCESS);

    operate(
      session,
      "shape.replace with attacher",
      () => {
        session.modeling.replaceShape(session.shape("Task_A"), {
          type: "bpmn:UserTask",
        });
      },
      {
        after: () => {
          const host = session.shape("Task_A");
          const boundary = session.shape("Boundary_1");
          expect(boOf(host)?.$type).toBe("bpmn:UserTask");
          expect(boundary.host).toBe(host);
          expect(boOf(boundary)?.["attachedToRef"]).toBe(boOf(host));
          // The attacher's error path lives on.
          expect(session.has("Flow_B")).toBe(true);
        },
        afterUndo: () => {
          expect(boOf(session.shape("Task_A"))?.$type).toBe("bpmn:ServiceTask");
          expect(session.shape("Boundary_1").host?.id).toBe("Task_A");
        },
      },
    );
    session.destroy();
  });

  it("sets an event definition in one command", async () => {
    const session = await openSession(SIMPLE_PROCESS);

    operate(
      session,
      "shape.replace with event definition",
      () => {
        session.modeling.replaceShape(session.shape("EndEvent_1"), {
          type: "bpmn:EndEvent",
          eventDefinitionType: "bpmn:ErrorEventDefinition",
        });
      },
      {
        after: () => {
          const definitions = asArray(
            boOf(session.shape("EndEvent_1"))?.["eventDefinitions"],
          );
          expect(definitions).toHaveLength(1);
          expect(definitions[0]?.$type).toBe("bpmn:ErrorEventDefinition");
        },
        afterUndo: () => {
          expect(
            asArray(boOf(session.shape("EndEvent_1"))?.["eventDefinitions"]),
          ).toHaveLength(0);
        },
      },
    );
    session.destroy();
  });

  it("keeps the lane membership", async () => {
    const session = await openSession(COLLABORATION);

    operate(session, "shape.replace in a lane", () => {
      session.modeling.replaceShape(session.shape("Task_A1"), {
        type: "bpmn:ManualTask",
      });
    });

    const lane = boOf(session.shape("Lane_A1"))!;
    expect(asArray(lane["flowNodeRef"]).map((n) => n["id"])).toContain(
      "Task_A1",
    );
    session.destroy();
  });

  it("takes a sub-process's children along when the target can hold them", async () => {
    const session = await openSession(COLLABORATION);

    operate(session, "SubProcess → Transaction", () => {
      session.modeling.replaceShape(session.shape("Sub_A"), {
        type: "bpmn:Transaction",
      });
    });

    const sub = session.shape("Sub_A");
    expect(boOf(sub)?.$type).toBe("bpmn:Transaction");
    expect(session.shape("Sub_Start").parent?.id).toBe("Sub_A");
    expect(asArray(boOf(sub)?.["flowElements"]).map((e) => e["id"])).toContain(
      "Sub_Start",
    );
    session.destroy();
  });
});

describe("a type change keeps what ARCTOS needs", () => {
  it("carries extensionElements including arctos:grcMetadata along", async () => {
    const session = await openSession(corpus("repo-arctos-full-grcmetadata"));
    const task = session.elementRegistry.getAll().find((element) => {
      const bo = boOf(element as never);
      return (
        bo !== undefined &&
        isModdleElement(bo["extensionElements"]) &&
        bo.$type.startsWith("bpmn:") &&
        bo.$type.endsWith("Task")
      );
    }) as BpmnShape | undefined;
    expect(
      task,
      "corpus file without a task with extensionElements",
    ).toBeDefined();

    const extensionBefore = boOf(task!)!["extensionElements"];
    const id = task!.id;

    operate(session, "shape.replace with GRC metadata", () => {
      session.modeling.replaceShape(task!, { type: "bpmn:ServiceTask" });
    });

    const now = boOf(session.shape(id))!;
    expect(now.$type).toBe("bpmn:ServiceTask");
    // **Equivalent, not identical.** The subtree is copied, not shared —
    // otherwise after an undo its `$parent` would point to an object that is
    // no longer in the tree (our own checker reported that).
    const extensionAfter = now["extensionElements"] as ModdleElement;
    expect(extensionAfter).not.toBe(extensionBefore);
    expect(extensionAfter.$type).toBe((extensionBefore as ModdleElement).$type);
    // The parent reference points to the new object.
    expect((extensionAfter as { $parent?: unknown }).$parent).toBe(now);

    const xml = await session.exportXml();
    expect(xml).toContain("grcMetadata");
    session.destroy();
  });

  it("carries over no property the new type does not know", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    // `bpmn:ExclusiveGateway` has `gatewayDirection`, a `bpmn:Task` does not.
    session.modeling.updateProperties(session.shape("Gateway_1"), {
      gatewayDirection: "Diverging",
    });

    operate(session, "Gateway → Task", () => {
      session.modeling.replaceShape(session.shape("Gateway_1"), {
        type: "bpmn:Task",
      });
    });

    const bo = boOf(session.shape("Gateway_1"))!;
    expect(bo.$type).toBe("bpmn:Task");
    expect(Object.hasOwn(bo, "gatewayDirection")).toBe(false);
    // And what the new type knows is there.
    expect(bo["name"]).toBe("Vollstaendig?");
    session.destroy();
  });

  it("assigns a new ID on request", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const replaced = operate(session, "shape.replace with new ID", () =>
      session.modeling.replaceShape(
        session.shape("Task_1"),
        { type: "bpmn:UserTask" },
        { newId: true },
      ),
    );
    expect(replaced.id).not.toBe("Task_1");
    expect(session.has("Task_1")).toBe(false);
    session.destroy();
  });

  it("does not let pools and lanes be replaced", async () => {
    const session = await openSession(COLLABORATION);
    const rules = session.get<{ allowed(a: string, c?: unknown): unknown }>(
      "rules",
    );
    expect(
      rules.allowed("shape.replace", {
        oldShape: session.shape("Pool_A"),
        newData: { type: "bpmn:Participant" },
      }),
    ).toBe(false);
    expect(
      rules.allowed("shape.replace", {
        oldShape: session.shape("Lane_A1"),
        newData: { type: "bpmn:Lane" },
      }),
    ).toBe(false);
    expect(
      rules.allowed("shape.replace", {
        oldShape: session.shape("Task_A1"),
        newData: { type: "bpmn:UserTask" },
      }),
    ).toBe(true);
    session.destroy();
  });

  it("discards an edge that would break the rules after the change", async () => {
    const session = await openSession(SIMPLE_PROCESS);

    // Task_1 has an incoming flow. As a start event it may no longer have one
    // — the edge must disappear, not live on as invalid.
    operate(
      session,
      "Task → StartEvent",
      () => {
        session.modeling.replaceShape(session.shape("Task_1"), {
          type: "bpmn:StartEvent",
          width: 36,
          height: 36,
        });
      },
      {
        after: () => {
          expect(boOf(session.shape("Task_1"))?.$type).toBe("bpmn:StartEvent");
          expect(session.has("Flow_1")).toBe(false);
          expect(session.has("Flow_2")).toBe(true);
        },
        afterUndo: () => {
          expect(session.has("Flow_1")).toBe(true);
          expect(boOf(session.shape("Task_1"))?.$type).toBe("bpmn:UserTask");
        },
      },
    );
    session.destroy();
  });
});
