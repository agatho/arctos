import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openSession } from "./helpers/harness";
import { boundsOf, planesOf, planeElementsOf } from "../../src/modeling/di";
import { boOf, asArray } from "../../src/modeling/util";
import type { BpmnShape } from "../../src/modeling/types";

/**
 * Regression tests for the findings of the verification strand
 * (`/work/bpmn-plan/STUFE2-A3-VERIFIKATION.md` §3).
 *
 * They deliberately live in a file of their own and not spread across
 * `operations.test.ts`: each of these findings comes from a generated
 * operation sequence, not from a hand-written case — the list is the
 * evidence of which kinds of defect were *not* found by hand. They belong
 * together visibly, so that at the next restructuring one can see what this
 * layer has already got wrong once.
 *
 * The reproductions are the shrunk ones from `test/verify/known-findings.ts`,
 * taken over verbatim. The numbering follows the report.
 */

const CORPUS = join(import.meta.dirname, "..", "corpus");

function corpus(name: string): string {
  return readFileSync(join(CORPUS, `${name}.bpmn`), "utf8");
}

describe("§3.1 waypoint without an x coordinate", () => {
  it("moves an activity with boundary events by (0,0) without destroying the edges", async () => {
    const session = await openSession(corpus("synth-boundary-events"), {
      ignoreInvariants: [],
    });

    session.modeling.moveElements([session.shape("Task_Freigabe")] as never, {
      x: 0,
      y: 0,
    });

    for (const element of session.elementRegistry.getAll()) {
      const waypoints = (
        element as { waypoints?: Array<{ x: number; y: number }> }
      ).waypoints;
      if (!waypoints) continue;
      for (const point of waypoints) {
        expect(Number.isFinite(point.x)).toBe(true);
        expect(Number.isFinite(point.y)).toBe(true);
      }
    }
    session.assertInvariants("after moveElements(0,0)");
    session.destroy();
  });

  it("keeps attachedToRef of all boundary events", async () => {
    const session = await openSession(corpus("synth-boundary-events"));
    session.modeling.moveElements([session.shape("Task_Freigabe")] as never, {
      x: 0,
      y: 0,
    });

    for (const element of session.elementRegistry.getAll()) {
      const bo = boOf(element as never);
      if (bo?.$type !== "bpmn:BoundaryEvent") continue;
      expect(bo["attachedToRef"]).toBeDefined();
    }
    session.destroy();
  });
});

describe("§3.2 deleting a sub-process orphans the embedded plane", () => {
  it("takes the sub-process's own BPMNPlane along when deleting it", async () => {
    const session = await openSession(corpus("synth-nested-subprocesses"));
    const planesBefore = planesOf(session.definitions()).length;

    session.modeling.removeShape(session.shape("Sub_L1") as never);
    session.assertInvariants("after deleting Sub_L1");

    expect(planesOf(session.definitions()).length).toBeLessThan(planesBefore);
    // No DI entry may point at a removed element.
    for (const plane of planesOf(session.definitions())) {
      for (const di of planeElementsOf(plane)) {
        expect(di["bpmnElement"]).toBeDefined();
      }
    }
    session.destroy();
  });

  it("fully restores the embedded plane on undo", async () => {
    const session = await openSession(corpus("synth-nested-subprocesses"));
    const before = planesOf(session.definitions()).map(
      (p) => planeElementsOf(p).length,
    );

    session.modeling.removeShape(session.shape("Sub_L1") as never);
    session.undo();
    session.assertInvariants("after the undo");

    expect(
      planesOf(session.definitions()).map((p) => planeElementsOf(p).length),
    ).toEqual(before);
    session.destroy();
  });
});

describe("§3.3 a message flow does not belong in incoming/outgoing", () => {
  it("does not write a MessageFlow into the sequence flow lists", async () => {
    const session = await openSession(
      corpus("synth-collaboration-pools-lanes"),
    );
    const source = session.shape("Task_Kunde_Antrag");
    const target = session.shape("Task_Bank_Entscheiden");

    const connection = session.modeling.connect(source, target);
    expect(boOf(connection)?.$type).toBe("bpmn:MessageFlow");

    // `bpmn:FlowNode.incoming/outgoing` are typed in the metamodel as
    // SequenceFlow references. A message flow in them makes the next reader
    // resolve it as a sequence flow.
    const sourceBo = boOf(source)!;
    const targetBo = boOf(target)!;
    expect(asArray(sourceBo["outgoing"])).not.toContain(boOf(connection));
    expect(asArray(targetBo["incoming"])).not.toContain(boOf(connection));
    session.assertInvariants("after the message flow");
    session.destroy();
  });

  it("deletes a MessageFlow without touching the lists", async () => {
    const session = await openSession(
      corpus("synth-collaboration-pools-lanes"),
    );
    const message = session.connection("MessageFlow_1");
    session.modeling.removeConnection(message as never);
    session.assertInvariants("after deleting the message flow");
    session.undo();
    session.assertInvariants("after the undo");
    session.destroy();
  });
});

