/// <reference lib="dom" />

/**
 * Palette (brief item 1).
 *
 * Three things are checked: **what** is offered (the curated stock, not the
 * full BPMN palette), **how** it is offered (role, name, groups, keyboard
 * route) and **that** a click or the Enter key produces a valid model —
 * including undo.
 */

import { beforeEach, describe, expect, it } from "vitest";

import { TOOL_IDS } from "../../src/editor/Tools";
import {
  DEFAULT_PALETTE_ITEMS,
  groupsOf,
  paletteCatalog,
} from "../../src/editor/catalog";
import type { ArctosPaletteProvider } from "../../src/editor/PaletteProvider";
import type { PaletteChrome } from "../../src/editor/PaletteChrome";
import { SIMPLE_PROCESS } from "../modeling/helpers/fixtures";
import { act, openEditor, type EditorHarness } from "./helpers/editor";

let harness: EditorHarness;

beforeEach(() => {
  document.body.replaceChildren();
});

describe("stock", () => {
  it("offers the eight types that actually occur", () => {
    const types = new Set(DEFAULT_PALETTE_ITEMS.map((item) => item.type));
    // Inventory `inventar_bpmn_elementtypen.csv`, column `vorkommen_real`.
    for (const type of [
      "bpmn:Task",
      "bpmn:StartEvent",
      "bpmn:EndEvent",
      "bpmn:UserTask",
      "bpmn:ServiceTask",
      "bpmn:ExclusiveGateway",
      "bpmn:CallActivity",
      "bpmn:SubProcess",
    ]) {
      expect(types, `${type} is missing from the stock`).toContain(type);
    }
  });

  it("stays well below the full BPMN palette", () => {
    // The renderer draws 35 types; what is offered is the domain selection.
    expect(DEFAULT_PALETTE_ITEMS.length).toBeLessThan(20);
  });

  it("offers no boundary event — that only comes into being on the host", () => {
    expect(
      DEFAULT_PALETTE_ITEMS.some((item) => item.type === "bpmn:BoundaryEvent"),
    ).toBe(false);
  });

  it("can be extended and thinned out", () => {
    const extended = paletteCatalog({
      additions: [
        {
          id: "create.transaction",
          type: "bpmn:Transaction",
          title: "Transaction",
          group: "structure",
        },
      ],
      exclude: ["create.group"],
    });
    expect(extended.some((item) => item.id === "create.transaction")).toBe(
      true,
    );
    expect(extended.some((item) => item.id === "create.group")).toBe(false);
  });

  it("sorts by group and keeps the order within the group", () => {
    const items = paletteCatalog();
    const groups = items.map((item) => item.group);
    const firstIndex = new Map<string, number>();
    groups.forEach((group, index) => {
      if (!firstIndex.has(group)) firstIndex.set(group, index);
    });
    // No group appears again after it has ended.
    let lastGroup = "";
    const seen = new Set<string>();
    for (const group of groups) {
      if (group !== lastGroup) {
        expect(seen.has(group), `group ${group} is split apart`).toBe(false);
        seen.add(group);
        lastGroup = group;
      }
    }
    expect(groupsOf(items).length).toBeGreaterThan(3);
  });
});

describe("palette in the DOM", () => {
  it("is a toolbar with named groups and buttons", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const chrome = harness.service<PaletteChrome>("paletteChrome");
    const node = chrome.element();
    expect(node).not.toBeNull();
    expect(node?.getAttribute("role")).toBe("toolbar");
    expect(node?.getAttribute("aria-label")).toContain("Element palette");

    const groups = node?.querySelectorAll("[data-group]") ?? [];
    expect(groups.length).toBeGreaterThan(0);
    for (const group of Array.from(groups)) {
      expect(group.getAttribute("role")).toBe("group");
      expect(group.getAttribute("aria-label")).toBeTruthy();
    }

    const buttons = node?.querySelectorAll("button.entry") ?? [];
    // [ARCTOS-FULL-2026-08-31 · OP-031] Stock plus tool group.
    expect(buttons.length).toBe(DEFAULT_PALETTE_ITEMS.length + TOOL_IDS.length);
    for (const button of Array.from(buttons)) {
      expect(button.getAttribute("aria-label")).toBeTruthy();
      expect(button.getAttribute("data-action")).toBeTruthy();
    }
    harness.destroy();
  });

  it("has exactly one tab stop and moves the focus with arrow keys", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const node = harness
      .service<PaletteChrome>("paletteChrome")
      .element() as HTMLElement;
    const buttons = Array.from(
      node.querySelectorAll<HTMLElement>("button.entry"),
    );
    expect(buttons.filter((button) => button.tabIndex === 0)).toHaveLength(1);

    harness.service<PaletteChrome>("paletteChrome").focus();
    expect(document.activeElement).toBe(buttons[0]);

    harness.key({ key: "ArrowDown" }, buttons[0]);
    expect(document.activeElement).toBe(buttons[1]);
    expect(harness.said()).toContain(buttons[1]?.getAttribute("aria-label"));

    harness.key({ key: "End" }, document.activeElement ?? undefined);
    expect(document.activeElement).toBe(buttons[buttons.length - 1]);

    harness.key({ key: "Escape" }, document.activeElement ?? undefined);
    expect(harness.said()).toBe("Left the palette.");
    harness.destroy();
  });
});

