import { describe, expect, it } from "vitest";
import { openSession, operate } from "./helpers/harness";
import { COLLABORATION, SIMPLE_PROCESS } from "./helpers/fixtures";
import { planesOf } from "../../src/modeling/di";
import { participantsOf } from "../../src/modeling/behaviors/ParticipantBehavior";
import { asArray, boOf } from "../../src/modeling/util";
import type { Bounds, BpmnShape } from "../../src/modeling/types";

/**
 * Root switch process ↔ collaboration (plan §2.3.1).
 *
 * The interesting part is not the type of the root but what **comes along**
 * with the switch: the existing process must become the process of the new
 * pool, its content must go inside, and on the way back it must come out
 * again **before** the pool's delete cascade catches it. Each of these steps
 * is a place where the editor shows something that is not in the file.
 */

const POOL_BOUNDS: Bounds = { x: 100, y: 100, width: 700, height: 300 };

describe("first pool in a process diagram", () => {
  it("turns the process root into a collaboration", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    expect(boOf(session.root())?.$type).toBe("bpmn:Process");

    operate(
      session,
      "first pool",
      () => {
        session.modeling.createShape(
          { type: "bpmn:Participant", name: "Fachbereich" },
          POOL_BOUNDS as never,
          session.root() as never,
        );
      },
      {
        after: () => {
          expect(boOf(session.root())?.$type).toBe("bpmn:Collaboration");
          expect(participantsOf(session.root())).toHaveLength(1);
        },
        afterUndo: () => {
          expect(boOf(session.root())?.$type).toBe("bpmn:Process");
          expect(participantsOf(session.root())).toHaveLength(0);
        },
      },
    );
    session.destroy();
  });

  it("gives the pool the existing process, not a new one", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const process = boOf(session.root())!;

    const pool = operate(session, "pool with existing process", () =>
      session.modeling.createShape(
        { type: "bpmn:Participant" },
        POOL_BOUNDS as never,
        session.root() as never,
      ),
    ) as unknown as BpmnShape;

    expect(boOf(pool)?.["processRef"]).toBe(process);
    // No second, empty process in the document.
    const processes = asArray(session.definitions()["rootElements"]).filter(
      (element) => element.$type === "bpmn:Process",
    );
    expect(processes).toHaveLength(1);
    session.destroy();
  });

  it("pulls the previous content into the pool", async () => {
    const session = await openSession(SIMPLE_PROCESS);

    const pool = operate(
      session,
      "content into the pool",
      () =>
        session.modeling.createShape(
          { type: "bpmn:Participant" },
          POOL_BOUNDS as never,
          session.root() as never,
        ),
      {
        after: () => {
          expect(session.shape("Task_1").parent?.id).not.toBe(
            session.root().id,
          );
        },
        afterUndo: () => {
          expect(session.shape("Task_1").parent?.id).toBe(session.root().id);
        },
      },
    ) as unknown as BpmnShape;

    expect(session.shape("Task_1").parent).toBe(pool);
    expect(session.shape("StartEvent_1").parent).toBe(pool);
    session.destroy();
  });

  it("then writes a valid collaboration document", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    session.modeling.createShape(
      { type: "bpmn:Participant", name: "Fachbereich" },
      POOL_BOUNDS as never,
      session.root() as never,
    );
    session.assertInvariants("after the root change");

    const xml = await session.exportXml();
    expect(xml).toContain("bpmn:collaboration");
    expect(xml).toContain('name="Fachbereich"');

    // Read it back in: the same structure, no losses.
    const reopened = await openSession(xml);
    expect(boOf(reopened.root())?.$type).toBe("bpmn:Collaboration");
    expect(reopened.has("Task_1")).toBe(true);
    expect(reopened.checkInvariants()).toEqual([]);
    session.destroy();
    reopened.destroy();
  });

  it("then allows a second pool and a message flow", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const first = session.modeling.createShape(
      { type: "bpmn:Participant", name: "Innen" },
      POOL_BOUNDS as never,
      session.root() as never,
    ) as unknown as BpmnShape;
    session.assertInvariants("first pool");

    const second = operate(session, "second pool", () =>
      session.modeling.createShape(
        { type: "bpmn:Participant", name: "Aussen" },
        { x: 100, y: 480, width: 700, height: 200 } as never,
        session.root() as never,
      ),
    ) as unknown as BpmnShape;

    const partner = session.modeling.createShape(
      { type: "bpmn:Task", name: "Antwort" },
      { x: 300, y: 580 },
      second as never,
    ) as unknown as BpmnShape;
    session.assertInvariants("Task in the second pool");

    const message = session.modeling.connect(session.shape("Task_1"), partner);
    expect(boOf(message)?.$type).toBe("bpmn:MessageFlow");
    session.assertInvariants("message flow");
    expect(first.id).not.toBe(second.id);
    session.destroy();
  });
});

describe("last pool is deleted", () => {
  it("rebinds the root to the process", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const pool = session.modeling.createShape(
      { type: "bpmn:Participant" },
      POOL_BOUNDS as never,
      session.root() as never,
    ) as unknown as BpmnShape;
    session.assertInvariants("pool created");

    operate(
      session,
      "delete last pool",
      () => {
        session.modeling.removeShape(session.shape(pool.id) as never);
      },
      {
        after: () => {
          expect(boOf(session.root())?.$type).toBe("bpmn:Process");
          // The content is rescued, not deleted along with it.
          expect(session.has("Task_1")).toBe(true);
          expect(session.shape("Task_1").parent?.id).toBe(session.root().id);
        },
        afterUndo: () => {
          expect(boOf(session.root())?.$type).toBe("bpmn:Collaboration");
          expect(session.has("Task_1")).toBe(true);
        },
      },
    );
    session.destroy();
  });

  it("keeps the collaboration as long as a pool remains", async () => {
    const session = await openSession(COLLABORATION);

    operate(
      session,
      "delete one of two pools",
      () => {
        session.modeling.removeShape(session.shape("Pool_B") as never);
      },
      {
        after: () => {
          expect(boOf(session.root())?.$type).toBe("bpmn:Collaboration");
          expect(participantsOf(session.root())).toHaveLength(1);
        },
      },
    );
    session.destroy();
  });

  it("keeps plane and DI together all the way there and back", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const planesBefore = planesOf(session.definitions()).length;

    const pool = session.modeling.createShape(
      { type: "bpmn:Participant" },
      POOL_BOUNDS as never,
      session.root() as never,
    ) as unknown as BpmnShape;
    session.assertInvariants("hin");
    session.modeling.removeShape(session.shape(pool.id) as never);
    session.assertInvariants("back");

    expect(planesOf(session.definitions())).toHaveLength(planesBefore);
    expect(boOf(session.root())?.$type).toBe("bpmn:Process");
    const xml = await session.exportXml();
    expect(xml).not.toContain("bpmn:collaboration");
    session.destroy();
  });
});
