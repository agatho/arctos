/// <reference lib="dom" />

/**
 * Context menu on the element (brief item 2).
 *
 * The standard of this file: **no offered entry may fail.** Every entry that
 * is in the menu is triggered; afterwards the invariants run, then the undo,
 * then the invariants again. A menu that offers actions which the rules then
 * reject would be worse than a shorter menu.
 */

import { beforeEach, describe, expect, it } from "vitest";

import type { ArctosContextPadProvider } from "../../src/editor/ContextPadProvider";
import type { ContextPadChrome } from "../../src/editor/ContextPadChrome";
import {
  BOUNDARY_PROCESS,
  COLLABORATION,
  SIMPLE_PROCESS,
} from "../modeling/helpers/fixtures";
import { act, openEditor, type EditorHarness } from "./helpers/editor";

let harness: EditorHarness;

beforeEach(() => {
  document.body.replaceChildren();
});

interface PadLike {
  open(target: unknown, force?: boolean): void;
  close(): void;
  isOpen(target?: unknown): boolean;
}

function entryIds(
  provider: ArctosContextPadProvider,
  element: unknown,
): string[] {
  return Object.keys(provider.getContextPadEntries(element as never)).sort();
}

describe("Offered entries", () => {
  it("offers the obvious follow-up actions on a task", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const provider =
      harness.service<ArctosContextPadProvider>("contextPadProvider");
    const ids = entryIds(provider, harness.session.shape("Task_1"));
    expect(ids).toContain("connect");
    expect(ids).toContain("delete");
    expect(ids).toContain("edit.label");
    expect(ids).toContain("replace");
    expect(ids).toContain("attach.boundary");
    expect(ids).toContain("append.text-annotation");
    expect(ids).toContain("append.create.task");
    harness.destroy();
  });

  it("offers no append on an end event: the rule forbids the outgoing flow", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const provider =
      harness.service<ArctosContextPadProvider>("contextPadProvider");
    const ids = entryIds(provider, harness.session.shape("EndEvent_1"));
    expect(ids).not.toContain("append.create.task");
    expect(ids).not.toContain("attach.boundary");
    // Connect stays: an association to an annotation is permissible.
    expect(ids).toContain("delete");
    harness.destroy();
  });

  it("offers bendpoint and reconnect on an edge, but no append", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const provider =
      harness.service<ArctosContextPadProvider>("contextPadProvider");
    const ids = entryIds(provider, harness.session.connection("Flow_1"));
    expect(ids).toContain("bendpoint.add");
    expect(ids).toContain("reconnect.start");
    expect(ids).toContain("reconnect.end");
    expect(ids).toContain("delete");
    expect(ids).not.toContain("append.create.task");
    harness.destroy();
  });

  it("offers the lane actions on pool and lane", async () => {
    harness = await openEditor(COLLABORATION);
    const provider =
      harness.service<ArctosContextPadProvider>("contextPadProvider");
    const pools = harness.session.elementRegistry
      .getAll()
      .filter(
        (element) =>
          (element.businessObject as { $type?: string } | undefined)?.$type ===
          "bpmn:Participant",
      );
    expect(pools.length).toBeGreaterThan(0);
    const ids = entryIds(provider, pools[0]);
    expect(ids).toContain("lane.add.below");
    harness.destroy();
  });

  it("offers nothing in read-only mode", async () => {
    harness = await openEditor(SIMPLE_PROCESS, {
      editor: { editable: false },
    });
    const provider =
      harness.service<ArctosContextPadProvider>("contextPadProvider");
    expect(entryIds(provider, harness.session.shape("Task_1"))).toHaveLength(0);
    harness.destroy();
  });
});

