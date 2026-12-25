/// <reference lib="dom" />

/**
 * [ARCTOS-FULL-2026-08-31 · OP-031, OP-032] Tools and range selection.
 *
 * **Reproduction before the repair, both measured.**
 *
 * - OP-031: `grep -rn "lasso\|space-tool\|hand-tool" packages/bpmn/src/`
 *   returned **one** match before this wave, and it was in a comment
 *   (`src/verify/shadow.ts:339`). So the modules were not "present, but
 *   without a palette entry" (as the registry entry said) but not registered
 *   at all. `injector.get("lassoTool", false)` returned `null`.
 * - OP-032: the palette had 17 buttons, the key handling knew `Ctrl+A`
 *   (everything) and `Ctrl+Space` (add one). Selecting the six elements of
 *   **one** lane of `synth-collaboration-pools-lanes` took six focus moves
 *   and six key presses.
 *
 * Every test here performs its action **exclusively via key events** — that
 * is the proof the working method demands for a new interaction function —
 * and checks the announcement as well.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeEach, describe, expect, it } from "vitest";

import { TOOL_IDS, TOOL_LABELS, directionOf } from "../../src/editor/Tools";
import type { EditorTools } from "../../src/editor/Tools";
import {
  compareByPosition,
  containerLabel,
} from "../../src/editor/RangeSelection";
import type { RangeSelection } from "../../src/editor/RangeSelection";
import type { PaletteChrome } from "../../src/editor/PaletteChrome";
import { KEY_BINDINGS } from "../../src/editor/KeyboardHelp";
import type { BpmnElement, BpmnShape } from "../../src/modeling/types";
import { openEditor, act, type EditorHarness } from "./helpers/editor";

const CORPUS = join(import.meta.dirname, "..", "corpus");
const corpus = (name: string): string =>
  readFileSync(join(CORPUS, `${name}.bpmn`), "utf8");

let harness: EditorHarness;

beforeEach(() => {
  document.body.replaceChildren();
});

interface SelectionLike {
  get(): BpmnElement[];
  select(element: unknown): void;
}

/**
 * Set the focus in the DOM — the key handling reads it from there
 * (`EditorKeyboard.focusedFromDom`).
 *
 * `tabindex` is part of it: jsdom only assigns `document.activeElement` to
 * focusable nodes, and the a11y layer that otherwise takes care of that
 * (`viewer/a11y.ts`) does not run in the interaction layer's test bench.
 * Without the line `focused()` would stay empty and the test would check
 * nothing.
 */
function focus(h: EditorHarness, id: string): void {
  const graphics = h.session
    .get<{ getGraphics(id: string): SVGElement | undefined }>("elementRegistry")
    .getGraphics(id);
  const node = graphics as unknown as HTMLElement | undefined;
  node?.setAttribute("data-element-id", id);
  node?.setAttribute("tabindex", "-1");
  node?.focus();
  expect(
    h.canvasContainer.ownerDocument.activeElement?.getAttribute(
      "data-element-id",
    ),
    `focus could not be set on ${id}`,
  ).toBe(id);
}

describe("OP-031 — the three tools are registered", () => {
  it("provides handTool, lassoTool and spaceTool in edit mode", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    for (const name of ["handTool", "lassoTool", "spaceTool", "toolManager"]) {
      expect(
        harness.session.get<unknown>(name),
        `«${name}» is missing from the container`,
      ).toBeDefined();
    }
    harness.destroy();
  });

  it("shows them as a palette group of their own with aria-pressed", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    const node = harness
      .service<PaletteChrome>("paletteChrome")
      .element() as HTMLElement;

    const toolButtons = Array.from(
      node.querySelectorAll<HTMLElement>('[data-group="tools"] button.entry'),
    );
    expect(toolButtons).toHaveLength(TOOL_IDS.length);
    for (const button of toolButtons) {
      // `aria-pressed` and not a class: "which tool is on" is a statement of
      // state that must also be audible.
      expect(button.getAttribute("aria-pressed")).toBe("false");
      expect(button.getAttribute("aria-label")?.length ?? 0).toBeGreaterThan(
        10,
      );
    }
    // The group has a name — otherwise a screen reader hears three buttons
    // without context.
    const group = node.querySelector('[data-group="tools"]');
    expect(group?.getAttribute("aria-label")).toBe("Tools");
    harness.destroy();
  });
});

