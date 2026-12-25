/// <reference lib="dom" />

/**
 * Resizing (item 5) as well as copy, paste, duplicate (item 6).
 *
 * The most important test of this file is the last one: **`arctos:grcMetadata`
 * must survive the copy, and the identifier must be new.** Both together are
 * the actual requirement — a copy without GRC data silently loses the link
 * to risks and controls, a copy with the same identifier produces a file
 * that no tool can read any more.
 */

import { beforeEach, describe, expect, it } from "vitest";

import type { BpmnCopyPaste } from "../../src/editor/CopyPaste";
import type { ResizeBehavior } from "../../src/editor/ResizeBehavior";
import { resizeBounds } from "../../src/editor/ResizeBehavior";
import { minDimensionsFor } from "../../src/modeling/BpmnRules";
import { snapshotOf } from "../../src/editor/copy/serialize";
import { COLLABORATION, SIMPLE_PROCESS } from "../modeling/helpers/fixtures";
import { act, openEditor, type EditorHarness } from "./helpers/editor";

let harness: EditorHarness;

beforeEach(() => {
  document.body.replaceChildren();
});

/** A task with an ARCTOS extension — the case this is about. */
const GRC_PROCESS = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
                  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
                  xmlns:di="http://www.omg.org/spec/DD/20100524/DI"
                  xmlns:arctos="https://arctos.grc/schema/bpmn/1.0"
                  id="Definitions_G" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_G" isExecutable="false">
    <bpmn:userTask id="Task_G" name="Zahlung freigeben">
      <bpmn:extensionElements>
        <arctos:grcMetadata>
          <arctos:riskRefs>
            <arctos:riskRef id="risk-4711" title="Zahlungsbetrug" />
          </arctos:riskRefs>
        </arctos:grcMetadata>
      </bpmn:extensionElements>
    </bpmn:userTask>
    <bpmn:subProcess id="Sub_G" name="Prüfen">
      <bpmn:task id="Inner_G" name="Beleg lesen" />
    </bpmn:subProcess>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_G">
    <bpmndi:BPMNPlane id="Plane_G" bpmnElement="Process_G">
      <bpmndi:BPMNShape id="Task_G_di" bpmnElement="Task_G">
        <dc:Bounds x="160" y="80" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Sub_G_di" bpmnElement="Sub_G" isExpanded="true">
        <dc:Bounds x="320" y="60" width="350" height="200" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Inner_G_di" bpmnElement="Inner_G">
        <dc:Bounds x="360" y="100" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

describe("Minimum dimensions", () => {
  it("computes the corner against the lower bound", () => {
    const bounds = { x: 0, y: 0, width: 100, height: 80 };
    const min = { width: 50, height: 50 };
    expect(resizeBounds(bounds, "se", { x: -80, y: -60 }, min)).toEqual({
      x: 0,
      y: 0,
      width: 50,
      height: 50,
    });
    // The north-west corner moves the origin along with it.
    expect(resizeBounds(bounds, "nw", { x: 20, y: 10 }, min)).toEqual({
      x: 20,
      y: 10,
      width: 80,
      height: 70,
    });
  });

  it("gives a pool a size that still reads as a pool", async () => {
    harness = await openEditor(COLLABORATION);
    const pool = harness.session.elementRegistry
      .getAll()
      .find(
        (element) =>
          (element.businessObject as { $type?: string } | undefined)?.$type ===
          "bpmn:Participant",
      );
    expect(pool).toBeDefined();
    const min = minDimensionsFor(pool as never);
    expect(min.width).toBeGreaterThanOrEqual(300);
    harness.destroy();
  });
});

describe("Resizing", () => {
  it("enlarges a subprocess and keeps the invariants", async () => {
    harness = await openEditor(GRC_PROCESS);
    const resize = harness.service<ResizeBehavior>("resizeBehavior");
    const sub = harness.session.shape("Sub_G");
    const before = { width: sub.width, height: sub.height };

    act(
      harness,
      "enlarge subprocess",
      () => resize.resizeBy(sub, "se", { x: 60, y: 40 }),
      {
        undoSteps: 1,
        after: () => {
          expect(sub.width).toBe(before.width + 60);
          expect(sub.height).toBe(before.height + 40);
          expect(harness.said()).toContain("is now");
        },
        afterUndo: () => {
          expect(sub.width).toBe(before.width);
        },
      },
    );
    harness.destroy();
  });

  it("refuses to shrink below the minimum size", async () => {
    harness = await openEditor(GRC_PROCESS);
    const resize = harness.service<ResizeBehavior>("resizeBehavior");
    const sub = harness.session.shape("Sub_G");
    const min = minDimensionsFor(sub);
    expect(resize.resizeBy(sub, "se", { x: -1000, y: -1000 })).toBe(true);
    expect(sub.width).toBe(min.width);
    expect(sub.height).toBe(min.height);
    // A further attempt changes nothing any more and says so.
    expect(resize.resizeBy(sub, "se", { x: -100, y: -100 })).toBe(false);
    expect(harness.said()).toContain("Minimum size");
    harness.session.assertInvariants("after shrinking");
    harness.destroy();
  });

  it("refuses to resize an event", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const resize = harness.service<ResizeBehavior>("resizeBehavior");
    expect(
      resize.resizeBy(harness.session.shape("StartEvent_1"), "se", {
        x: 20,
        y: 20,
      }),
    ).toBe(false);
    expect(harness.said()).toContain("cannot be resized");
    harness.destroy();
  });

  it("sets the minimum dimensions for dragging the handles too", async () => {
    harness = await openEditor(GRC_PROCESS);
    const context: {
      shape: unknown;
      direction: string;
      minDimensions?: { width: number };
    } = { shape: harness.session.shape("Sub_G"), direction: "se" };
    harness.session.eventBus.fire("resize.start", { context } as never);
    expect(context.minDimensions?.width).toBe(140);
    harness.destroy();
  });
});