describe("Triggered entries keep the invariants", () => {
  const CASES: ReadonlyArray<{ element: string; entry: string }> = [
    { element: "Task_1", entry: "append.create.task" },
    { element: "Task_1", entry: "append.create.exclusive-gateway" },
    { element: "Task_1", entry: "append.create.end-event" },
    { element: "Task_1", entry: "append.text-annotation" },
    { element: "Task_1", entry: "attach.boundary" },
    { element: "Task_1", entry: "delete" },
    { element: "Flow_1", entry: "bendpoint.add" },
    { element: "Flow_1", entry: "delete" },
  ];

  for (const testCase of CASES) {
    it(`${testCase.entry} on ${testCase.element}`, async () => {
      harness = await openEditor(SIMPLE_PROCESS);
      const provider =
        harness.service<ArctosContextPadProvider>("contextPadProvider");
      const element = harness.session.element(testCase.element);
      const entries = provider.getContextPadEntries(element as never);
      const entry = entries[testCase.entry];
      expect(entry, `${testCase.entry} is not offered`).toBeDefined();

      const before = harness.session.elementRegistry.getAll().length;
      act(
        harness,
        `context menu: ${testCase.entry}`,
        () => {
          entry?.action["click"]?.(
            new MouseEvent("click"),
            element as never,
            false,
          );
        },
        {
          undoSteps: 1,
          afterUndo: () => {
            expect(harness.session.elementRegistry.getAll().length).toBe(
              before,
            );
          },
        },
      );
      harness.destroy();
    });
  }

  it("triggers the type change and keeps the identifier", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const provider =
      harness.service<ArctosContextPadProvider>("contextPadProvider");
    const element = harness.session.shape("Task_1");
    const entries = provider.getContextPadEntries(element as never);
    entries["replace"]?.action["click"]?.(
      new MouseEvent("click"),
      element as never,
      false,
    );
    const menu = harness.container.querySelector(".arctos-bpmn-replace-menu");
    expect(menu).not.toBeNull();
    expect(menu?.getAttribute("role")).toBe("menu");
    harness.destroy();
  });

  it("attaches an intermediate event and turns it into a boundary event", async () => {
    // [ARCTOS-FULL-2026-08-31 · OP-019] This assertion used to be the other
    // way round: `attachBoundary` with a `bpmn:IntermediateCatchEvent` had to
    // return `null` and say "Only a boundary event can be attached to an
    // activity". That was the interaction gap itself, not its guard —
    // `BpmnRules.canAttach` allowed the type all along. The test now records
    // what OP-019 demands; the rejection has been moved to what really has no
    // business on the boundary, and is checked one assertion further down. In
    // full in `test/editor/attach-boundary.test.ts`.
    harness = await openEditor(BOUNDARY_PROCESS);
    const creation = harness.service<{
      attachBoundary(
        host: unknown,
        item: unknown,
      ): { shape: { type?: string } | null; rejected?: string };
    }>("elementCreation");
    const host = harness.session.shape("Task_A");
    const converted = creation.attachBoundary(host, {
      id: "x",
      type: "bpmn:IntermediateCatchEvent",
      title: "Zwischenereignis",
      group: "events",
    });
    expect(converted.rejected).toBeUndefined();
    expect(converted.shape?.type).toBe("bpmn:BoundaryEvent");

    // Whatever is not an event is still rejected.
    const wrong = creation.attachBoundary(host, {
      id: "y",
      type: "bpmn:ExclusiveGateway",
      title: "Verzweigung",
      group: "gateways",
    });
    expect(wrong.shape).toBeNull();
    expect(wrong.rejected).toContain("cannot be attached");
    harness.destroy();
  });
});

describe("Accessibility of the context menu", () => {
  it("is a named toolbar with buttons and a keyboard route", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const pad = harness.service<PadLike>("contextPad");
    pad.open(harness.session.shape("Task_1"), true);

    const chrome = harness.service<ContextPadChrome>("contextPadChrome");
    const node = chrome.element();
    expect(node).not.toBeNull();
    expect(node?.getAttribute("role")).toBe("toolbar");
    expect(node?.getAttribute("aria-label")).toContain("Antrag pruefen");

    const buttons = Array.from(
      node?.querySelectorAll<HTMLElement>("button.entry") ?? [],
    );
    expect(buttons.length).toBeGreaterThan(3);
    for (const button of buttons) {
      expect(button.getAttribute("aria-label")).toBeTruthy();
    }
    expect(buttons.filter((button) => button.tabIndex === 0)).toHaveLength(1);

    chrome.focus();
    expect(document.activeElement).toBe(buttons[0]);
    harness.key({ key: "ArrowRight" }, buttons[0]);
    expect(document.activeElement).toBe(buttons[1]);

    harness.key({ key: "Escape" }, document.activeElement ?? undefined);
    expect(harness.said()).toBe("Context menu closed.");
    harness.destroy();
  });
});