describe("§3.4 deleting a data object leaves data associations dangling", () => {
  it("clears the data associations along with the data object", async () => {
    const session = await openSession(
      corpus("synth-data-objects-and-artifacts"),
    );

    session.modeling.removeShape(
      session.shape("DataObjectRef_Antrag") as never,
    );
    session.assertInvariants("after deleting the data object");

    session.undo();
    session.assertInvariants("after the undo");
    session.destroy();
  });

  it("clears them for a DataStore too", async () => {
    const session = await openSession(
      corpus("synth-data-objects-and-artifacts"),
    );
    session.modeling.removeShape(
      session.shape("DataStore_Kundenstamm") as never,
    );
    session.assertInvariants("after deleting the DataStore");
    session.undo();
    session.assertInvariants("after the undo");
    session.destroy();
  });
});

describe("§3.5 undo removes the created DI", () => {
  it("leaves no BPMNShape behind after attachBoundary + undo", async () => {
    const session = await openSession(
      corpus("synth-collaboration-pools-lanes"),
    );
    const host = session.shape("Task_Bank_Pruefen");
    const diCountBefore = planesOf(session.definitions()).reduce(
      (sum, plane) => sum + planeElementsOf(plane).length,
      0,
    );

    const boundary = session.modeling.createShape(
      { type: "bpmn:BoundaryEvent" },
      { x: host.x + host.width, y: host.y + host.height },
      host as never,
      { attach: true } as never,
    ) as unknown as BpmnShape;
    expect(boundary.host).toBe(host);

    session.undo();
    session.assertInvariants("after undoing the attach");

    const diCountAfter = planesOf(session.definitions()).reduce(
      (sum, plane) => sum + planeElementsOf(plane).length,
      0,
    );
    expect(diCountAfter).toBe(diCountBefore);
    session.destroy();
  });

  it("leaves no BPMNEdge behind after connect + undo", async () => {
    const session = await openSession(
      corpus("synth-collaboration-pools-lanes"),
    );
    const before = planesOf(session.definitions()).reduce(
      (sum, plane) => sum + planeElementsOf(plane).length,
      0,
    );

    session.modeling.connect(
      session.shape("Task_Kunde_Antrag"),
      session.shape("Task_Bank_Entscheiden"),
    );
    session.undo();
    session.assertInvariants("after undoing the connect");

    expect(
      planesOf(session.definitions()).reduce(
        (sum, plane) => sum + planeElementsOf(plane).length,
        0,
      ),
    ).toBe(before);
    session.destroy();
  });
});

describe("§3.5 cause: one user step, one command", () => {
  it("creates event and event definition in one command", async () => {
    // The actual finding behind §3.5 and §3.6 is **not** that the inverse
    // function would leave the DI behind — it does not (see above). The
    // finding is that one user step "attach boundary event with timer" cost
    // **two** commands in this layer: create, then add the event definition
    // afterwards. `bpmn-js` needs one for it. With that, "n operations, n
    // undos" no longer holds, and the test bench saw a half-reverted state —
    // rightly so.
    const session = await openSession(
      corpus("synth-collaboration-pools-lanes"),
    );
    const host = session.shape("Task_Bank_Pruefen");
    const factory = session.get<{
      createShape: (attrs: unknown) => BpmnShape;
    }>("elementFactory");

    const before = await session.exportXml();
    const shape = factory.createShape({
      type: "bpmn:BoundaryEvent",
      eventDefinitionType: "bpmn:TimerEventDefinition",
    });
    const created = session.modeling.createShape(
      shape as never,
      { x: host.x + host.width / 2, y: host.y + host.height } as never,
      host as never,
      { attach: true } as never,
    ) as unknown as BpmnShape;

    const definitions = created.businessObject["eventDefinitions"];
    expect(Array.isArray(definitions) && definitions.length === 1).toBe(true);
    expect((definitions as Array<{ $type: string }>)[0]?.$type).toBe(
      "bpmn:TimerEventDefinition",
    );

    // **One** undo restores the original document.
    session.undo();
    session.assertInvariants("after one undo");
    expect(await session.exportXml()).toBe(before);
    session.destroy();
  });
});