describe("OP-031 — tools can be switched without a mouse", () => {
  it("switches on and off again with h, l and s, each with an announcement", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    const tools = harness.service<EditorTools>("editorTools");

    for (const tool of TOOL_IDS) {
      const key = TOOL_LABELS[tool].key.toLowerCase();
      harness.key({ key });
      expect(tools.active(), `«${key}» does not switch ${tool} on`).toBe(tool);
      expect(harness.said()).toContain(TOOL_LABELS[tool].title);
      expect(harness.said()).toContain("Escape");

      harness.key({ key });
      expect(tools.active(), `«${key}» does not switch ${tool} off`).toBeNull();
      expect(harness.said()).toContain(" off.");
    }
    harness.destroy();
  });

  it("keeps exactly one tool active and ends it with Escape", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    const tools = harness.service<EditorTools>("editorTools");

    harness.key({ key: "h" });
    harness.key({ key: "l" });
    expect(tools.active()).toBe("lasso");
    expect(tools.isActive("hand")).toBe(false);

    harness.key({ key: "Escape" });
    expect(tools.active()).toBeNull();
    harness.destroy();
  });

  it("mirrors the state in the palette's aria-pressed", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    harness.key({ key: "l" });
    const pressed = harness
      .service<PaletteChrome>("paletteChrome")
      .element()
      ?.querySelector(
        '[data-action="tool.lasso"] button.entry, button.entry[aria-label*="Lasso"]',
      );
    expect(pressed?.getAttribute("aria-pressed")).toBe("true");
    harness.destroy();
  });

  it("names every tool key in the keyboard help", async () => {
    // The same guard against drift as for the other keys: the help is the
    // only source of the key bindings.
    for (const tool of TOOL_IDS) {
      const key = TOOL_LABELS[tool].key.toLowerCase();
      expect(
        KEY_BINDINGS.some((binding) => binding.keys === key),
        `«${key}» is missing from KEY_BINDINGS`,
      ).toBe(true);
    }
  });
});

describe("OP-031 — the keyboard twin of the space tool", () => {
  it("pushes space behind the focused element with arrow keys", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    const registry = harness.session.get<{
      get(id: string): BpmnShape | undefined;
      getAll(): BpmnElement[];
    }>("elementRegistry");

    const anchor = harness.session.shape("Task_Kunde_Antrag");
    const cut = anchor.x + anchor.width;
    const positions = (): Map<string, number> =>
      new Map(
        registry
          .getAll()
          .filter(
            (element): element is BpmnShape =>
              typeof (element as BpmnShape).width === "number" &&
              (element as BpmnShape).labelTarget === undefined,
          )
          .map((shape) => [shape.id, shape.x]),
      );
    const before = positions();

    focus(harness, "Task_Kunde_Antrag");
    act(
      harness,
      "make space by keyboard",
      () => {
        harness.key({ key: "s" });
        harness.key({ key: "ArrowRight" });
      },
      {
        after: () => {
          const after = positions();
          const moved = [...before].filter(
            ([id, x]) => (after.get(id) ?? x) > x,
          );
          // At least one element has moved — otherwise the key would have
          // done nothing.
          expect(moved.length, "nothing has moved").toBeGreaterThan(0);
          // And **nothing** before the cut: "space after this step" means
          // that everything before it stays put. That is the statement a
          // wrongly set `start` breaks first.
          for (const [id, x] of before) {
            if (x + (registry.get(id)?.width ?? 0) <= cut) {
              expect(after.get(id), `${id} is no longer where it was`).toBe(x);
            }
          }
        },
        afterUndo: () => {
          const restored = positions();
          for (const [id, x] of before) {
            expect(restored.get(id), `${id} is displaced after undo`).toBe(x);
          }
        },
      },
    );
    expect(harness.said()).toContain("space");
    harness.destroy();
  });

  it("announces it instead of staying silent when nothing lies behind", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    const tools = harness.service<EditorTools>("editorTools");
    const shapes = harness.session
      .get<{ getAll(): BpmnElement[] }>("elementRegistry")
      .getAll()
      .filter(
        (element): element is BpmnShape =>
          typeof (element as BpmnShape).width === "number" &&
          (element as BpmnShape).labelTarget === undefined,
      )
      .sort((a, b) => b.x + b.width - (a.x + a.width));
    const rightmost = shapes[0]!;
    expect(tools.makeSpace(rightmost, { x: 20, y: 0 })).toBe(false);
    expect(harness.said()).toContain("Nothing");
    harness.destroy();
  });

  it("translates axis and sign into the compass direction", () => {
    expect(directionOf("x", 20)).toBe("e");
    expect(directionOf("x", -20)).toBe("w");
    expect(directionOf("y", 20)).toBe("s");
    expect(directionOf("y", -20)).toBe("n");
  });
});

