/// <reference lib="dom" />

/**
 * Keyboard operation (brief item 7).
 *
 * The standard the work is measured against: **without a mouse it must be
 * possible to build a complete diagram.** The last test of this file builds
 * one — six elements, five edges, labelled — exclusively via
 * `KeyboardEvent`s, exports it and checks the invariants over the
 * *re-imported* result. Not over the editor state: what counts is the file.
 *
 * Audit finding S14-10 (not a single keyboard handler in the existing
 * module) is the yardstick checked against here.
 */

import { beforeEach, describe, expect, it } from "vitest";

import type { AlignDistribute } from "../../src/editor/AlignDistribute";
import type { ConnectMode } from "../../src/editor/ConnectMode";
import type { EditorKeyboard } from "../../src/editor/Keyboard";
import type { LabelEditing } from "../../src/editor/LabelEditing";
import type { PaletteChrome } from "../../src/editor/PaletteChrome";
import { arrowDelta } from "../../src/editor/Keyboard";
import { checkInvariants } from "../../src/modeling/invariants";
import { importXml } from "../../src/model/index";
import { SIMPLE_PROCESS } from "../modeling/helpers/fixtures";
import { openEditor, type EditorHarness } from "./helpers/editor";

let harness: EditorHarness;

beforeEach(() => {
  document.body.replaceChildren();
});

/** An empty diagram — the starting point of building without a mouse. */
const EMPTY_PROCESS = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
                  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
                  xmlns:di="http://www.omg.org/spec/DD/20100524/DI"
                  id="Definitions_E" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_E" isExecutable="false" />
  <bpmndi:BPMNDiagram id="Diagram_E">
    <bpmndi:BPMNPlane id="Plane_E" bpmnElement="Process_E" />
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

interface SelectionLike {
  get(): Array<{ id: string }>;
  select(element: unknown, add?: boolean): void;
}

function selection(harness: EditorHarness): SelectionLike {
  return harness.service<SelectionLike>("selection");
}

/** The currently focused element in the DOM. */
function active(): HTMLElement | null {
  return document.activeElement instanceof HTMLElement
    ? document.activeElement
    : null;
}

/**
 * Creates an element **exclusively via the keyboard**.
 *
 * `F6` into the palette, `↓` down to the desired entry, `Enter`. Exactly the
 * sequence a user without a pointing device performs — no call to an editor
 * method, no mouse.
 */
function createViaKeyboard(harness: EditorHarness, action: string): void {
  harness.key({ key: "F6" });
  const focused = active();
  expect(focused, "F6 did not move the focus into the palette").not.toBeNull();

  const buttons = Array.from(
    (
      harness.service<PaletteChrome>("paletteChrome").element() as HTMLElement
    ).querySelectorAll<HTMLElement>("button.entry"),
  );
  const target = buttons.findIndex(
    (button) => button.getAttribute("data-action") === action,
  );
  expect(target, `palette entry ${action} is missing`).toBeGreaterThanOrEqual(
    0,
  );

  for (let step = 0; step < target; step += 1) {
    harness.key({ key: "ArrowDown" }, active() ?? undefined);
  }
  expect(active()?.getAttribute("data-action")).toBe(action);
  harness.key({ key: "Enter" }, active() ?? undefined);
}

/** Labels the selected element via `F2`. */
function labelViaKeyboard(harness: EditorHarness, text: string): void {
  harness.key({ key: "F2" });
  const editing = harness.service<LabelEditing>("labelEditing");
  const input = editing.input();
  expect(input, "F2 opened no input field").not.toBeNull();
  // The keystroke itself cannot be reproduced in jsdom (there is no text
  // input engine); everything else — commit, returning focus, announcement —
  // again runs via real events.
  if (input) input.value = text;
  input?.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
  );
}