describe("creating via the palette", () => {
  it("creates by click and appends to the selection", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const provider = harness.service<ArctosPaletteProvider>("paletteProvider");
    const item = DEFAULT_PALETTE_ITEMS.find(
      (candidate) => candidate.id === "create.user-task",
    );
    expect(item).toBeDefined();

    // The source is deliberately the task and not the end event: no sequence
    // flow may leave a `bpmn:EndEvent`, and the palette would then
    // (correctly) fall back to free placement.
    harness.session
      .get<{ select(element: unknown): void }>("selection")
      .select(harness.session.shape("Task_1"));

    const before = harness.session.elementRegistry.getAll().length;
    const result = act(
      harness,
      "palette: append user task",
      () => provider.createByClick(item!),
      {
        after: () => {
          expect(harness.said()).toContain("appended to");
        },
        afterUndo: () => {
          expect(harness.session.elementRegistry.getAll().length).toBe(before);
        },
      },
    );
    expect(result.value).not.toBeNull();
    expect(result.undoSteps).toBe(1);
    harness.destroy();
  });

  it("creates freely and without overlap when nothing is selected", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const provider = harness.service<ArctosPaletteProvider>("paletteProvider");
    const item = DEFAULT_PALETTE_ITEMS.find(
      (candidate) => candidate.id === "create.task",
    );

    const created = act(harness, "palette: create task freely", () =>
      provider.createByClick(item!),
    ).value;
    expect(created).not.toBeNull();

    const overlapping = harness.session.elementRegistry
      .getAll()
      .filter((element) => {
        const shape = element as {
          x?: number;
          y?: number;
          width?: number;
          height?: number;
          id: string;
        };
        if (shape.id === created?.id) return false;
        if (typeof shape.width !== "number" || created === null) return false;
        return (
          created.x < (shape.x ?? 0) + (shape.width ?? 0) &&
          created.x + created.width > (shape.x ?? 0) &&
          created.y < (shape.y ?? 0) + (shape.height ?? 0) &&
          created.y + created.height > (shape.y ?? 0)
        );
      })
      .filter((element) => (element as { isFrame?: boolean }).isFrame !== true);
    expect(overlapping).toHaveLength(0);
    harness.destroy();
  });

  it("returns the focus to the canvas after creating", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const provider = harness.service<ArctosPaletteProvider>("paletteProvider");
    const item = DEFAULT_PALETTE_ITEMS.find((c) => c.id === "create.task");
    provider.createByClick(item!);
    expect(document.activeElement).toBe(harness.canvasContainer);
    harness.destroy();
  });
});

describe("chrome=full in read mode", () => {
  it("shows the palette disabled together with the reason", async () => {
    harness = await openEditor(SIMPLE_PROCESS, {
      editor: { editable: false, chrome: "full" },
    });
    const node = harness
      .service<PaletteChrome>("paletteChrome")
      .element() as HTMLElement;
    const buttons = Array.from(
      node.querySelectorAll<HTMLElement>("button.entry"),
    );
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(button.getAttribute("aria-label")).toContain("process modeller");
      // Disabled, but reachable — otherwise a keyboard user would never find
      // out that the function exists.
      expect(button.hasAttribute("disabled")).toBe(false);
    }
    harness.destroy();
  });
});