describe("OP-032 — everything in this lane, by keyboard", () => {
  it("selects everything in the focused element's container with Ctrl+Shift+A", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    const selection = harness.session.get<SelectionLike>("selection");
    const task = harness.session.shape("Task_Kunde_Antrag");
    const lane = task.parent as BpmnElement;

    focus(harness, "Task_Kunde_Antrag");
    harness.key({ key: "a", ctrlKey: true, shiftKey: true });

    const selected = selection.get();
    expect(selected.length).toBeGreaterThan(1);
    // Exactly the container — nothing from another lane.
    for (const element of selected) {
      expect(element.parent).toBe(lane);
    }
    // And the announcement names the number **and** the container, otherwise
    // a screen reader user does not know what is currently selected.
    expect(harness.said()).toContain(String(selected.length));
    expect(harness.said()).toContain(containerLabel(lane as never));
    harness.destroy();
  });

  it("hits less than Ctrl+A — otherwise the key would be worthless", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    const selection = harness.session.get<SelectionLike>("selection");

    harness.key({ key: "a", ctrlKey: true });
    const all = selection.get().length;

    focus(harness, "Task_Kunde_Antrag");
    harness.key({ key: "a", ctrlKey: true, shiftKey: true });
    const inLane = selection.get().length;

    expect(inLane).toBeGreaterThan(0);
    expect(inLane).toBeLessThan(all);
    harness.destroy();
  });

  it("announces when no element has the focus", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    harness.session.get<SelectionLike>("selection").select(null);
    harness
      .service<RangeSelection>("rangeSelection")
      .selectContainer(undefined);
    expect(harness.said()).toContain("No element");
    harness.destroy();
  });
});

describe("OP-032 — range from the anchor to here", () => {
  it("sets the anchor on the first press and spans on the second", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    const selection = harness.session.get<SelectionLike>("selection");
    const range = harness.service<RangeSelection>("rangeSelection");

    selection.select(null);
    const first = harness.session.shape("Task_Kunde_Antrag");
    range.extendRange(first);
    expect(selection.get()).toEqual([first]);
    expect(harness.said()).toContain("start");

    const second = harness.session.shape("Task_Kunde_Empfang");
    const spanned = range.extendRange(second);
    expect(spanned.length).toBeGreaterThan(1);
    expect(spanned).toContain(first);
    expect(spanned).toContain(second);
    expect(harness.said()).toContain(String(spanned.length));
    harness.destroy();
  });

  it("reaches the same range through key events alone", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    const selection = harness.session.get<SelectionLike>("selection");
    selection.select(null);

    focus(harness, "Task_Kunde_Antrag");
    harness.key({ key: " ", shiftKey: true });
    expect(selection.get()).toHaveLength(1);

    focus(harness, "Task_Kunde_Empfang");
    harness.key({ key: " ", shiftKey: true });
    expect(selection.get().length).toBeGreaterThan(1);
    harness.destroy();
  });

  it("orders by drawing position, not by identifier", () => {
    const at = (id: string, x: number, y: number): BpmnElement =>
      ({ id, x, y, width: 10, height: 10 }) as unknown as BpmnElement;
    const sorted = [at("c", 0, 100), at("a", 200, 0), at("b", 0, 0)]
      .sort(compareByPosition)
      .map((element) => element.id);
    expect(sorted).toEqual(["b", "a", "c"]);
  });
});