describe("§3.6 undo restores a name that was set to empty", () => {
  it("brings the old name back even if the new one was empty", async () => {
    const session = await openSession(
      corpus("synth-foreign-camunda-extensions"),
    );
    const task = session.elementRegistry
      .getAll()
      .find((e) => boOf(e as never)?.$type === "bpmn:UserTask") as
      BpmnShape | undefined;
    expect(task).toBeDefined();
    const before = boOf(task!)?.["name"];
    expect(typeof before).toBe("string");

    session.modeling.updateProperties(task!, { name: "" });
    expect(boOf(task!)?.["name"]).toBe("");

    session.undo();
    expect(boOf(task!)?.["name"]).toBe(before);
    session.destroy();
  });

  it("also applies to updateLabel with empty text", async () => {
    const session = await openSession(
      corpus("synth-foreign-camunda-extensions"),
    );
    const task = session.elementRegistry
      .getAll()
      .find((e) => boOf(e as never)?.$type === "bpmn:UserTask") as BpmnShape;
    const before = boOf(task)?.["name"];

    session.modeling.updateLabel(task, "");
    session.undo();
    expect(boOf(task)?.["name"]).toBe(before);
    session.destroy();
  });
});

describe("§3.7 boundary events only on permitted activities", () => {
  it("rejects the event sub-process", async () => {
    const session = await openSession(corpus("synth-all-event-types"));
    const rules = session.get<{ allowed(a: string, c?: unknown): unknown }>(
      "rules",
    );
    const boundary = session
      .get<{ createShape: (attrs: unknown) => BpmnShape }>("elementFactory")
      .createShape({ type: "bpmn:BoundaryEvent" });

    expect(
      rules.allowed("shape.attach", {
        shape: boundary,
        target: session.shape("E_EventSub"),
      }),
    ).toBe(false);
    session.destroy();
  });

  it("rejects a compensation activity", async () => {
    const session = await openSession(corpus("synth-all-task-types"));
    const rules = session.get<{ allowed(a: string, c?: unknown): unknown }>(
      "rules",
    );
    const boundary = session
      .get<{ createShape: (attrs: unknown) => BpmnShape }>("elementFactory")
      .createShape({ type: "bpmn:BoundaryEvent" });

    const task = session.elementRegistry
      .getAll()
      .find((e) => boOf(e as never)?.$type === "bpmn:Task") as BpmnShape;
    session.modeling.updateProperties(task, { isForCompensation: true });

    expect(
      rules.allowed("shape.attach", { shape: boundary, target: task }),
    ).toBe(false);
    session.destroy();
  });

  it("still allows the ordinary activity", async () => {
    const session = await openSession(corpus("synth-all-task-types"));
    const rules = session.get<{ allowed(a: string, c?: unknown): unknown }>(
      "rules",
    );
    const boundary = session
      .get<{ createShape: (attrs: unknown) => BpmnShape }>("elementFactory")
      .createShape({ type: "bpmn:BoundaryEvent" });
    const task = session.elementRegistry
      .getAll()
      .find((e) => boOf(e as never)?.$type === "bpmn:UserTask") as BpmnShape;

    expect(
      rules.allowed("shape.attach", { shape: boundary, target: task }),
    ).toBe("attach");
    session.destroy();
  });
});

/**
 * The finding from `/work/bpmn-plan/STUFE2-B2-EINBINDUNG.md` §5.3 — a
 * different path from §3.1: there the **host** was moved, here the
 * **boundary event itself**. `attach-support` from `diagram-js` interprets an
 * `elements.move` without `newHost` as a detachment and calls
 * `updateAttachment(attacher, undefined)`. Sixteen of 200 generated
 * sequences ran into it; the shrunk reproduction is a single operation over
 * zero pixels.
 */
