/// <reference lib="dom" />

/**
 * The three interaction gaps that `STUFE2-D` closed — plus auto-resize.
 *
 * All four were listed as open items in `STUFE2-C-ABSCHLUSS.md` §5:
 *
 *   6. no auto-resize — an element at the edge does not enlarge the container;
 *   7. changing the container only with the mouse;
 *   8. no search, no keyboard help.
 *
 * Each is checked via **real keyboard events** and via the invariants after
 * the action and after the undo — the yardstick of this suite: one user
 * action, one Ctrl-Z, and afterwards a document that a foreign tool can still
 * read.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { ContainerMode } from "../../src/editor/ContainerMode";
import type { DiagramFind } from "../../src/editor/Find";
import type { KeyboardHelp } from "../../src/editor/KeyboardHelp";
import { placeInside } from "../../src/editor/ContainerMode";
import { matchesFor, searchKey } from "../../src/editor/Find";
import { KEY_BINDINGS, buildHelp } from "../../src/editor/KeyboardHelp";
import { canAutoResize } from "../../src/modeling/behaviors/AutoResizeBehavior";
import { openEditor, act, type EditorHarness } from "./helpers/editor";
import type { BpmnShape } from "../../src/modeling/types";

const CORPUS = join(import.meta.dirname, "..", "corpus");
const corpus = (name: string): string =>
  readFileSync(join(CORPUS, `${name}.bpmn`), "utf8");

let harness: EditorHarness;

beforeEach(() => {
  document.body.replaceChildren();
});

// ---------------------------------------------------------------------------
// Changing the container via the keyboard
// ---------------------------------------------------------------------------

describe("changing the container by keyboard (`m`)", () => {
  it("offers only containers the rules permit — and not the previous one", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    const task = harness.session.shape("Task_Kunde_Antrag");
    harness.session.get<{ select(e: unknown): void }>("selection").select(task);

    harness.key({ key: "m" });
    const mode = harness.service<ContainerMode>("containerMode");
    expect(mode.isActive()).toBe(true);

    const ids = mode.candidates().map((element) => element.id);
    // The previous container is not offered …
    expect(ids).not.toContain(task.parent?.id);
    // … the other lane and the other pool are.
    expect(ids).toContain("Lane_Sachbearbeitung");
    expect(ids).toContain("Participant_Bank");
    harness.destroy();
  });

  it("really puts the activity into the chosen lane — one Ctrl+Z reverts it", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    const task = harness.session.shape("Task_Kunde_Antrag");
    const before = task.parent?.id;
    harness.session.get<{ select(e: unknown): void }>("selection").select(task);
    const mode = harness.service<ContainerMode>("containerMode");

    act(
      harness,
      "container change",
      () => {
        harness.key({ key: "m" });
        // Page through to the lane we are looking for — exactly as a user does.
        let guard = 0;
        while (mode.current()?.id !== "Lane_Genehmigung" && guard < 50) {
          harness.key({ key: "ArrowRight" });
          guard += 1;
        }
        expect(mode.current()?.id).toBe("Lane_Genehmigung");
        harness.key({ key: "Enter" });
      },
      {
        after: () => {
          const moved = harness.session.shape("Task_Kunde_Antrag");
          expect(moved.parent?.id).toBe("Lane_Genehmigung");
          expect(harness.said()).toContain("is now in");
        },
        afterUndo: () => {
          expect(harness.session.shape("Task_Kunde_Antrag").parent?.id).toBe(
            before,
          );
        },
        undoSteps: 1,
      },
    );
    harness.destroy();
  });

  it("cancels with Escape without changing anything", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    const task = harness.session.shape("Task_Kunde_Antrag");
    const before = task.parent?.id;
    harness.session.get<{ select(e: unknown): void }>("selection").select(task);

    harness.key({ key: "m" });
    harness.key({ key: "ArrowRight" });
    harness.key({ key: "Escape" });

    expect(harness.service<ContainerMode>("containerMode").isActive()).toBe(
      false,
    );
    expect(harness.session.shape("Task_Kunde_Antrag").parent?.id).toBe(before);
    harness.destroy();
  });

  it("places the element inside the container, not on its edge", () => {
    const box = { x: 100, y: 100, width: 400, height: 200 } as BpmnShape;
    const shape = { x: 0, y: 0, width: 100, height: 80 } as BpmnShape;
    const at = placeInside(box, shape);
    expect(at.x).toBeGreaterThanOrEqual(box.x);
    expect(at.y).toBeGreaterThanOrEqual(box.y);
    expect(at.x + shape.width).toBeLessThanOrEqual(box.x + box.width);
    expect(at.y + shape.height).toBeLessThanOrEqual(box.y + box.height);
  });

  it("a target without geometry leaves the element where it is", () => {
    // The root has no bounds; it should not push the element to (NaN|NaN) but
    // leave it where it is.
    const root = { id: "Process_1" } as unknown as BpmnShape;
    const shape = { x: 42, y: 43, width: 100, height: 80 } as BpmnShape;
    expect(placeInside(root, shape)).toEqual({ x: 42, y: 43 });
  });
});

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

describe("search (`/`)", () => {
  it("normalises umlauts and upper/lower case", () => {
    expect(searchKey("Prüfung  DURCHFÜHREN")).toBe("prufung durchfuhren");
  });

  it("finds the step by its name, without the label elements", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    const all = harness.session.elementRegistry.getAll();
    const hits = matchesFor(all as never, "antrag");
    expect(hits.length).toBeGreaterThan(0);
    // No match is a label, none is the root.
    for (const hit of hits) {
      expect((hit as BpmnShape).labelTarget).toBeUndefined();
      expect(hit.parent).toBeDefined();
    }
    harness.destroy();
  });

  it("returns nothing for an empty query — not everything", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    const all = harness.session.elementRegistry.getAll();
    expect(matchesFor(all as never, "   ")).toEqual([]);
    harness.destroy();
  });

  it("opens with `/`, selects the match and closes with Escape", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    harness.key({ key: "/" });
    const find = harness.service<DiagramFind>("diagramFind");
    expect(find.isOpen()).toBe(true);

    const input = find.element()?.querySelector("input");
    expect(input).toBeTruthy();
    if (!(input instanceof HTMLInputElement)) throw new Error("no field");
    input.value = "Antrag";
    input.dispatchEvent(new Event("input", { bubbles: true }));

    expect(find.matches().length).toBeGreaterThan(0);
    expect(harness.said()).toContain("Match 1 of");

    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(find.isOpen()).toBe(false);
    harness.destroy();
  });

  it("swallows key presses in the input field — `Delete` deletes no element there", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    const task = harness.session.shape("Task_Kunde_Antrag");
    harness.session.get<{ select(e: unknown): void }>("selection").select(task);
    harness.key({ key: "/" });
    const find = harness.service<DiagramFind>("diagramFind");
    const input = find.element()?.querySelector("input");
    if (!(input instanceof HTMLInputElement)) throw new Error("no field");

    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Delete",
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(harness.session.has("Task_Kunde_Antrag")).toBe(true);
    harness.destroy();
  });
});

// ---------------------------------------------------------------------------
// Keyboard help
// ---------------------------------------------------------------------------

describe("keyboard help (`?`)", () => {
  it("opens and closes with the same key", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    const help = harness.service<KeyboardHelp>("keyboardHelp");
    harness.key({ key: "?", shiftKey: true });
    expect(help.isOpen()).toBe(true);
    expect(help.element()?.getAttribute("role")).toBe("dialog");
    harness.key({ key: "?", shiftKey: true }, help.element() ?? undefined);
    expect(help.isOpen()).toBe(false);
    harness.destroy();
  });

  it("names every key the key handling really knows", async () => {
    // The guard against drift: the help is the only source of the key
    // bindings, so every key it names must also be handled. Checked are the
    // single keys — the modifier shortcuts depend on browser conventions and
    // live in keyboard.test.ts.
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    const keyboard = harness.service<{ handle(e: KeyboardEvent): boolean }>(
      "editorKeyboard",
    );
    const task = harness.session.shape("Task_Kunde_Antrag");
    harness.session.get<{ select(e: unknown): void }>("selection").select(task);

    for (const key of ["c", "m", "r", "b", "g", "/", "?"]) {
      expect(
        KEY_BINDINGS.some((binding) => binding.keys.split(" ")[0] === key),
        `«${key}» is missing from KEY_BINDINGS`,
      ).toBe(true);
      const handled = keyboard.handle(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
      expect(handled, `«${key}» is not handled`).toBe(true);
      // Leave the mode again, so that the next key is free.
      keyboard.handle(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      harness.service<DiagramFind>("diagramFind").close(false);
      harness.service<KeyboardHelp>("keyboardHelp").close(false);
      harness.session
        .get<{ select(e: unknown): void }>("selection")
        .select(task);
    }
    harness.destroy();
  });

  it("builds nodes instead of markup — text stays text", () => {
    // The guard for requirement S12-15 ("no HTML injection point in the
    // tree"): the content ends up as `textContent`, so it can never be
    // evaluated as markup. A test against escaped markup would only check that
    // the escape function works; this one checks that there is none.
    const nodes = buildHelp(document, [
      { group: "<b>G</b>", keys: "a & b", what: "x < y" },
    ]);
    const host = document.createElement("div");
    for (const node of nodes) host.appendChild(node);
    expect(host.querySelector("b")).toBeNull();
    expect(host.querySelector("h3")?.textContent).toBe("<b>G</b>");
    expect(host.querySelector("kbd")?.textContent).toBe("a & b");
    expect(host.querySelector("dd")?.textContent).toBe("x < y");
  });
});

// ---------------------------------------------------------------------------
// Auto-resize
// ---------------------------------------------------------------------------

describe("auto-resize of containers", () => {
  it("enlarges an expanded sub-process when an element reaches its edge", async () => {
    harness = await openEditor(corpus("synth-all-event-types"));
    const sub = harness.session.shape("E_EventSub");
    const before = { width: sub.width, height: sub.height };
    const factory = harness.service<{
      createShape(attrs: Record<string, unknown>): never;
    }>("elementFactory");

    act(
      harness,
      "place element at the edge",
      () =>
        harness.session.modeling.createShape(
          factory.createShape({ type: "bpmn:Task" }),
          { x: sub.x + sub.width - 5, y: sub.y + sub.height / 2 },
          sub as never,
        ),
      {
        after: () => {
          expect(harness.session.shape("E_EventSub").width).toBeGreaterThan(
            before.width,
          );
        },
        afterUndo: () => {
          const after = harness.session.shape("E_EventSub");
          expect(after.width).toBe(before.width);
          expect(after.height).toBe(before.height);
        },
      },
    );
    harness.destroy();
  });

  it("pulls the lanes along when the pool grows — without gaps", async () => {
    harness = await openEditor(corpus("synth-collaboration-pools-lanes"));
    const pool = harness.session.shape("Participant_Bank");
    const node = harness.session.shape("Task_Bank_Pruefen");
    // The shape is a *live* object: after the action it already carries the
    // new height. The comparison value therefore has to be copied beforehand.
    const poolBefore = { y: pool.y, height: pool.height };

    act(
      harness,
      "node to the bottom pool edge",
      () =>
        harness.session.modeling.moveElements([node] as never, {
          x: 0,
          y: pool.y + pool.height - node.y - 10,
        }),
      {
        after: () => {
          const grown = harness.session.shape("Participant_Bank");
          expect(grown.height).toBeGreaterThan(poolBefore.height);
          // The lanes divide up the new area completely. If a strip were left
          // over, a node there would lose its `flowNodeRef` — and the
          // invariant LANE_REF_* would only find it on the next save.
          const lanes = ["Lane_Sachbearbeitung", "Lane_Genehmigung"]
            .map((id) => harness.session.shape(id))
            .sort((a, b) => a.y - b.y);
          expect(lanes[0]?.y).toBe(grown.y);
          expect((lanes[0]?.y ?? 0) + (lanes[0]?.height ?? 0)).toBe(
            lanes[1]?.y,
          );
          expect((lanes[1]?.y ?? 0) + (lanes[1]?.height ?? 0)).toBe(
            grown.y + grown.height,
          );
        },
      },
    );
    harness.destroy();
  });

  it("leaves a collapsed sub-process and a lane alone", () => {
    const collapsed = {
      id: "Sub_1",
      businessObject: { $type: "bpmn:SubProcess" },
      collapsed: true,
    } as unknown as BpmnShape;
    const lane = {
      id: "Lane_1",
      businessObject: { $type: "bpmn:Lane" },
    } as unknown as BpmnShape;
    const task = {
      id: "Task_1",
      businessObject: { $type: "bpmn:Task" },
    } as unknown as BpmnShape;
    expect(canAutoResize([task], collapsed)).toBe(false);
    expect(canAutoResize([task], lane)).toBe(false);
    // A moved lane triggers growth nowhere.
    const pool = {
      id: "Pool_1",
      businessObject: { $type: "bpmn:Participant" },
    } as unknown as BpmnShape;
    expect(canAutoResize([lane], pool)).toBe(false);
    expect(canAutoResize([task], pool)).toBe(true);
  });
});
