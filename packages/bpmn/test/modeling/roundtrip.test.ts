import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openSession, operate } from "./helpers/harness";
import { semanticSnapshot } from "./helpers/snapshot";
import type { BpmnShape } from "../../src/modeling/types";
import { boOf } from "../../src/modeling/util";

/**
 * The acceptance test that asks the actual question.
 *
 * A sequence of **more than twenty** operations on a real corpus diagram,
 * then export, re-import and assert that the model read back corresponds to
 * the one that was in the editor.
 *
 * Why this is *the* check of this layer: the invariant checker says that the
 * model in memory is consistent **in itself**. It does not say that it
 * reaches the file. Exactly in between lies the defect that
 * SPIKE-ENTSCHEIDUNG describes — "it shows up in a file that a third-party
 * tool can later no longer read". Only export and re-import close that gap.
 */

const CORPUS = join(import.meta.dirname, "..", "corpus");

function corpus(name: string): string {
  return readFileSync(join(CORPUS, name), "utf8");
}

describe("round trip after a long operation sequence", () => {
  it("runs 24 operations on a corpus diagram and writes them without loss", async () => {
    const session = await openSession(
      corpus("synth-collaboration-pools-lanes.bpmn"),
    );
    let step = 0;
    const next = <T>(label: string, operation: () => T): T =>
      operate(
        session,
        `${String(++step).padStart(2, "0")} ${label}`,
        operation,
        {
          // In this sequence undo/redo is checked along with every single
          // operation — the most expensive but also the most telling mode:
          // every operation must be reversible from *every* intermediate
          // state, not just from the initial state.
          undo: true,
        },
      );

    const bank = session.shape("Participant_Bank");
    const customer = session.shape("Participant_Kunde");

    // --- 1–5: create -------------------------------------------------------
    const task1 = next("Task in lane Case Handling", () =>
      session.modeling.createShape(
        { type: "bpmn:UserTask", name: "Unterlagen anfordern" },
        { x: 520, y: 180 },
        bank as never,
      ),
    ) as unknown as BpmnShape;

    const gateway = next("create gateway", () =>
      session.modeling.createShape(
        { type: "bpmn:ExclusiveGateway", name: "Complete?" },
        { x: 680, y: 180 },
        bank as never,
      ),
    ) as unknown as BpmnShape;

    const note = next("create text annotation", () =>
      session.modeling.createShape(
        { type: "bpmn:TextAnnotation" },
        { x: 900, y: 120 },
        bank as never,
      ),
    ) as unknown as BpmnShape;

    const customerTask = next("Task in the second pool", () =>
      session.modeling.createShape(
        { type: "bpmn:ServiceTask", name: "File confirmation" },
        { x: 700, y: 520 },
        customer as never,
      ),
    ) as unknown as BpmnShape;

    const endEvent = next("create end event", () =>
      session.modeling.createShape(
        { type: "bpmn:EndEvent", name: "Vorgang beendet" },
        { x: 900, y: 520 },
        customer as never,
      ),
    ) as unknown as BpmnShape;

    // --- 6–10: connect -----------------------------------------------------
    const flow1 = next("sequence flow to the new task", () =>
      session.modeling.connect(task1, gateway),
    );
    next("association to the annotation", () =>
      session.modeling.connect(note, gateway),
    );
    const flow2 = next("sequence flow in the second pool", () =>
      session.modeling.connect(customerTask, endEvent),
    );
    // According to BPMN, gateways are not message endpoints — the message flow
    // therefore starts from a task.
    next("message flow across the pool boundary", () =>
      session.modeling.connect(task1, customerTask),
    );
    // `flow1` leaves `task1`, not the gateway — `bpmn:Activity` also has a
    // `default` outgoing flow.
    next("set default flow", () => {
      session.modeling.updateProperties(task1, { default: boOf(flow1) });
    });

    // --- 11–15: labels and properties --------------------------------------
    next("rename task", () => {
      session.modeling.updateLabel(task1, "Unterlagen nachfordern");
    });
    next("label gateway", () => {
      session.modeling.updateLabel(gateway, "Alles da?");
    });
    next("label annotation", () => {
      session.modeling.updateLabel(note, "Frist: 14 Tage");
    });
    next("label edge", () => {
      session.modeling.updateLabel(flow2, "abgelegt");
    });
    next("change id", () => {
      session.modeling.updateProperties(task1, { id: "Task_Nachforderung" });
    });

    // --- 16–20: move, reconnect, resize ------------------------------------
    next("drag task into the other lane", () => {
      const shape = session.shape("Task_Nachforderung");
      session.modeling.moveShape(
        shape as never,
        { x: 0, y: 140 },
        shape.parent as never,
      );
    });
    next("drag task back", () => {
      const shape = session.shape("Task_Nachforderung");
      session.modeling.moveShape(
        shape as never,
        { x: 0, y: -140 },
        shape.parent as never,
      );
    });
    next("enlarge pool", () => {
      session.modeling.resizeShape(bank as never, {
        x: bank.x,
        y: bank.y,
        width: bank.width + 120,
        height: bank.height,
      });
    });
    next("reroute edge", () => {
      session.modeling.layoutConnection(flow1 as never);
    });
    next("reconnect edge", () => {
      session.modeling.reconnectEnd(
        session.connection(flow2.id) as never,
        session.shape("Task_Kunde_Empfang") as never,
        { x: 700, y: 520 },
      );
    });

    // --- 21–24: lanes and deletion -----------------------------------------
    next("add lane", () => {
      session.modeling.addLane(session.shape("Lane_Genehmigung"), "bottom");
    });
    next("split lane", () => {
      session.modeling.splitLane(session.shape("Lane_Sachbearbeitung"), 2);
    });
    next("delete annotation", () => {
      session.modeling.removeShape(session.shape(note.id) as never);
    });
    next("delete end event", () => {
      session.modeling.removeShape(session.shape(endEvent.id) as never);
    });

    expect(step).toBeGreaterThanOrEqual(20);

    // --- Export, re-import, comparison -------------------------------------
    const before = semanticSnapshot(session.definitions());
    const xml = await session.exportXml();

    const reopened = await openSession(xml);
    const after = semanticSnapshot(reopened.definitions());

    expect(after).toEqual(before);
    expect(reopened.checkInvariants()).toEqual([]);

    // And once more: the second pass must be byte-identical (Z-B).
    const xml2 = await reopened.exportXml();
    const third = await openSession(xml2);
    expect(await third.exportXml()).toBe(xml2);

    session.destroy();
    reopened.destroy();
    third.destroy();
  });

  it("keeps the invariants across a complete undo rollback", async () => {
    const session = await openSession(
      corpus("repo-seed-customer-service.bpmn"),
    );
    const root = session.root();
    const created: string[] = [];

    for (let index = 0; index < 6; index += 1) {
      const shape = session.modeling.createShape(
        { type: "bpmn:Task", name: `Schritt ${String(index)}` },
        { x: 200 + index * 140, y: 500 },
        root as never,
      ) as unknown as BpmnShape;
      created.push(shape.id);
      session.assertInvariants(`created ${String(index)}`);
    }
    for (let index = 1; index < created.length; index += 1) {
      session.modeling.connect(
        session.shape(created[index - 1]!),
        session.shape(created[index]!),
      );
      session.assertInvariants(`connected ${String(index)}`);
    }

    // Undo everything — after every step the model must be consistent.
    let steps = 0;
    while (session.commandStack.canUndo()) {
      session.undo();
      session.assertInvariants(`rollback ${String(++steps)}`);
      if (steps > 200) throw new Error("The rollback does not end.");
    }

    for (const id of created) {
      expect(session.has(id)).toBe(false);
    }
    // The initial state must be restorable byte-identically.
    const snapshot = semanticSnapshot(session.definitions());
    const pristine = await openSession(
      corpus("repo-seed-customer-service.bpmn"),
    );
    expect(snapshot).toEqual(semanticSnapshot(pristine.definitions()));

    session.destroy();
    pristine.destroy();
  });
});