describe("Copy and paste", () => {
  it("carries arctos:grcMetadata along and assigns a new identifier", async () => {
    // Without an exception: since the fix of finding 3
    // (`STUFE2-B1-EDITOR.md` §6), `DUPLICATE_ID` only checks BPMN and DI
    // identifiers. The foreign key `arctos:riskRef/@id` no longer counts —
    // the next test records exactly that.
    harness = await openEditor(GRC_PROCESS);
    const clipboard = harness.service<BpmnCopyPaste>("bpmnCopyPaste");
    const original = harness.session.shape("Task_G");

    clipboard.copy([original]);
    expect(harness.said()).toContain("GRC details");

    const pasted = act(
      harness,
      "paste",
      () => clipboard.paste({ x: 200, y: 400 }),
      { undoSteps: 1 },
    ).value;

    expect(pasted).toHaveLength(1);
    const copy = pasted[0]!;
    expect(copy.id).not.toBe(original.id);

    const bo = copy.businessObject as {
      $type: string;
      name?: unknown;
      extensionElements?: { values?: unknown[] };
    };
    expect(bo.$type).toBe("bpmn:UserTask");
    expect(bo.name).toBe("Zahlung freigeben");

    const snapshot = snapshotOf(copy.businessObject);
    const grc = JSON.stringify(snapshot);
    expect(grc).toContain("arctos:GrcMetadata");
    expect(grc).toContain("risk-4711");

    // The copy shares **no** object with the original.
    const originalExtensions = (
      original.businessObject as { extensionElements?: unknown }
    ).extensionElements;
    expect(bo.extensionElements).not.toBe(originalExtensions);
    harness.destroy();
  });

  it("does not count the foreign key arctos:riskRef/@id as a duplicate identifier", async () => {
    // The cross-check for the fixed finding 3: two tasks carrying the same
    // risk are the normal case — in the editor when copying just as in every
    // hand-maintained file. `risk-4711` appears twice in the document after
    // pasting and is nevertheless not an error.
    harness = await openEditor(GRC_PROCESS);
    const clipboard = harness.service<BpmnCopyPaste>("bpmnCopyPaste");
    clipboard.copy([harness.session.shape("Task_G")]);
    clipboard.paste({ x: 200, y: 400 });

    const xml = await harness.session.exportXml();
    expect(xml.split("risk-4711").length - 1).toBe(2);
    expect(harness.session.checkInvariants()).toEqual([]);
    harness.destroy();
  });

  it("still reports a duplicate BPMN identifier", async () => {
    // The restriction must not weaken the check: a `bpmn:` identifier made
    // identical by hand still fires unchanged.
    harness = await openEditor(GRC_PROCESS);
    const task = harness.session.shape("Task_G");
    const sub = harness.session.shape("Sub_G");
    (sub.businessObject as unknown as Record<string, unknown>)["id"] = (
      task.businessObject as unknown as Record<string, unknown>
    )["id"];

    expect(harness.session.checkInvariants().map((v) => v.code)).toContain(
      "DUPLICATE_ID",
    );
    harness.destroy();
  });

  it("duplicates a selection including an edge and keeps the invariants", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const clipboard = harness.service<BpmnCopyPaste>("bpmnCopyPaste");
    const elements = [
      harness.session.shape("Task_1"),
      harness.session.shape("Gateway_1"),
      harness.session.connection("Flow_2"),
    ];
    const before = harness.session.elementRegistry.getAll().length;

    act(harness, "duplicate", () => clipboard.duplicate(elements), {
      undoSteps: 1,
      after: () => {
        expect(harness.session.elementRegistry.getAll().length).toBeGreaterThan(
          before,
        );
        expect(harness.said()).toContain("duplicated");
      },
      afterUndo: () => {
        expect(harness.session.elementRegistry.getAll().length).toBe(before);
      },
    });
    harness.destroy();
  });

  it("cuts and pastes again", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const clipboard = harness.service<BpmnCopyPaste>("bpmnCopyPaste");
    const before = harness.session.elementRegistry.getAll().length;

    act(
      harness,
      "cut",
      () => clipboard.cut([harness.session.shape("Task_1")]),
      {
        undoSteps: 1,
        after: () => {
          expect(harness.session.has("Task_1")).toBe(false);
        },
        afterUndo: () => {
          expect(harness.session.elementRegistry.getAll().length).toBe(before);
        },
      },
    );
    harness.destroy();
  });

  it("announces when the clipboard is empty", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const clipboard = harness.service<BpmnCopyPaste>("bpmnCopyPaste");
    expect(clipboard.paste()).toHaveLength(0);
    expect(harness.said()).toContain("empty");
    harness.destroy();
  });

  it("copies no references: the updater re-establishes them", () => {
    const snapshot = snapshotOf({
      $type: "bpmn:SequenceFlow",
      id: "Flow_X",
      name: "ja",
      sourceRef: { $type: "bpmn:Task", id: "A" },
      targetRef: { $type: "bpmn:Task", id: "B" },
    } as never);
    expect(snapshot.attrs["name"]).toBe("ja");
    expect(Object.keys(snapshot.attrs)).not.toContain("id");
    expect(Object.keys(snapshot.children)).not.toContain("sourceRef");
    expect(Object.keys(snapshot.children)).not.toContain("targetRef");
  });
});