describe("key bindings", () => {
  it("converts arrow keys into grid steps", () => {
    expect(arrowDelta("ArrowRight", 20)).toEqual({ x: 20, y: 0 });
    expect(arrowDelta("ArrowUp", 20)).toEqual({ x: 0, y: -20 });
    expect(arrowDelta("Enter", 20)).toBeNull();
  });

  it("moves the selection on the grid with Shift and arrow", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const task = harness.session.shape("Task_1");
    selection(harness).select(task);
    const before = { x: task.x, y: task.y };

    harness.key({ key: "ArrowRight", shiftKey: true });
    expect(task.x).toBe(before.x + 20);
    harness.session.assertInvariants("after moving");
    expect(harness.said()).toContain("moved");

    harness.key({ key: "ArrowLeft", shiftKey: true, altKey: true });
    expect(task.x).toBe(before.x + 19);
    harness.session.assertInvariants("after fine moving");

    harness.key({ key: "z", ctrlKey: true });
    harness.key({ key: "z", ctrlKey: true });
    expect(task.x).toBe(before.x);
    harness.session.assertInvariants("after undoing twice");
    harness.destroy();
  });

  it("leaves bare arrow keys to the viewer", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const task = harness.session.shape("Task_1");
    selection(harness).select(task);
    const before = task.x;
    harness.key({ key: "ArrowRight" });
    expect(task.x).toBe(before);
    harness.destroy();
  });

  it("deletes the selection and restores it with Ctrl+Z", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    selection(harness).select(harness.session.shape("Task_1"));

    harness.key({ key: "Delete" });
    expect(harness.session.has("Task_1")).toBe(false);
    harness.session.assertInvariants("after deleting");
    expect(harness.said()).toContain("deleted");

    harness.key({ key: "z", ctrlKey: true });
    expect(harness.session.has("Task_1")).toBe(true);
    harness.session.assertInvariants("after undo");

    harness.key({ key: "y", ctrlKey: true });
    expect(harness.session.has("Task_1")).toBe(false);
    harness.session.assertInvariants("after redo");
    harness.destroy();
  });

  it("copies and pastes with Ctrl+C and Ctrl+V", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    selection(harness).select(harness.session.shape("Task_1"));
    const before = harness.session.elementRegistry.getAll().length;

    harness.key({ key: "c", ctrlKey: true });
    expect(harness.said()).toContain("copied");
    harness.key({ key: "v", ctrlKey: true });
    expect(harness.session.elementRegistry.getAll().length).toBeGreaterThan(
      before,
    );
    harness.session.assertInvariants("after pasting");

    harness.key({ key: "z", ctrlKey: true });
    expect(harness.session.elementRegistry.getAll().length).toBe(before);
    harness.session.assertInvariants("after undo");
    harness.destroy();
  });

  it("selects everything with Ctrl+A", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    harness.key({ key: "a", ctrlKey: true });
    expect(selection(harness).get().length).toBeGreaterThan(5);
    expect(harness.said()).toContain("selected");
    harness.destroy();
  });

  it("toggles the grid with g", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const align = harness.service<AlignDistribute>("alignDistribute");
    const before = align.gridActive();
    harness.key({ key: "g" });
    expect(align.gridActive()).toBe(!before);
    expect(harness.said()).toContain("grid");
    harness.destroy();
  });

  it("opens the context menu with Shift+F10 and focuses the first entry", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    selection(harness).select(harness.session.shape("Task_1"));
    harness.key({ key: "F10", shiftKey: true });
    const pad = harness.canvasContainer.querySelector(".djs-context-pad");
    expect(pad).not.toBeNull();
    expect(active()?.classList.contains("entry")).toBe(true);
    harness.destroy();
  });
});

describe("connecting without a mouse", () => {
  it("cycles through the permitted targets and connects with Enter", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const connect = harness.service<ConnectMode>("connectMode");
    selection(harness).select(harness.session.shape("Task_1"));

    harness.key({ key: "c" });
    expect(connect.isActive()).toBe(true);
    const first = connect.current();
    harness.key({ key: "ArrowRight" });
    expect(connect.current()).not.toBe(first);
    expect(harness.said()).toContain("Target");

    const before = harness.session.elementRegistry.getAll().length;
    harness.key({ key: "Enter" });
    expect(connect.isActive()).toBe(false);
    expect(harness.session.elementRegistry.getAll().length).toBe(before + 1);
    harness.session.assertInvariants("after connecting");

    harness.key({ key: "z", ctrlKey: true });
    expect(harness.session.elementRegistry.getAll().length).toBe(before);
    harness.session.assertInvariants("after undo");
    harness.destroy();
  });

  it("cancels with Escape without a change", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const connect = harness.service<ConnectMode>("connectMode");
    selection(harness).select(harness.session.shape("Task_1"));
    const before = harness.session.elementRegistry.getAll().length;

    harness.key({ key: "c" });
    harness.key({ key: "Escape" });
    expect(connect.isActive()).toBe(false);
    expect(harness.session.elementRegistry.getAll().length).toBe(before);
    expect(harness.said()).toBe("Cancelled.");
    harness.destroy();
  });

  it("announces when there is no permitted target", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const connect = harness.service<ConnectMode>("connectMode");
    // No sequence flow leads out of an end event; an association would only
    // go to a text annotation, and there is none here.
    selection(harness).select(harness.session.shape("EndEvent_1"));
    harness.key({ key: "c" });
    expect(connect.isActive()).toBe(false);
    expect(harness.said()).toContain("nothing can be connected");
    harness.destroy();
  });
});