describe("§5.3 (B2) moving a boundary event detaches it", () => {
  it("keeps attachedToRef after move(Boundary_Timer, 0, 0)", async () => {
    const session = await openSession(corpus("synth-boundary-events"));
    const boundary = session.shape("Boundary_Timer");
    const host = boundary.host;
    expect(host?.id).toBe("Task_Freigabe");

    session.modeling.moveElements([boundary] as never, { x: 0, y: 0 });

    expect(session.shape("Boundary_Timer").host?.id).toBe("Task_Freigabe");
    expect(boOf(session.shape("Boundary_Timer"))?.["attachedToRef"]).toBe(
      boOf(host as never),
    );
    session.assertInvariants("after move(Boundary_Timer, 0, 0)");
    session.destroy();
  });

  it("keeps the attachment on a real offset and across undo/redo", async () => {
    const session = await openSession(corpus("synth-boundary-events"));

    session.modeling.moveElements([session.shape("Boundary_Timer")] as never, {
      x: 12,
      y: -8,
    });
    session.assertInvariants("after move(Boundary_Timer, 12, -8)");
    expect(session.shape("Boundary_Timer").host?.id).toBe("Task_Freigabe");

    session.undo();
    session.assertInvariants("after undo");
    expect(session.shape("Boundary_Timer").host?.id).toBe("Task_Freigabe");

    session.redo();
    session.assertInvariants("after redo");
    expect(session.shape("Boundary_Timer").host?.id).toBe("Task_Freigabe");
    session.destroy();
  });

  it("still detaches when explicitly asked to", async () => {
    // `hints.attach === false` sets `newHost` to `null` — an explicitly
    // stated intention that the attachment safeguard must not override. The
    // resulting state is invalid, and that is exactly what the invariant
    // should report instead of hiding it.
    const session = await openSession(corpus("synth-boundary-events"));
    const boundary = session.shape("Boundary_Timer");
    session.modeling.moveElements(
      [boundary] as never,
      { x: 0, y: 0 },
      boundary.parent as never,
      { attach: false } as never,
    );

    expect(session.shape("Boundary_Timer").host).toBeFalsy();
    expect(session.checkInvariants().map((v) => v.code)).toContain(
      "BOUNDARY_WITHOUT_HOST",
    );
    session.destroy();
  });
});

/**
 * Two findings from the property run over 1,000 and 500 sequences
 * respectively, after the previous ones had been fixed. Both are of the same
 * kind as §3.2 and §3.4: a single operation, no exotic input, and nothing to
 * be seen in the picture.
 */
describe("§C.1 deleting an activity with data associations", () => {
  it("removes their DI edges from the plane as well", async () => {
    const session = await openSession(
      corpus("synth-data-objects-and-artifacts"),
    );
    session.modeling.removeElements([
      session.shape("D_Task_Erfassen"),
    ] as never);

    const ids = planesOf(session.definitions())
      .flatMap((plane) => planeElementsOf(plane))
      .map((di) => String(di["id"]));
    expect(ids).not.toContain("DataInputAssoc_1_di");
    expect(ids).not.toContain("DataOutputAssoc_1_di");
    session.assertInvariants("after deleting the activity");
    session.destroy();
  });

  it("restores them on undo", async () => {
    const session = await openSession(
      corpus("synth-data-objects-and-artifacts"),
    );
    const before = planesOf(session.definitions()).flatMap((plane) =>
      planeElementsOf(plane),
    ).length;

    session.modeling.removeElements([
      session.shape("D_Task_Erfassen"),
    ] as never);
    session.undo();

    expect(
      planesOf(session.definitions()).flatMap((plane) => planeElementsOf(plane))
        .length,
    ).toBe(before);
    session.assertInvariants("after the undo");
    session.destroy();
  });
});

