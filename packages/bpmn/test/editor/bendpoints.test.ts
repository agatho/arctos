/// <reference lib="dom" />

/**
 * Bendpoints and edge editing (brief item 4).
 *
 * What is checked is the value-based surface — the same changes that
 * dragging the handles of `diagram-js` triggers, just without a pointing
 * device. After every change the invariants run, then the undo, then the
 * invariants again; the waypoints in the DI must match the edge in the
 * graphics tree (`DI_WAYPOINTS_MISMATCH`), otherwise exactly that fires.
 */

import { beforeEach, describe, expect, it } from "vitest";

import type { BendpointEditing } from "../../src/editor/BendpointEditing";
import type { ConnectMode } from "../../src/editor/ConnectMode";
import { SIMPLE_PROCESS } from "../modeling/helpers/fixtures";
import { act, openEditor, type EditorHarness } from "./helpers/editor";

let harness: EditorHarness;

beforeEach(() => {
  document.body.replaceChildren();
});

describe("Bendpoints", () => {
  it("adds a bendpoint to the longest segment", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const bendpoints = harness.service<BendpointEditing>("bendpointEditing");
    const flow = harness.session.connection("Flow_1");
    expect(bendpoints.count(flow)).toBe(0);

    act(harness, "add bendpoint", () => bendpoints.add(flow), {
      undoSteps: 1,
      after: () => {
        expect(bendpoints.count(flow)).toBe(1);
        expect(harness.said()).toContain("Bendpoint");
      },
      afterUndo: () => {
        expect(bendpoints.count(flow)).toBe(0);
      },
    });
    harness.destroy();
  });

  it("moves a bendpoint and leaves the docking points alone", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const bendpoints = harness.service<BendpointEditing>("bendpointEditing");
    const flow = harness.session.connection("Flow_1");
    bendpoints.add(flow);
    const first = { ...flow.waypoints[0]! };
    const last = { ...flow.waypoints[flow.waypoints.length - 1]! };
    const before = bendpoints.bendpoints(flow)[0]!;

    act(
      harness,
      "move bendpoint",
      () => bendpoints.move(flow, 0, { x: 0, y: -40 }),
      {
        undoSteps: 1,
        after: () => {
          expect(bendpoints.bendpoints(flow)[0]?.y).toBe(before.y - 40);
          expect(flow.waypoints[0]).toMatchObject(first);
          expect(flow.waypoints[flow.waypoints.length - 1]).toMatchObject(last);
        },
        afterUndo: () => {
          expect(bendpoints.bendpoints(flow)[0]?.y).toBe(before.y);
        },
      },
    );
    harness.destroy();
  });

  it("removes a bendpoint", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const bendpoints = harness.service<BendpointEditing>("bendpointEditing");
    const flow = harness.session.connection("Flow_2");
    bendpoints.add(flow);
    expect(bendpoints.count(flow)).toBe(1);

    act(harness, "remove bendpoint", () => bendpoints.remove(flow, 0), {
      undoSteps: 1,
      after: () => {
        expect(bendpoints.count(flow)).toBe(0);
      },
      afterUndo: () => {
        expect(bendpoints.count(flow)).toBe(1);
      },
    });
    harness.destroy();
  });

  it("rejects a bendpoint that does not exist", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const bendpoints = harness.service<BendpointEditing>("bendpointEditing");
    const flow = harness.session.connection("Flow_1");
    expect(bendpoints.remove(flow, 3)).toBe(false);
    expect(bendpoints.move(flow, 3, { x: 10, y: 0 })).toBe(false);
    expect(harness.said()).toContain("This edge has no such bendpoint");
    harness.destroy();
  });
});

describe("Reconnecting an edge", () => {
  it("reconnects the end to another permitted element", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const connect = harness.service<ConnectMode>("connectMode");
    const flow = harness.session.connection("Flow_1");
    const oldTarget = flow.target;

    expect(connect.startReconnect(flow, "target")).toBe(true);
    expect(connect.candidates().length).toBeGreaterThan(0);
    // No candidate is the previous target or the source itself.
    expect(connect.candidates()).not.toContain(oldTarget);
    expect(connect.candidates()).not.toContain(flow.source);

    act(harness, "reconnect edge end", () => connect.confirm(), {
      undoSteps: 1,
      after: () => {
        expect(flow.target).not.toBe(oldTarget);
        expect(harness.said()).toContain("reconnected to");
      },
      afterUndo: () => {
        expect(flow.target).toBe(oldTarget);
      },
    });
    harness.destroy();
  });

  it("reconnects the start and offers only rule-conforming sources", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const connect = harness.service<ConnectMode>("connectMode");
    const flow = harness.session.connection("Flow_3");
    expect(connect.startReconnect(flow, "source")).toBe(true);
    // An end event may never be the source of a sequence flow.
    expect(connect.candidates().map((element) => element.id)).not.toContain(
      "EndEvent_1",
    );
    connect.cancel();
    harness.destroy();
  });
});

describe("Bendpoints by keyboard", () => {
  it("adds with b, chooses with arrows, moves with Shift and ends with Escape", async () => {
    harness = await openEditor(SIMPLE_PROCESS);
    const bendpoints = harness.service<BendpointEditing>("bendpointEditing");
    const flow = harness.session.connection("Flow_1");
    harness.session
      .get<{ select(element: unknown): void }>("selection")
      .select(flow);

    harness.key({ key: "b" });
    expect(bendpoints.count(flow)).toBe(1);
    const before = bendpoints.bendpoints(flow)[0]!;

    harness.key({ key: "ArrowUp", shiftKey: true });
    expect(bendpoints.bendpoints(flow)[0]?.y).toBe(before.y - 20);
    harness.session.assertInvariants("after moving by keyboard");

    harness.key({ key: "Delete" });
    expect(bendpoints.count(flow)).toBe(0);
    harness.session.assertInvariants("after removing by keyboard");

    harness.key({ key: "Escape" });
    harness.destroy();
  });
});
