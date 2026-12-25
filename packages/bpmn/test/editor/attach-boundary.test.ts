/// <reference lib="dom" />

/**
 * [ARCTOS-FULL-2026-08-31 · OP-019] Automatic type change on attaching.
 *
 * **Reproduction.** Before this wave `ElementCreation.attachBoundary`
 * rejected every type that was not already `bpmn:BoundaryEvent`:
 *
 * ```
 * creation.attachBoundary(task, { type: "bpmn:IntermediateCatchEvent", … })
 * → { shape: null, rejected: "Only a boundary event can be attached to an
 *      activity." }
 * ```
 *
 * **The rationale in the code was outdated.** `BpmnRules.canAttach`
 * explicitly allows `bpmn:IntermediateCatchEvent` and
 * `bpmn:IntermediateThrowEvent` since stage A1 — the comment there says
 * "(and intermediate events that become such in the process)". So the rule
 * allowed it, the operation (`modeling.replaceShape`) could do it, and only
 * the interaction layer said no. The registry entry ("behaviour missing in
 * the modelling layer") therefore no longer applies; the deviation is
 * recorded in the protocol.
 *
 * **Both** directions are checked: create anew and attach, and hang an
 * existing event on an activity — the second exclusively via key events.
 */

import { beforeEach, describe, expect, it } from "vitest";

import {
  asBoundaryItem,
  eventDefinitionOf,
  type ElementCreation,
} from "../../src/editor/ElementCreation";
import type { ContainerMode } from "../../src/editor/ContainerMode";
import type { PaletteItem } from "../../src/editor/types";
import { canAttach } from "../../src/modeling/BpmnRules";
import type { BpmnShape } from "../../src/modeling/types";
import { BOUNDARY_PROCESS } from "../modeling/helpers/fixtures";
import { openEditor, act, type EditorHarness } from "./helpers/editor";

let harness: EditorHarness;

beforeEach(() => {
  document.body.replaceChildren();
});

const TIMER_INTERMEDIATE: PaletteItem = {
  id: "create.timer-event",
  type: "bpmn:IntermediateCatchEvent",
  title: "Zeitereignis",
  group: "events",
  eventDefinitionType: "bpmn:TimerEventDefinition",
};

function focus(h: EditorHarness, id: string): void {
  const node = h.session
    .get<{ getGraphics(id: string): SVGElement | undefined }>("elementRegistry")
    .getGraphics(id) as unknown as HTMLElement | undefined;
  node?.setAttribute("data-element-id", id);
  node?.setAttribute("tabindex", "-1");
  node?.focus();
}

describe("asBoundaryItem: what is meant on the boundary of an activity", () => {
  it("turns an intermediate event into a boundary event with the same definition", () => {
    const converted = asBoundaryItem(TIMER_INTERMEDIATE);
    expect(converted?.type).toBe("bpmn:BoundaryEvent");
    expect(converted?.eventDefinitionType).toBe("bpmn:TimerEventDefinition");
  });

  it("leaves a boundary event unchanged", () => {
    const item: PaletteItem = {
      id: "x",
      type: "bpmn:BoundaryEvent",
      title: "Randereignis",
      group: "events",
    };
    expect(asBoundaryItem(item)).toBe(item);
  });

  it("rejects what has no meaning on the boundary", () => {
    for (const type of [
      "bpmn:Task",
      "bpmn:ExclusiveGateway",
      "bpmn:StartEvent",
      "bpmn:EndEvent",
      "bpmn:Participant",
    ]) {
      expect(
        asBoundaryItem({ id: "x", type, title: type, group: "tasks" }),
        `${type} must not become a boundary event`,
      ).toBeUndefined();
    }
  });
});

describe("The rule allowed it all along", () => {
  it("canAttach allows intermediate events on activities", async () => {
    // The evidence for the deviation from the registry entry: it was not the
    // modelling layer that was missing, the interaction refused.
    harness = await openEditor(BOUNDARY_PROCESS);
    const task = harness.session.shape("Task_A");
    const event = harness.session
      .get<{ createShape(attrs: Record<string, unknown>): BpmnShape }>(
        "elementFactory",
      )
      .createShape({
        type: "bpmn:IntermediateCatchEvent",
        eventDefinitionType: "bpmn:TimerEventDefinition",
      });
    expect(canAttach([event], task)).toBe("attach");
    harness.destroy();
  });
});

