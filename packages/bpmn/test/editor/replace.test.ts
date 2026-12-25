/// <reference lib="dom" />

/**
 * Type change via the menu (brief item 2, "change type").
 *
 * This file checks the two points that matter individually:
 *
 * 1. **The identifier stays.** ARCTOS refers to BPMN elements from the
 *    database via their ID (risks, controls, comments, simulation data). A
 *    type change that assigns a new one is a silent loss of all links.
 *    `src/modeling` guarantees this; here we check that the interaction path
 *    does not bypass it after all.
 * 2. **`arctos:grcMetadata` moves along.** Same rationale, different data.
 *
 * Plus the menu properties: it offers only what the rules allow, it does not
 * offer the current state, and it returns the focus.
 */

import { beforeEach, describe, expect, it } from "vitest";

import { replaceOptionsFor } from "../../src/editor/catalog";
import type { ReplaceMenu } from "../../src/editor/ReplaceMenu";
import { snapshotOf } from "../../src/editor/copy/serialize";
import { COLLABORATION, SIMPLE_PROCESS } from "../modeling/helpers/fixtures";
import { act, openEditor, type EditorHarness } from "./helpers/editor";

let harness: EditorHarness;

beforeEach(() => {
  document.body.replaceChildren();
});

const GRC_TASK = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
                  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
                  xmlns:arctos="https://arctos.grc/schema/bpmn/1.0"
                  id="Definitions_R" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_R" isExecutable="false">
    <bpmn:task id="Task_R" name="Zahlung freigeben">
      <bpmn:extensionElements>
        <arctos:grcMetadata lineOfDefense="first">
          <arctos:riskRefs>
            <arctos:riskRef id="risk-4711" title="Zahlungsbetrug" />
          </arctos:riskRefs>
        </arctos:grcMetadata>
      </bpmn:extensionElements>
    </bpmn:task>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_R">
    <bpmndi:BPMNPlane id="Plane_R" bpmnElement="Process_R">
      <bpmndi:BPMNShape id="Task_R_di" bpmnElement="Task_R">
        <dc:Bounds x="160" y="80" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

describe("Offer", () => {
  it("offers task kinds for a task, but not the current one", () => {
    const options = replaceOptionsFor({
      id: "T",
      type: "bpmn:UserTask",
      businessObject: { $type: "bpmn:UserTask" },
    } as never);
    const types = options.map((option) => option.type);
    expect(types).toContain("bpmn:ServiceTask");
    expect(types).toContain("bpmn:SubProcess");
    expect(types).not.toContain("bpmn:UserTask");
  });

  it("offers the triggers on a start event", () => {
    const options = replaceOptionsFor({
      id: "S",
      type: "bpmn:StartEvent",
      businessObject: { $type: "bpmn:StartEvent" },
    } as never);
    expect(
      options.some(
        (option) => option.eventDefinitionType === "bpmn:TimerEventDefinition",
      ),
    ).toBe(true);
  });

  it("offers nothing for pool and lane: that would be a structural rebuild", async () => {
    harness = await openEditor(COLLABORATION);
    const menu = harness.service<ReplaceMenu>("replaceMenu");
    const pool = harness.session.elementRegistry
      .getAll()
      .find(
        (element) =>
          (element.businessObject as { $type?: string } | undefined)?.$type ===
          "bpmn:Participant",
      );
    expect(menu.optionsFor(pool as never)).toHaveLength(0);
    expect(menu.openFor(pool as never)).toBe(false);
    expect(harness.said()).toContain("no permitted type change");
    harness.destroy();
  });
});

describe("Performing the change", () => {
  it("keeps the identifier and the GRC details, also after undo", async () => {
    harness = await openEditor(GRC_TASK);
    const menu = harness.service<ReplaceMenu>("replaceMenu");
    const element = harness.session.shape("Task_R");
    const option = menu
      .optionsFor(element)
      .find((candidate) => candidate.type === "bpmn:UserTask");
    expect(option).toBeDefined();

    const result = act(
      harness,
      "type change to user task",
      () => menu.apply(element, option!),
      {
        undoSteps: 1,
        after: () => {
          const changed = harness.session.shape("Task_R");
          expect((changed.businessObject as { $type: string }).$type).toBe(
            "bpmn:UserTask",
          );
          // The identifier — the actual point.
          expect(changed.id).toBe("Task_R");
          const grc = JSON.stringify(snapshotOf(changed.businessObject));
          expect(grc).toContain("arctos:GrcMetadata");
          expect(grc).toContain("risk-4711");
          expect(grc).toContain("first");
          expect(harness.said()).toContain("identifier Task_R is kept");
        },
        afterUndo: () => {
          expect(
            (
              harness.session.shape("Task_R").businessObject as {
                $type: string;
              }
            ).$type,
          ).toBe("bpmn:Task");
        },
      },
    );
    expect(result.value).not.toBeNull();
    harness.destroy();
  });

  it("changes an event together with its trigger in one step", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const menu = harness.service<ReplaceMenu>("replaceMenu");
    const element = harness.session.shape("StartEvent_1");
    const option = menu
      .optionsFor(element)
      .find(
        (candidate) =>
          candidate.eventDefinitionType === "bpmn:TimerEventDefinition",
      );
    expect(option).toBeDefined();

    act(
      harness,
      "start event becomes timer event",
      () => menu.apply(element, option!),
      {
        // The point: **one** Ctrl-Z. Event and trigger are created together,
        // otherwise one user step would need two steps back.
        undoSteps: 1,
        after: () => {
          const changed = harness.session.shape("StartEvent_1");
          const definitions = (
            changed.businessObject as {
              eventDefinitions?: Array<{ $type: string }>;
            }
          ).eventDefinitions;
          expect(definitions?.[0]?.$type).toBe("bpmn:TimerEventDefinition");
        },
      },
    );
    harness.destroy();
  });
});

describe("The menu as a control", () => {
  it("is a named menu with menu items and a keyboard route", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const menu = harness.service<ReplaceMenu>("replaceMenu");
    expect(menu.openFor(harness.session.shape("Task_1"))).toBe(true);

    const node = menu.element() as HTMLElement;
    expect(node.getAttribute("role")).toBe("menu");
    expect(node.getAttribute("aria-label")).toContain("Change type");

    const items = Array.from(
      node.querySelectorAll<HTMLElement>("button[role='menuitem']"),
    );
    expect(items.length).toBeGreaterThan(3);
    expect(document.activeElement).toBe(items[0]);

    harness.key({ key: "ArrowDown" }, items[0]);
    expect(document.activeElement).toBe(items[1]);

    harness.key({ key: "Escape" }, document.activeElement ?? undefined);
    expect(menu.isOpen()).toBe(false);
    expect(harness.said()).toBe("Type change cancelled.");
    harness.destroy();
  });

  it("opens with the r key and changes with Enter", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const menu = harness.service<ReplaceMenu>("replaceMenu");
    harness.session
      .get<{ select(element: unknown): void }>("selection")
      .select(harness.session.shape("Task_1"));

    harness.key({ key: "r" });
    expect(menu.isOpen()).toBe(true);

    const first = menu
      .element()
      ?.querySelector<HTMLElement>("button[role='menuitem']");
    harness.key({ key: "Enter" }, first ?? undefined);
    expect(menu.isOpen()).toBe(false);
    expect(harness.said()).toContain("Type changed");
    harness.session.assertInvariants("after the type change by keyboard");
    expect(harness.session.has("Task_1")).toBe(true);
    harness.destroy();
  });
});