describe("§C.2 dragging a node into another container", () => {
  it("turns the sequence flow between two pools into a message flow", async () => {
    const session = await openSession(
      corpus("synth-collaboration-pools-lanes"),
    );
    // What is moved is an **activity**, no longer the start event: since the
    // direction check of the message flow (STUFE2-D, class `outcome/connect`)
    // a start event may not *send* a message, it catches one. With it as the
    // source there would be no permissible replacement type at all any more,
    // and the test would check the neighbouring test's case instead of its
    // own.
    const moved = session.shape("Task_Kunde_Empfang");
    const target = session.shape("Participant_Bank");

    session.modeling.moveElements(
      [moved] as never,
      { x: target.x + 200 - moved.x, y: target.y + 100 - moved.y },
      target as never,
    );

    // Flow_K2 (Task_Kunde_Antrag → Task_Kunde_Empfang) ran within one pool;
    // now it crosses the pool boundary and may no longer be one.
    expect(session.has("Flow_K2")).toBe(false);
    const replacement = session.elementRegistry
      .getAll()
      .find(
        (element) =>
          boOf(element as never)?.$type === "bpmn:MessageFlow" &&
          (element as { source?: { id?: string } }).source?.id ===
            "Task_Kunde_Antrag",
      );
    expect(replacement, "a message flow must have been created").toBeDefined();

    // The opposite direction in the same move: Flow_K3 ended on `End_Kunde`.
    // An end event does not receive messages, so there is no permissible type
    // for this edge — it is removed instead of replaced.
    expect(session.has("Flow_K3")).toBe(false);
    expect(
      session.elementRegistry
        .getAll()
        .some(
          (element) =>
            boOf(element as never)?.$type === "bpmn:MessageFlow" &&
            (element as { target?: { id?: string } }).target?.id ===
              "End_Kunde",
        ),
    ).toBe(false);
    session.assertInvariants("after the pool change");
    session.destroy();
  });

  it("removes an edge for which no valid type remains", async () => {
    const session = await openSession(corpus("synth-all-event-types"));
    const eventSub = session.shape("E_EventSub");
    const node = session.shape("E_End_Error");

    session.modeling.moveElements(
      [node] as never,
      { x: eventSub.x + 60 - node.x, y: eventSub.y + 60 - node.y },
      eventSub as never,
    );

    // An event subprocess hangs on no sequence flow; a message flow is out of
    // the question here, so only removal remains — and visibly so, not as a
    // broken edge.
    session.assertInvariants("after the move into the event sub-process");
    session.destroy();
  });

  it("reverts the edge rebuild with a single undo", async () => {
    const session = await openSession(
      corpus("synth-collaboration-pools-lanes"),
    );
    const start = session.shape("Start_Kunde");
    const target = session.shape("Participant_Bank");
    const before = session.elementRegistry.getAll().length;

    session.modeling.moveElements(
      [start] as never,
      { x: target.x + 200 - start.x, y: target.y + 100 - start.y },
      target as never,
    );
    session.undo();

    expect(session.elementRegistry.getAll().length).toBe(before);
    expect(session.has("Flow_K1")).toBe(true);
    expect(boOf(session.connection("Flow_K1"))?.$type).toBe(
      "bpmn:SequenceFlow",
    );
    session.assertInvariants("after the undo");
    session.destroy();
  });
});

describe("§3.8 PARENT_LINK_BROKEN only where $parent drives the export", () => {
  it("does not report a DI leaf object without $parent", async () => {
    const session = await openSession(corpus("repo-prd-procurement"));
    const shape = session.modeling.createShape(
      { type: "bpmn:Task" },
      { x: 200, y: 400 },
      session.root() as never,
    ) as unknown as BpmnShape;

    // Exactly the state that `bpmn-js` produces too: the `dc:Bounds` under
    // the `BPMNShape` carries no `$parent`.
    // `moddle` creates `$parent` as a non-deletable property; setting it to
    // `undefined` is the same observable state.
    const bounds = shape.di!["bounds"] as Record<string, unknown>;
    bounds["$parent"] = undefined;

    expect(
      session.checkInvariants().filter((v) => v.code === "PARENT_LINK_BROKEN"),
    ).toEqual([]);
    session.destroy();
  });

  it("still reports a missing $parent on a flow element", async () => {
    const session = await openSession(corpus("repo-prd-procurement"));
    const task = session.elementRegistry
      .getAll()
      .find((e) => boOf(e as never)?.$type === "bpmn:UserTask") as BpmnShape;
    boOf(task)!["$parent"] = undefined;

    expect(session.checkInvariants().map((v) => v.code)).toContain(
      "PARENT_LINK_BROKEN",
    );
    session.destroy();
  });

  it("still keeps the DI tree together — bounds without $parent export correctly", async () => {
    const session = await openSession(corpus("repo-prd-procurement"));
    const shape = session.modeling.createShape(
      { type: "bpmn:Task", name: "Ohne Elternverweis" },
      { x: 200, y: 400 },
      session.root() as never,
    ) as unknown as BpmnShape;
    (shape.di!["bounds"] as Record<string, unknown>)["$parent"] = undefined;

    const xml = await session.exportXml();
    expect(xml).toContain('name="Ohne Elternverweis"');
    expect(xml).toContain("dc:Bounds");
    session.destroy();
  });
});

/** Only so that `boundsOf` stays imported if a test is dropped. */
export const __used = boundsOf;
