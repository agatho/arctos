import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openSession, operate } from "./helpers/harness";
import {
  BOUNDARY_PROCESS,
  COLLABORATION,
  SIMPLE_PROCESS,
} from "./helpers/fixtures";
import { boundsOf } from "../../src/modeling/di";
import { snapToHostBorder } from "../../src/modeling/behaviors/BoundaryEventBehavior";
import {
  attachOrientation,
  preferredLayouts,
} from "../../src/modeling/BpmnLayouter";
import {
  externalLabelBounds,
  hasExternalLabel,
  labelText,
} from "../../src/modeling/labels";
import { boOf } from "../../src/modeling/util";
import type { BpmnShape } from "../../src/modeling/types";

describe("labels move with their element", () => {
  it("moves the label with the event", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const start = session.shape("StartEvent_1");
    const label = start.labels[0]!;
    const labelYBefore = label.y;

    // `moveElements`, not `moveShape`: `label-support` from `diagram-js`
    // hooks into the composite command. Whoever calls `moveShape` on its own
    // moves the shape without its label — `bpmn-js` has the same property,
    // and the editor path has to know about it.
    operate(session, "elements.move with label", () => {
      session.modeling.moveElements(
        [start] as never,
        { x: 0, y: 60 },
        start.parent as never,
      );
    });

    expect(label.y).toBe(labelYBefore + 60);
    session.destroy();
  });

  it("deletes the label with the element", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const labelId = session.shape("StartEvent_1").labels[0]!.id;

    operate(
      session,
      "shape.delete with label",
      () => {
        session.modeling.removeShape(session.shape("StartEvent_1") as never);
      },
      {
        after: () => {
          expect(session.has(labelId)).toBe(false);
        },
        afterUndo: () => {
          expect(session.has(labelId)).toBe(true);
        },
      },
    );
    session.destroy();
  });

  it("creates a label for a named edge", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const flow = session.connection("Flow_1");
    expect(flow.labels).toHaveLength(0);

    operate(session, "label edge", () => {
      session.modeling.updateLabel(flow, "genehmigt");
    });

    expect(flow.labels).toHaveLength(1);
    const di = flow.di!;
    expect(boundsOf(di["label"] as never)).toBeDefined();
    session.destroy();
  });
});

describe("label geometry", () => {
  it("respects an existing BPMNLabel box from the file", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    // StartEvent_1 comes with a box: x=140 y=223 w=80 h=14.
    const label = session.shape("StartEvent_1").labels[0]!;
    expect({ x: label.x, y: label.y }).toEqual({ x: 140, y: 223 });
    session.destroy();
  });

  it("computes a box when the file brings none", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const gateway = session.shape("Gateway_1");
    const label = gateway.labels[0]!;
    // Below the shape, centred.
    expect(label.y).toBeGreaterThan(gateway.y + gateway.height);
    expect(
      Math.abs(label.x + label.width / 2 - (gateway.x + gateway.width / 2)),
    ).toBeLessThan(1);
    session.destroy();
  });

  it("knows which types are labelled outside", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    expect(hasExternalLabel(boOf(session.shape("StartEvent_1")))).toBe(true);
    expect(hasExternalLabel(boOf(session.shape("Gateway_1")))).toBe(true);
    expect(hasExternalLabel(boOf(session.shape("Task_1")))).toBe(false);
    session.destroy();
  });

  it("fills in missing dimensions of an incomplete box instead of discarding it", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const di = session.shape("Gateway_1").di!;
    di["label"] = {
      $type: "bpmndi:BPMNLabel",
      bounds: { $type: "dc:Bounds", x: 10, y: 20 },
    } as never;
    const bounds = externalLabelBounds(session.shape("Gateway_1"), di);
    expect(bounds.x).toBe(10);
    expect(bounds.width).toBeGreaterThan(0);
    session.destroy();
  });
});