describe("OP-019: create and attach in one step", () => {
  it("attaches an intermediate event and turns it into a boundary event", async () => {
    harness = await openEditor(BOUNDARY_PROCESS);
    const creation = harness.service<ElementCreation>("elementCreation");
    const task = harness.session.shape("Task_A");

    const result = act(
      harness,
      "attach timer event",
      () => creation.attachBoundary(task, TIMER_INTERMEDIATE),
      {
        after: () => {
          /* `act` checks the invariants itself — which is exactly the point
             here: the result has to be a valid model, not just a shape. */
        },
      },
    ).value;

    expect(result.rejected).toBeUndefined();
    const created = result.shape;
    expect(created).not.toBeNull();
    expect(created?.type).toBe("bpmn:BoundaryEvent");
    expect(created?.host).toBe(task);
    // The definition came along — without it this would be a different
    // element under the same name.
    expect(eventDefinitionOf(created as BpmnShape)).toBe(
      "bpmn:TimerEventDefinition",
    );
    // And the change is announced instead of happening silently.
    expect(harness.said()).toContain("converted into a boundary event");
    harness.destroy();
  });

  it("writes the boundary event with attachedToRef to the file", async () => {
    harness = await openEditor(BOUNDARY_PROCESS);
    const creation = harness.service<ElementCreation>("elementCreation");
    const task = harness.session.shape("Task_A");
    const created = creation.attachBoundary(task, TIMER_INTERMEDIATE).shape;

    const xml = await harness.session.exportXml();
    expect(xml).toContain("bpmn:boundaryEvent");
    expect(xml).toContain(`attachedToRef="Task_A"`);
    expect(xml).toContain(created?.id ?? "###");
    // No intermediate event left over from the change: the file must not
    // contain both.
    expect(xml).not.toContain("intermediateCatchEvent");
    harness.destroy();
  });

  it("still rejects what does not belong on the boundary", async () => {
    harness = await openEditor(BOUNDARY_PROCESS);
    const creation = harness.service<ElementCreation>("elementCreation");
    const task = harness.session.shape("Task_A");
    const result = creation.attachBoundary(task, {
      id: "create.task",
      type: "bpmn:Task",
      title: "Aufgabe",
      group: "tasks",
    });
    expect(result.shape).toBeNull();
    expect(result.rejected).toContain("cannot be attached");
    harness.destroy();
  });
});

describe("OP-019: attach an existing event, without a mouse", () => {
  it("offers the activity in the container change and converts on confirm", async () => {
    harness = await openEditor(BOUNDARY_PROCESS);
    const creation = harness.service<ElementCreation>("elementCreation");
    const task = harness.session.shape("Task_A");

    // Create a free-standing intermediate event …
    const free = creation.createAt(TIMER_INTERMEDIATE).shape as BpmnShape;
    expect(free.type).toBe("bpmn:IntermediateCatchEvent");
    const id = free.id;

    // … and attach it to the task using the keyboard alone.
    harness.session.get<{ select(e: unknown): void }>("selection").select(free);
    focus(harness, id);
    harness.key({ key: "m" });

    const mode = harness.service<ContainerMode>("containerMode");
    expect(mode.isActive()).toBe(true);
    // The task is in the list as a target — before this wave it was not,
    // because a task is not a container.
    const index = mode.candidates().findIndex((c) => c.id === "Task_A");
    expect(index, "Task_A is not offered as an attach target").toBeGreaterThan(
      -1,
    );
    for (let i = 0; i < index; i += 1) harness.key({ key: "ArrowRight" });
    expect(mode.current()?.id).toBe("Task_A");
    expect(harness.said()).toContain("Attach to");

    harness.key({ key: "Enter" });

    const registry = harness.session.get<{
      get(id: string): BpmnShape | undefined;
    }>("elementRegistry");
    const now = registry.get(id);
    // The identifier stays — risks, controls and comments hang on it.
    expect(now).toBeDefined();
    expect(now?.type).toBe("bpmn:BoundaryEvent");
    expect(now?.host).toBe(task);
    expect(harness.said()).toContain("converted into a boundary event");
    harness.session.assertInvariants("after attaching by keyboard");
    harness.destroy();
  });

  it("offers attaching in the context menu: the mouse route to the same action", async () => {
    harness = await openEditor(BOUNDARY_PROCESS);
    const creation = harness.service<ElementCreation>("elementCreation");
    const free = creation.createAt(TIMER_INTERMEDIATE).shape as BpmnShape;

    const provider = harness.service<{
      getContextPadEntries(element: unknown): Record<string, unknown>;
    }>("contextPadProvider");
    expect(Object.keys(provider.getContextPadEntries(free))).toContain(
      "attach.to-activity",
    );
    harness.destroy();
  });
});
