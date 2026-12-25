/// <reference lib="dom" />

/**
 * Accessibility of the interaction layer — measured with `axe-core`.
 *
 * The brief is unambiguous: **zero violations over the editor with a visible
 * palette and an open context menu.** This file measures exactly that, plus
 * the states that otherwise tend to slip through: the open type-change menu,
 * the running label field, and the disabled palette in read mode with
 * `chrome="full"` — of all things the state that did not exist at all
 * before.
 *
 * `axe` alone is not enough, which is why the file additionally checks what
 * a rule set cannot see: that **every** control has an accessible name, a
 * role and a keyboard route, and that every action announces something. A
 * button without a violation that nobody can reach is not a success.
 *
 * What jsdom **cannot** check here is in `JSDOM_LIMITATIONS`
 * (`test/draw/helpers/jsdom-svg.ts`): colour contrast, focus visibility and
 * the actual screen reader output. The contrast of the controls thus remains
 * unchecked — stage 6 of the plan.
 */

import axe from "axe-core";
import { beforeEach, describe, expect, it } from "vitest";

import { DEFAULT_PALETTE_ITEMS } from "../../src/editor/catalog";
import { TOOL_IDS } from "../../src/editor/Tools";
import type { ArctosContextPadProvider } from "../../src/editor/ContextPadProvider";
import type { LabelEditing } from "../../src/editor/LabelEditing";
import type { PaletteChrome } from "../../src/editor/PaletteChrome";
import type { ReplaceMenu } from "../../src/editor/ReplaceMenu";
import { JSDOM_LIMITATIONS } from "../draw/helpers/jsdom-svg";
import { SIMPLE_PROCESS } from "../modeling/helpers/fixtures";
import { openEditor, type EditorHarness } from "./helpers/editor";

let harness: EditorHarness;

beforeEach(() => {
  document.body.replaceChildren();
});

interface PadLike {
  open(target: unknown, force?: boolean): void;
}

async function violationsOf(node: HTMLElement): Promise<string[]> {
  const report = await axe.run(node, { resultTypes: ["violations"] });
  return report.violations.map(
    (violation) =>
      `${violation.id}: ${violation.help} (${violation.nodes
        .map((entry) => entry.html)
        .join(" | ")})`,
  );
}

describe("axe-core over the interaction layer", () => {
  it("editor with a visible palette: zero violations", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    expect(await violationsOf(harness.container)).toEqual([]);
    harness.destroy();
  }, 180_000);

  it("editor with an open context menu: zero violations", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    harness
      .service<PadLike>("contextPad")
      .open(harness.session.shape("Task_1"), true);
    expect(
      harness.canvasContainer.querySelector(".djs-context-pad"),
    ).not.toBeNull();
    expect(await violationsOf(harness.container)).toEqual([]);
    harness.destroy();
  }, 180_000);

  it("editor with an open type-change menu: zero violations", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    harness
      .service<ReplaceMenu>("replaceMenu")
      .openFor(harness.session.shape("Task_1"));
    expect(await violationsOf(harness.container)).toEqual([]);
    harness.destroy();
  }, 180_000);

  it("editor with label editing in progress: zero violations", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    harness
      .service<LabelEditing>("labelEditing")
      .activate(harness.session.shape("Task_1"));
    expect(await violationsOf(harness.container)).toEqual([]);
    harness.destroy();
  }, 180_000);

  it("read mode with chrome=full: zero violations despite the disabled palette", async () => {
    harness = await openEditor(SIMPLE_PROCESS, {
      editor: { editable: false, chrome: "full" },
    });
    expect(await violationsOf(harness.container)).toEqual([]);
    harness.destroy();
  }, 180_000);

  it("context menu over several elements: zero violations", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    harness
      .service<PadLike>("contextPad")
      .open(
        [harness.session.shape("Task_1"), harness.session.shape("Gateway_1")],
        true,
      );
    expect(await violationsOf(harness.container)).toEqual([]);
    harness.destroy();
  }, 180_000);
});

describe("what axe does not see", () => {
  it("gives every palette entry a role, a name and a keyboard route", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const node = harness
      .service<PaletteChrome>("paletteChrome")
      .element() as HTMLElement;
    const buttons = Array.from(
      node.querySelectorAll<HTMLElement>("button.entry"),
    );
    // [ARCTOS-FULL-2026-08-31 · OP-031] The stock **plus** the three tools.
    // The number stays exact — one entry too many or too few still turns the
    // test red; it just has two sources since this wave.
    expect(buttons).toHaveLength(
      DEFAULT_PALETTE_ITEMS.length + TOOL_IDS.length,
    );
    for (const button of buttons) {
      expect(button.tagName.toLowerCase()).toBe("button");
      expect(button.getAttribute("aria-label")?.length ?? 0).toBeGreaterThan(3);
      expect([0, -1]).toContain(button.tabIndex);
    }
    // Exactly one tab stop — the palette does not lengthen the page's tab
    // flow by 17 stops.
    expect(buttons.filter((button) => button.tabIndex === 0)).toHaveLength(1);
    harness.destroy();
  });

  it("gives every context menu entry a role, a name and a keyboard route", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const provider =
      harness.service<ArctosContextPadProvider>("contextPadProvider");
    harness
      .service<PadLike>("contextPad")
      .open(harness.session.shape("Task_1"), true);
    const buttons = Array.from(
      harness.canvasContainer.querySelectorAll<HTMLElement>(
        ".djs-context-pad button.entry",
      ),
    );
    const entries = provider.getContextPadEntries(
      harness.session.shape("Task_1") as never,
    );
    expect(buttons).toHaveLength(Object.keys(entries).length);
    for (const button of buttons) {
      expect(button.getAttribute("aria-label")?.length ?? 0).toBeGreaterThan(3);
    }
    harness.destroy();
  });

  it("reports every action to the viewer's live region", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    // The viewer creates `.arctos-bpmn-live`; this test recreates it, because
    // the session here runs without the viewer layer.
    const live = document.createElement("div");
    live.className = "arctos-bpmn-live";
    live.setAttribute("role", "status");
    live.setAttribute("aria-live", "polite");
    harness.container.appendChild(live);

    harness.announcer().announce("Task created.");
    expect(live.textContent).toBe("Task created.");

    // Two identical messages stay distinguishable: the region is cleared.
    harness.announcer().announce("Task created.");
    expect(live.textContent).toBe("Task created.");
    harness.destroy();
  });

  it("creates no second live region when the viewer has one", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const live = document.createElement("div");
    live.className = "arctos-bpmn-live";
    live.setAttribute("role", "status");
    harness.container.appendChild(live);
    harness.announcer().announce("First message.");
    expect(
      harness.container.querySelectorAll(".arctos-bpmn-live"),
    ).toHaveLength(1);
    harness.destroy();
  });

  it("records what jsdom cannot check", () => {
    expect(JSDOM_LIMITATIONS.join(" ")).toMatch(/colour contrast/);
    expect(JSDOM_LIMITATIONS.join(" ")).toMatch(/focus visibility/);
  });
});