describe("region switching", () => {
  it("moves into the palette and back with F6", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    harness.key({ key: "F6" });
    expect(active()?.closest(".djs-palette")).not.toBeNull();

    harness.key({ key: "F6" }, active() ?? undefined);
    expect(harness.said()).toBe("Canvas.");
    harness.destroy();
  });
});

describe("a diagram without a mouse", () => {
  it("builds six elements and five edges, exports and keeps the invariants", async () => {
    harness = await openEditor(EMPTY_PROCESS);

    const plan: ReadonlyArray<[string, string]> = [
      ["create.start-event", "Antrag geht ein"],
      ["create.user-task", "Antrag prüfen"],
      ["create.exclusive-gateway", "Vollständig?"],
      ["create.service-task", "Bonität abrufen"],
      ["create.business-rule-task", "Entscheidung ableiten"],
      ["create.end-event", "Antrag entschieden"],
    ];

    for (const [action, label] of plan) {
      createViaKeyboard(harness, action);
      labelViaKeyboard(harness, label);
      harness.session.assertInvariants(`after ${action}`);
    }

    const shapes = harness.session.elementRegistry
      .getAll()
      .filter(
        (element) =>
          typeof (element as { width?: number }).width === "number" &&
          (element as { labelTarget?: unknown }).labelTarget === undefined &&
          element.parent !== undefined,
      );
    const connections = harness.session.elementRegistry
      .getAll()
      .filter((element) =>
        Array.isArray((element as { waypoints?: unknown }).waypoints),
      );

    expect(shapes.length).toBe(6);
    expect(connections.length).toBe(5);

    // Everything carries its name — the labelling went through the same field.
    const names = shapes
      .map((element) => (element.businessObject as { name?: unknown }).name)
      .filter((name): name is string => typeof name === "string");
    expect(names).toHaveLength(6);
    expect(names).toContain("Antrag geht ein");
    expect(names).toContain("Antrag entschieden");

    // The actual proof: the **file**.
    const xml = await harness.session.exportXml();
    const { definitions } = await importXml(xml);
    const violations = checkInvariants({ definitions });
    expect(
      violations,
      violations.map((violation) => violation.message).join("\n"),
    ).toHaveLength(0);

    // And it contains the flow, not just six loose boxes.
    expect(xml).toContain("bpmn:sequenceFlow");
    expect(xml.match(/<bpmn:sequenceFlow/g)).toHaveLength(5);
    expect(xml).toContain("Antrag prüfen");

    harness.destroy();
  });

  it("undoes the whole construction step by step", async () => {
    harness = await openEditor(EMPTY_PROCESS);
    for (const action of [
      "create.start-event",
      "create.user-task",
      "create.end-event",
    ]) {
      createViaKeyboard(harness, action);
    }
    const built = harness.session.elementRegistry.getAll().length;
    expect(built).toBeGreaterThan(4);

    let steps = 0;
    while (harness.session.commandStack.canUndo()) {
      harness.key({ key: "z", ctrlKey: true });
      harness.session.assertInvariants(
        `after Ctrl+Z number ${String(++steps)}`,
      );
      expect(steps).toBeLessThan(20);
    }
    // Three user steps, three Ctrl-Z.
    expect(steps).toBe(3);
    expect(
      harness.session.elementRegistry
        .getAll()
        .filter((element) => element.parent !== undefined),
    ).toHaveLength(0);
    harness.destroy();
  });
});

describe("no editing in read mode", () => {
  it("ignores editing keys", async () => {
    harness = await openEditor(SIMPLE_PROCESS, {
      editor: { editable: false },
    });
    const keyboard = harness.service<EditorKeyboard>("editorKeyboard");
    const event = new KeyboardEvent("keydown", { key: "Delete" });
    expect(keyboard.handle(event)).toBe(false);
    expect(harness.session.has("Task_1")).toBe(true);
    harness.destroy();
  });
});
