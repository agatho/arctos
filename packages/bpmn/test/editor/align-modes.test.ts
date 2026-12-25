/// <reference lib="dom" />

/**
 * Align, distribute, grid (brief item 8) and the mode switch (plan §2.4).
 *
 * On the mode switch: what is checked is that it has **one** truth. `read`
 * does not register the editing modules; `editorConfig.editable` reads that
 * off instead of claiming it a second time. A test that holds the two
 * against each other is the only way to keep that open — otherwise the
 * option drifts away from the module list and the palette offers buttons
 * that do nothing.
 */

import { beforeEach, describe, expect, it } from "vitest";

import type { AlignDistribute } from "../../src/editor/AlignDistribute";
import { isAlignable } from "../../src/editor/AlignDistribute";
import { editorModulesFor, editorServicesFor } from "../../src/editor/modules";
import type { EditorConfiguration } from "../../src/editor/config";
import type { PaletteChrome } from "../../src/editor/PaletteChrome";
import { modulesFor } from "../../src/viewer/modules";
import { COLLABORATION, SIMPLE_PROCESS } from "../modeling/helpers/fixtures";
import { act, openEditor, type EditorHarness } from "./helpers/editor";

let harness: EditorHarness;

beforeEach(() => {
  document.body.replaceChildren();
});

interface SelectionLike {
  select(elements: unknown, add?: boolean): void;
}

describe("aligning and distributing", () => {
  it("aligns at least two shapes and reverts it", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const align = harness.service<AlignDistribute>("alignDistribute");
    const task = harness.session.shape("Task_1");
    const gateway = harness.session.shape("Gateway_1");
    const before = { task: task.y, gateway: gateway.y };

    act(harness, "align top", () => align.align("top", [task, gateway]), {
      undoSteps: 1,
      after: () => {
        expect(task.y).toBe(gateway.y);
        expect(harness.said()).toContain("aligned");
      },
      afterUndo: () => {
        expect(task.y).toBe(before.task);
        expect(gateway.y).toBe(before.gateway);
      },
    });
    harness.destroy();
  });

  it("distributes three shapes evenly", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const align = harness.service<AlignDistribute>("alignDistribute");
    const elements = [
      harness.session.shape("StartEvent_1"),
      harness.session.shape("Task_1"),
      harness.session.shape("EndEvent_1"),
    ];
    act(harness, "distribute horizontally", () =>
      align.distribute("horizontal", elements),
    );
    expect(harness.said()).toContain("distributed");
    harness.destroy();
  });

  it("refuses a selection that is too small and says why", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const align = harness.service<AlignDistribute>("alignDistribute");
    expect(align.align("left", [harness.session.shape("Task_1")])).toBe(false);
    expect(harness.said()).toContain("at least two");
    expect(
      align.distribute("horizontal", [
        harness.session.shape("Task_1"),
        harness.session.shape("Gateway_1"),
      ]),
    ).toBe(false);
    expect(harness.said()).toContain("at least three");
    harness.destroy();
  });

  it("does not align pools, lanes, edges and labels", async () => {
    harness = await openEditor(COLLABORATION);
    for (const element of harness.session.elementRegistry.getAll()) {
      const type = (element.businessObject as { $type?: string } | undefined)
        ?.$type;
      if (type === "bpmn:Participant" || type === "bpmn:Lane") {
        expect(
          isAlignable(element as never),
          `${element.id} should be off limits`,
        ).toBe(false);
      }
      if (Array.isArray((element as { waypoints?: unknown }).waypoints)) {
        expect(isAlignable(element as never)).toBe(false);
      }
    }
    harness.destroy();
  });

  it("toggles snapping to the grid", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const align = harness.service<AlignDistribute>("alignDistribute");
    const first = align.toggleGrid();
    expect(align.gridActive()).toBe(first);
    const second = align.toggleGrid();
    expect(second).toBe(!first);
    harness.destroy();
  });
});

describe("mode and chrome", () => {
  it("builds on the viewer's module list", () => {
    const viewer = modulesFor("read");
    const editor = editorModulesFor({ mode: "edit" });
    for (const module of viewer) {
      expect(editor).toContain(module);
    }
    expect(editor.length).toBeGreaterThan(viewer.length);
  });

  it("registers nothing at all in read mode with chrome=minimal", () => {
    expect(editorServicesFor({ mode: "read", chrome: "minimal" })).toEqual([]);
    expect(editorModulesFor({ mode: "read", chrome: "minimal" })).toEqual(
      modulesFor("read"),
    );
  });

  it("registers only the surface in read mode with chrome=full", () => {
    const services = editorServicesFor({ mode: "read", chrome: "full" });
    expect(services).toContain("paletteProvider");
    expect(services).toContain("editorAnnouncer");
    // No editing: no context menu, no keyboard commands, no creation.
    expect(services).not.toContain("contextPadProvider");
    expect(services).not.toContain("editorKeyboard");
    expect(services).not.toContain("elementCreation");
  });

  it("reads `editable` off the module list, not from an option", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const config = harness.service<EditorConfiguration>("editorConfig");
    // `modeling` is registered ⇒ editable, without anyone having said so.
    expect(config.editable).toBe(true);
    expect(config.showsChrome).toBe(true);
    harness.destroy();
  });

  it("shows the reason in the palette's name when not editing", async () => {
    harness = await openEditor(SIMPLE_PROCESS, {
      editor: { editable: false, chrome: "full" },
    });
    const node = harness
      .service<PaletteChrome>("paletteChrome")
      .element() as HTMLElement;
    expect(node.getAttribute("aria-label")).toContain("view only");
    expect(node.getAttribute("aria-label")).toContain("process modeller");
    harness.destroy();
  });

  it("refuses creation in read mode with a reason", async () => {
    harness = await openEditor(SIMPLE_PROCESS, {
      editor: { editable: false, chrome: "full" },
    });
    const before = harness.session.elementRegistry.getAll().length;
    const button = (
      harness.service<PaletteChrome>("paletteChrome").element() as HTMLElement
    ).querySelector<HTMLElement>("button.entry");
    button?.click();
    expect(harness.session.elementRegistry.getAll().length).toBe(before);
    expect(harness.said()).toContain("process modeller");
    harness.destroy();
  });

  it("accepts its own stock and its own reason", async () => {
    harness = await openEditor(SIMPLE_PROCESS, {
      editor: {
        hidePaletteItems: ["create.group", "create.data-store"],
        disabledReason: "Approval in progress.",
        gridStep: 10,
      },
    });
    const config = harness.service<EditorConfiguration>("editorConfig");
    expect(config.paletteItems.some((item) => item.id === "create.group")).toBe(
      false,
    );
    expect(config.gridStep).toBe(10);
    expect(config.disabledReason).toBe("Approval in progress.");

    const task = harness.session.shape("Task_1");
    harness.service<SelectionLike>("selection").select(task);
    const before = task.x;
    harness.key({ key: "ArrowRight", shiftKey: true });
    expect(task.x).toBe(before + 10);
    harness.destroy();
  });
});
