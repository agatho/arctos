/// <reference lib="dom" />

/**
 * Direct labelling (brief item 3).
 *
 * Double click and `F2`, text field over the element, multi-line, `Escape`
 * discards, `Enter` commits, `Tab` moves on — and after every commit the
 * invariants hold, also after the undo.
 */

import { beforeEach, describe, expect, it } from "vitest";

import type { LabelEditing } from "../../src/editor/LabelEditing";
import { SIMPLE_PROCESS } from "../modeling/helpers/fixtures";
import { act, openEditor, type EditorHarness } from "./helpers/editor";

let harness: EditorHarness;

beforeEach(() => {
  document.body.replaceChildren();
});

function nameOf(harness: EditorHarness, id: string): string {
  const bo = harness.session.element(id).businessObject as { name?: unknown };
  return typeof bo.name === "string" ? bo.name : "";
}

describe("opening", () => {
  it("opens a multi-line field with an accessible name", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const editing = harness.service<LabelEditing>("labelEditing");
    expect(editing.activate(harness.session.shape("Task_1"))).toBe(true);

    const input = editing.input();
    expect(input).not.toBeNull();
    expect(input?.tagName.toLowerCase()).toBe("textarea");
    expect(input?.value).toBe("Antrag pruefen");
    expect(input?.getAttribute("aria-label")).toContain("Label of");
    expect(document.activeElement).toBe(input);
    expect(harness.said()).toContain("Editing the label");
    editing.cancel();
    harness.destroy();
  });

  it("opens on double click on the element", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const editing = harness.service<LabelEditing>("labelEditing");
    harness.session.eventBus.fire("element.dblclick", {
      element: harness.session.shape("Gateway_1"),
    } as never);
    expect(editing.isActive()).toBe(true);
    editing.cancel();
    harness.destroy();
  });

  it("opens the focused element with F2", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    harness.session
      .get<{ select(element: unknown): void }>("selection")
      .select(harness.session.shape("Task_1"));
    harness.key({ key: "F2" });
    expect(harness.service<LabelEditing>("labelEditing").isActive()).toBe(true);
    harness.service<LabelEditing>("labelEditing").cancel();
    harness.destroy();
  });

  it("edits the labelled element when given a label", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const editing = harness.service<LabelEditing>("labelEditing");
    const label = harness.session.elementRegistry
      .getAll()
      .find(
        (element) =>
          (element as { labelTarget?: unknown }).labelTarget !== undefined,
      );
    expect(label).toBeDefined();
    editing.activate(label as never);
    expect(editing.input()?.getAttribute("aria-label")).toContain(
      "start event",
    );
    editing.cancel();
    harness.destroy();
  });
});

describe("committing and discarding", () => {
  it("commits with Enter and keeps the invariants, also after undo", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const editing = harness.service<LabelEditing>("labelEditing");

    act(
      harness,
      "commit label",
      () => {
        editing.activate(harness.session.shape("Task_1"));
        const input = editing.input();
        if (input) input.value = "Antrag sorgfältig prüfen";
        input?.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
        );
      },
      {
        undoSteps: 1,
        after: () => {
          expect(nameOf(harness, "Task_1")).toBe("Antrag sorgfältig prüfen");
          expect(harness.said()).toContain("labelled");
        },
        afterUndo: () => {
          expect(nameOf(harness, "Task_1")).toBe("Antrag pruefen");
        },
      },
    );
    harness.destroy();
  });

  it("discards with Escape without a command", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const editing = harness.service<LabelEditing>("labelEditing");
    const canUndoBefore = harness.session.commandStack.canUndo();

    editing.activate(harness.session.shape("Task_1"));
    const input = editing.input();
    if (input) input.value = "wird verworfen";
    input?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );

    expect(nameOf(harness, "Task_1")).toBe("Antrag pruefen");
    expect(harness.session.commandStack.canUndo()).toBe(canUndoBefore);
    expect(harness.said()).toBe("Label discarded.");
    harness.session.assertInvariants("after discarding");
    harness.destroy();
  });

  it("lets Shift+Enter break the line instead of committing", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const editing = harness.service<LabelEditing>("labelEditing");
    editing.activate(harness.session.shape("Task_1"));
    editing.input()?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        shiftKey: true,
        bubbles: true,
      }),
    );
    expect(editing.isActive()).toBe(true);
    editing.cancel();
    harness.destroy();
  });

  it("commits a multi-line label verbatim", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const editing = harness.service<LabelEditing>("labelEditing");
    act(harness, "label on several lines", () => {
      editing.activate(harness.session.shape("Task_1"));
      const input = editing.input();
      if (input) input.value = "Antrag\nsorgfältig\nprüfen";
      editing.complete();
    });
    expect(nameOf(harness, "Task_1")).toBe("Antrag\nsorgfältig\nprüfen");
    harness.destroy();
  });

  it("removes an emptied label", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const editing = harness.service<LabelEditing>("labelEditing");
    act(
      harness,
      "clear label",
      () => {
        editing.activate(harness.session.shape("StartEvent_1"));
        const input = editing.input();
        if (input) input.value = "";
        editing.complete();
      },
      {
        undoSteps: 1,
        after: () => {
          expect(nameOf(harness, "StartEvent_1")).toBe("");
          expect(harness.said()).toContain("removed");
        },
        afterUndo: () => {
          expect(nameOf(harness, "StartEvent_1")).toBe("Antrag geht ein");
        },
      },
    );
    harness.destroy();
  });
});

describe("Tab key", () => {
  it("commits and opens the next element", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const editing = harness.service<LabelEditing>("labelEditing");
    editing.activate(harness.session.shape("StartEvent_1"));
    const input = editing.input();
    if (input) input.value = "Antrag eingegangen";
    input?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true }),
    );

    expect(nameOf(harness, "StartEvent_1")).toBe("Antrag eingegangen");
    expect(editing.isActive()).toBe(true);
    expect(editing.isActive(harness.session.shape("StartEvent_1"))).toBe(false);
    editing.cancel();
    harness.session.assertInvariants("after the Tab move");
    harness.destroy();
  });
});