describe("boundary attachment", () => {
  it("moves the boundary event with its host", async () => {
    const session = await openSession(BOUNDARY_PROCESS);
    const host = session.shape("Task_A");
    const boundary = session.shape("Boundary_1");
    const before = { x: boundary.x, y: boundary.y };

    operate(session, "move host", () => {
      session.modeling.moveElements(
        [host] as never,
        { x: 50, y: 30 },
        host.parent as never,
      );
    });

    expect({ x: boundary.x, y: boundary.y }).toEqual({
      x: before.x + 50,
      y: before.y + 30,
    });
    session.destroy();
  });

  it("computes the boundary position correctly when shrinking", () => {
    const host = { x: 100, y: 100, width: 100, height: 80 };
    // Attacher deep inside → onto the nearest edge.
    expect(
      snapToHostBorder({ x: 140, y: 160, width: 36, height: 36 }, host),
    ).toEqual({ x: 140, y: 162 });
    // Attacher outside on the left → onto the left edge.
    expect(
      snapToHostBorder({ x: 40, y: 120, width: 36, height: 36 }, host),
    ).toEqual({ x: 82, y: 120 });
  });

  it("detects the side an attacher sits on", async () => {
    const session = await openSession(BOUNDARY_PROCESS);
    expect(
      attachOrientation(session.shape("Boundary_1"), session.shape("Task_A")),
    ).toBe("bottom");
    session.destroy();
  });
});

describe("edge routing", () => {
  it("prefers horizontal routing for sequence flows", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    expect(preferredLayouts(session.connection("Flow_1"))).toContain("h:h");
    session.destroy();
  });

  it("routes edges out of a boundary event via the attachment side", async () => {
    // [ARCTOS-FULL-2026-08-31 · OP-021] This used to read `toContain("v:h")`.
    // `v` means "vertical, side open"; the decision table now names the side
    // on which the attacher really sits. In the test fixture `Boundary_1` sits
    // centred on the **bottom edge** of `Task_A`
    // (262…298 × 182…218 on 200…300 × 120…200), hence `b`. This is not a
    // weakening but the sharper statement: `v:h` left top and bottom open,
    // `b:h` fixes that the edge runs out downwards and not through its own
    // host.
    const session = await openSession(BOUNDARY_PROCESS);
    expect(preferredLayouts(session.connection("Flow_B"))).toEqual(["b:h"]);
    session.destroy();
  });

  it("copes with the hint `connectionStart: false` from diagram-js", async () => {
    // `MoveHelper` passes `sourceMoved && anchor` — so for an endpoint that
    // does not move along, the **boolean** value `false`. Whoever handles it
    // with `??` writes NaN waypoints into the DI. Regression test for exactly
    // this defect.
    const session = await openSession(SIMPLE_PROCESS);
    const layouter = session.get<{
      layoutConnection: (
        c: unknown,
        h: unknown,
      ) => Array<{ x: number; y: number }>;
    }>("layouter");
    const points = layouter.layoutConnection(session.connection("Flow_1"), {
      connectionStart: false,
      connectionEnd: false,
    });
    expect(
      points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)),
    ).toBe(true);
    session.destroy();
  });

  it("copes with a message flow whose other end stays put", async () => {
    const session = await openSession(COLLABORATION);
    operate(
      session,
      "rebuild a pool with a message flow to the outside",
      () => {
        session.modeling.addLane(session.shape("Lane_A1"), "top");
      },
    );
    const message = session.connection("Message_1");
    expect(
      message.waypoints.every(
        (p) => Number.isFinite(p.x) && Number.isFinite(p.y),
      ),
    ).toBe(true);
    session.destroy();
  });

  it("docks newly laid edges at the shape boundaries, not at the centres", async () => {
    const session = await openSession(SIMPLE_PROCESS);
    const flow = session.connection("Flow_1");

    operate(session, "reroute edge", () => {
      session.modeling.layoutConnection(flow as never);
    });

    const start: BpmnShape = session.shape("StartEvent_1");
    const first = flow.waypoints[0]!;
    // The first point lies on the border of the start event, not at its
    // centre — that is what CroppingConnectionDocking provides.
    expect(first.x).toBeGreaterThanOrEqual(start.x);
    expect(first.x).toBeLessThanOrEqual(start.x + start.width + 1);
    session.destroy();
  });
});

