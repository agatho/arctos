/// <reference lib="dom" />

/**
 * [ARCTOS-FULL-2026-08-31 · OP-033] An invisible element is not an operable
 * element.
 *
 * The finding and the decision are in the header of
 * `src/editor/visibility.ts`; both are checked here.
 *
 * Two parts, and the second is the more important one:
 *
 *   **Part A** measures the behaviour on the interaction paths OP-033 names —
 *   `Ctrl+A` and the announcement.
 *
 *   **Part B** closes the class via the SOURCE CODE. OP-033 was not a
 *   forgotten filter in one place but seven enumerations over the
 *   `elementRegistry`, each of which looked plausible on its own. A test
 *   that only checks `Ctrl+A` leaves the other six open, and the eighth call
 *   all the more. That is why part B checks that nobody in `src/editor/`
 *   calls `getAll()` at all any more except `visibility.ts` itself.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  ElementRegistryLike,
  SelectionLike,
} from "../../src/editor/types";
import { openEditor } from "./helpers/editor";
import { COLLABORATION } from "../modeling/helpers/fixtures";
import {
  isHiddenInDiagram,
  isVisibleInDiagram,
  visibleElements,
} from "../../src/editor/visibility";
import type { BpmnElement } from "../../src/modeling/types";

const EDITOR_SRC = join(__dirname, "../../src/editor");

interface ToggleCollapse {
  modeling: { toggleCollapse(shape: unknown): void };
}

describe("OP-033 · part A — collapsed sub-processes are not operable", () => {
  it("Ctrl+A skips the children and the announcement does not count them", async () => {
    const harness = await openEditor(COLLABORATION);
    const registry = harness.service<ElementRegistryLike>("elementRegistry");
    const selection = harness.service<SelectionLike>("selection");

    harness.key({ key: "a", ctrlKey: true });
    expect(harness.said()).toBe("15 elements selected.");

    (harness.session as unknown as ToggleCollapse).modeling.toggleCollapse(
      registry.get("Sub_A"),
    );

    // The starting finding, explicitly recorded: the registry does NOT
    // change. That is exactly the point the decision (B) hinges on — if this
    // were ever switched to (A), this test must break and the decision must
    // be justified anew.
    expect(registry.get("Sub_Start")).toBeDefined();
    expect(
      (registry.get("Sub_Start") as unknown as { hidden?: boolean }).hidden,
    ).toBe(true);

    harness.key({ key: "a", ctrlKey: true });
    const ids = selection.get().map((e) => e.id);
    expect(ids).not.toContain("Sub_Start");
    expect(ids).not.toContain("Sub_End");
    expect(ids).not.toContain("Sub_Flow");
    expect(ids).toContain("Sub_A");
    expect(harness.said()).toBe("12 elements selected.");

    harness.destroy();
  });

  it("after expanding they are back", async () => {
    // The opposite direction belongs to it too: a filter that removes too
    // much would be the same defect with the sign reversed.
    const harness = await openEditor(COLLABORATION);
    const registry = harness.service<ElementRegistryLike>("elementRegistry");
    const sub = registry.get("Sub_A");

    (harness.session as unknown as ToggleCollapse).modeling.toggleCollapse(sub);
    expect(visibleElements(registry)).toHaveLength(14);
    (harness.session as unknown as ToggleCollapse).modeling.toggleCollapse(sub);

    harness.key({ key: "a", ctrlKey: true });
    expect(harness.said()).toBe("15 elements selected.");
    harness.destroy();
  });

  it("the search finds nothing in a collapsed sub-process", async () => {
    const harness = await openEditor(COLLABORATION);
    const registry = harness.service<ElementRegistryLike>("elementRegistry");
    expect(visibleElements(registry).map((e) => e.id)).toContain("Sub_Start");
    (harness.session as unknown as ToggleCollapse).modeling.toggleCollapse(
      registry.get("Sub_A"),
    );
    expect(visibleElements(registry).map((e) => e.id)).not.toContain(
      "Sub_Start",
    );
    harness.destroy();
  });

  it("the marking is inherited along the parent chain", () => {
    // A grandchild does not carry `hidden` itself: `diagram-js` only sets it
    // on the direct children of the collapsed level. Without climbing up via
    // `parent` the second level would remain operable.
    const grandparent = { id: "Sub", hidden: true } as unknown as BpmnElement;
    const parent = { id: "Inner", parent: grandparent } as BpmnElement;
    const child = { id: "Task", parent } as BpmnElement;
    expect(isHiddenInDiagram(child)).toBe(true);
    expect(isVisibleInDiagram(child)).toBe(false);

    // And a label inherits from its target, even if it hangs somewhere else
    // in the tree.
    const label = {
      id: "Task_label",
      labelTarget: child,
    } as unknown as BpmnElement;
    expect(isHiddenInDiagram(label)).toBe(true);

    // A cycle in `parent` must not hang the guard.
    const a = { id: "A" } as BpmnElement;
    const b = { id: "B", parent: a } as BpmnElement;
    (a as { parent?: BpmnElement }).parent = b;
    expect(isHiddenInDiagram(a)).toBe(false);
  });
});

describe("OP-033 · part B — nobody in src/editor bypasses visibility", () => {
  /**
   * There is exactly one permitted exception, and it is the implementation
   * itself. Whoever needs a second one adds it here — and has to write down
   * why an invisible element should be operable in their case.
   */
  const ALLOWED = new Set(["visibility.ts"]);

  it("no `elementRegistry.getAll()` outside visibility.ts", () => {
    const hits: string[] = [];
    for (const name of readdirSync(EDITOR_SRC)) {
      if (!name.endsWith(".ts") || ALLOWED.has(name)) continue;
      const text = readFileSync(join(EDITOR_SRC, name), "utf8");
      text.split("\n").forEach((line, index) => {
        // Comments do not count — the call is mentioned by name in several
        // rationales.
        const code = line.replace(/\/\/.*$/, "").replace(/^\s*\*.*$/, "");
        // Only CALLS (`x.getAll()`), not the declaration of the interface in
        // `types.ts`.
        if (/\.\s*getAll\s*\(\s*\)/.test(code)) {
          hits.push(`${name}:${String(index + 1)}  ${line.trim()}`);
        }
      });
    }
    expect(
      hits,
      "Enumerations over the elementRegistry go through " +
        "`visibleElements(registry)` in this layer — otherwise the children of a " +
        "collapsed sub-process become operable again (OP-033).",
    ).toEqual([]);
  });

  it("`types.ts` still declares `getAll()` — the test checks calls, not signatures", () => {
    // Without this assertion the test above would also be green if the
    // interface were renamed and the search came up empty.
    const text = readFileSync(join(EDITOR_SRC, "types.ts"), "utf8");
    expect(text).toContain("getAll(): BpmnElement[];");
  });
});