describe("corpus run", () => {
  const files = [
    "repo-seed-customer-service.bpmn",
    "repo-seed-goods-receipt.bpmn",
    "repo-seed-order-callactivity.bpmn",
    "repo-seed-risk-management.bpmn",
    "repo-seed-tour-planning.bpmn",
    "repo-prd-procurement.bpmn",
    "repo-prd-sales-with-gateway.bpmn",
    "repo-parser-mixed-types-subprocess.bpmn",
    "synth-collaboration-pools-lanes.bpmn",
    "synth-boundary-events.bpmn",
    "synth-all-task-types.bpmn",
    "synth-all-gateway-types.bpmn",
    "synth-nested-subprocesses.bpmn",
    "synth-excel-import-lanes.bpmn",
    "synth-large-flat-process.bpmn",
  ];

  it.each(files)(
    "%s can be loaded, edited and written back without loss",
    async (file) => {
      const session = await openSession(corpus(file));

      // A small edit that is permissible for every diagram: create a node,
      // name it, move it, delete it again.
      //
      // The container is deliberately not blindly the root: in a
      // collaboration diagram the root is a `bpmn:Collaboration`, and that has
      // no `flowElements`. A node placed there is visible in the editor and
      // missing from the file.
      const root = session.root();
      const pool = session.elementRegistry
        .getAll()
        .find(
          (element) => boOf(element as never)?.$type === "bpmn:Participant",
        );
      const container = (pool ?? root) as never;

      const shape = session.modeling.createShape(
        { type: "bpmn:Task", name: "Review step" },
        { x: 60, y: 700 },
        container,
      ) as unknown as BpmnShape;
      session.assertInvariants(`${file}: created`);

      session.modeling.updateLabel(shape, "Review step (changed)");
      session.assertInvariants(`${file}: labelled`);

      session.modeling.moveShape(shape as never, { x: 40, y: 0 }, container);
      session.assertInvariants(`${file}: moved`);

      const before = semanticSnapshot(session.definitions());
      const xml = await session.exportXml();
      const reopened = await openSession(xml);
      expect(semanticSnapshot(reopened.definitions())).toEqual(before);

      session.modeling.removeShape(session.shape(shape.id) as never);
      session.assertInvariants(`${file}: deleted`);

      session.destroy();
      reopened.destroy();
    },
  );
});