// ────────────────────────────────────────────────────────────────────
// [ARCTOS-FULL-2026-08-31 · OP-030] `bpmn:Group` — the third labelling case
//
// A group carries no name. Its text lives in a `bpmn:CategoryValue` under
// `bpmn:Definitions`, which `categoryValueRef` points to. `UpdateLabelHandler`
// wrote it to `name` — an attribute that `bpmn:Group` does not have in the
// schema. The effect was not "gets lost on exchange" but sharper: `moddle`
// kept the property in memory and left it out on writing, `labelText()` kept
// reading from the category — the editor showed the old text, and the input
// was gone without a trace after saving.
//
// The three tests below check exactly the three ways in which the text can
// end up in the document; the fourth pins down the round trip.
// ────────────────────────────────────────────────────────────────────

describe("OP-030 — a group is labelled via bpmn:CategoryValue", () => {
  const GROUP_XML = readFileSync(
    join(__dirname, "../corpus/synth-data-objects-and-artifacts.bpmn"),
    "utf8",
  );

  it("changes the value of the existing CategoryValue instead of setting bo.name", async () => {
    const session = await openSession(GROUP_XML);
    const group = session.shape("Group_1");
    const bo = boOf(group)!;
    expect(labelText(bo)).toBe("Kernprozess");

    operate(session, "rename group", () => {
      session.modeling.updateLabel(group, "Kreditvergabe");
    });

    expect(labelText(bo)).toBe("Kreditvergabe");
    // The actual finding: `name` must not come into existence at all. A
    // `bo.name` that exists only in memory is exactly the kind of data loss
    // that nobody notices.
    expect(Object.hasOwn(bo, "name")).toBe(false);
    session.destroy();
  });

  it("creates Category and CategoryValue for a new group", async () => {
    const session = await openSession(GROUP_XML);
    const group = operate(session, "create group", () =>
      session.modeling.createShape(
        { type: "bpmn:Group" },
        { x: 700, y: 500 },
        session.root() as never,
      ),
    ) as unknown as BpmnShape;

    expect(labelText(boOf(group))).toBe("");

    operate(session, "label new group", () => {
      session.modeling.updateLabel(group, "Nebenprozess");
    });

    const bo = boOf(group)!;
    const value = bo["categoryValueRef"] as Record<string, unknown>;
    expect(value?.["value"]).toBe("Nebenprozess");
    // The category must be a rootElement, otherwise `moddle` does not write
    // it out and the reference points into nothing on the next open.
    const category = value["$parent"] as Record<string, unknown>;
    expect(category["$type"]).toBe("bpmn:Category");
    expect(
      (session.definitions()["rootElements"] as unknown[]).includes(category),
    ).toBe(true);
    session.destroy();
  });

  it("creates NO category for an empty text", async () => {
    const session = await openSession(GROUP_XML);
    const rootsBefore = (session.definitions()["rootElements"] as unknown[])
      .length;
    const group = operate(session, "create group", () =>
      session.modeling.createShape(
        { type: "bpmn:Group" },
        { x: 700, y: 500 },
        session.root() as never,
      ),
    ) as unknown as BpmnShape;

    operate(session, "confirm empty", () => {
      session.modeling.updateLabel(group, "   ");
    });

    expect(boOf(group)!["categoryValueRef"]).toBeUndefined();
    expect((session.definitions()["rootElements"] as unknown[]).length).toBe(
      rootsBefore,
    );
    session.destroy();
  });

  it("keeps the label across writing and reading back", async () => {
    const session = await openSession(GROUP_XML);
    operate(session, "rename existing group", () => {
      session.modeling.updateLabel(session.shape("Group_1"), "Kreditvergabe");
    });
    const added = operate(session, "create second group", () =>
      session.modeling.createShape(
        { type: "bpmn:Group" },
        { x: 700, y: 500 },
        session.root() as never,
      ),
    ) as unknown as BpmnShape;
    operate(session, "label second group", () => {
      session.modeling.updateLabel(added, "Nebenprozess");
    });

    const xml = await session.exportXml();
    // The proof on the document, not on the in-memory image: both texts must
    // appear as `bpmn:categoryValue` in the XML.
    expect(xml).toContain('value="Kreditvergabe"');
    expect(xml).toContain('value="Nebenprozess"');
    expect(xml).not.toContain('bpmn:group id="Group_1" name=');

    const reopened = await openSession(xml);
    expect(labelText(boOf(reopened.shape("Group_1")))).toBe("Kreditvergabe");
    expect(labelText(boOf(reopened.shape(added.id)))).toBe("Nebenprozess");
    reopened.destroy();
    session.destroy();
  });
});
