/// <reference lib="dom" />

/**
 * [ARCTOS-FULL-2026-08-31 · OP-046] The small renderer gaps from
 * `SPIKE-MESSUNG-DRAW.md` §2.3.
 *
 * **Reproduction.** The spike lists seven items. Measured on the code before
 * this wave:
 *
 * | Gap | Finding |
 * |---|---|
 * | `ImplicitThrowEvent` | not in `SUPPORTED_SHAPE_TYPES` → dashed rectangle with `data-unsupported="true"` |
 * | `participantMultiplicity` | no match in `src/draw/` |
 * | Message symbol on the MessageFlow | only start and end markers, no symbol |
 * | `isMarkerVisible=false` | no match in `src/draw/`; the X was always drawn |
 * | DI colour attributes | no match for `bioc:` in `src/draw/` |
 * | Label collision | open — see `docs/UMSETZUNG-WELLE-2B.md` |
 * | Clipping at the subprocess edge | open — see `docs/UMSETZUNG-WELLE-2B.md` |
 *
 * None of the five fixed gaps occurs in the test corpus (`grep` over
 * `test/corpus/`: `isMarkerVisible` only as `"true"`, no `bioc:`, no
 * `participantMultiplicity`, no `implicitThrowEvent`) — that is why not a
 * single reference image moves, and that is why every gap needs its own
 * guarantee here: the corpus test cannot see them.
 */

import { describe, expect, it } from "vitest";

import { hexColor, midpointOf } from "../../src/draw/BpmnRenderer";
import {
  getTypeLabel,
  isSupportedShapeType,
  isThrowing,
} from "../../src/draw/semantic";
import type {
  BpmnConnection,
  BpmnShape,
  ModdleElement,
} from "../../src/draw/types";
import { drawConnection, drawShape } from "./helpers/render";

function bo(type: string, extra: Record<string, unknown> = {}): ModdleElement {
  return { $type: type, id: `${type}_1`, ...extra } as ModdleElement;
}

describe("OP-046 · ImplicitThrowEvent", () => {
  it("counts as a supported type and throws", () => {
    expect(isSupportedShapeType("bpmn:ImplicitThrowEvent")).toBe(true);
    expect(isThrowing("bpmn:ImplicitThrowEvent")).toBe(true);
    expect(getTypeLabel("bpmn:ImplicitThrowEvent")).not.toBe(
      "bpmn:ImplicitThrowEvent",
    );
  });

  it('is drawn as an event, not as "unsupported"', () => {
    const { visual } = drawShape({
      id: "Implicit_1",
      type: "bpmn:ImplicitThrowEvent",
      x: 0,
      y: 0,
      width: 36,
      height: 36,
      businessObject: bo("bpmn:ImplicitThrowEvent"),
    });
    // The fallback representation marks itself — it must not appear here.
    expect(visual.querySelector('[data-unsupported="true"]')).toBeNull();
    expect(visual.querySelectorAll("circle").length).toBeGreaterThan(1);
  });
});

describe("OP-046 · isMarkerVisible on the exclusive gateway", () => {
  const gateway = (di?: Record<string, unknown>): BpmnShape =>
    ({
      id: "Gw_1",
      type: "bpmn:ExclusiveGateway",
      x: 0,
      y: 0,
      width: 50,
      height: 50,
      businessObject: bo("bpmn:ExclusiveGateway"),
      ...(di ? { di: di as ModdleElement } : {}),
    }) as BpmnShape;

  it("draws the X as long as nothing else is stated", () => {
    const { visual } = drawShape(gateway());
    expect(visual.querySelector('[data-symbol="exclusive"]')).not.toBeNull();
  });

  it("leaves it out for isMarkerVisible=false", () => {
    for (const value of [false, "false"]) {
      const { visual } = drawShape(gateway({ isMarkerVisible: value }));
      expect(
        visual.querySelector('[data-symbol="exclusive"]'),
        `isMarkerVisible=${String(value)} keeps the X`,
      ).toBeNull();
      expect(
        visual.querySelector('[data-marker-visible="false"]'),
      ).not.toBeNull();
    }
  });

  it("also reads the value from $attrs — moddle puts unknown attributes there", () => {
    const { visual } = drawShape(
      gateway({ $attrs: { isMarkerVisible: "false" } }),
    );
    expect(visual.querySelector('[data-symbol="exclusive"]')).toBeNull();
  });

  it("applies only to the exclusive gateway — otherwise the symbol is the type", () => {
    const { visual } = drawShape({
      id: "Gw_2",
      type: "bpmn:ParallelGateway",
      x: 0,
      y: 0,
      width: 50,
      height: 50,
      businessObject: bo("bpmn:ParallelGateway"),
      di: { isMarkerVisible: false } as unknown as ModdleElement,
    } as BpmnShape);
    expect(visual.querySelector('[data-symbol="parallel"]')).not.toBeNull();
  });
});

describe("OP-046 · multi-instance participant on the pool", () => {
  const pool = (multiplicity?: Record<string, unknown>): BpmnShape =>
    ({
      id: "Pool_1",
      type: "bpmn:Participant",
      x: 0,
      y: 0,
      width: 600,
      height: 200,
      isFrame: true,
      businessObject: bo("bpmn:Participant", {
        name: "Lieferant",
        processRef: bo("bpmn:Process"),
        ...(multiplicity ? { participantMultiplicity: multiplicity } : {}),
      }),
    }) as BpmnShape;

  it("draws three bars when maximum is greater than 1", () => {
    const { visual } = drawShape(pool({ maximum: 5 }));
    expect(
      visual.querySelectorAll('[data-marker="participant-multiplicity"]'),
    ).toHaveLength(3);
  });

  it("draws nothing without a value or with maximum 1", () => {
    for (const value of [undefined, { maximum: 1 }, {}]) {
      const { visual } = drawShape(pool(value));
      expect(
        visual.querySelectorAll('[data-marker="participant-multiplicity"]'),
        `maximum=${JSON.stringify(value)} draws a marker`,
      ).toHaveLength(0);
    }
  });
});

describe("OP-046 · message symbol on the message flow", () => {
  const flow = (
    businessObject: ModdleElement,
    source?: BpmnShape,
  ): BpmnConnection =>
    ({
      id: "MF_1",
      type: "bpmn:MessageFlow",
      waypoints: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ],
      businessObject,
      ...(source ? { source } : {}),
    }) as BpmnConnection;

  it("draws it only when a message is attached", () => {
    const without = drawConnection(flow(bo("bpmn:MessageFlow")));
    expect(
      without.visual.querySelector('[data-marker="messageflow-message"]'),
    ).toBeNull();

    const withMessage = drawConnection(
      flow(bo("bpmn:MessageFlow", { messageRef: bo("bpmn:Message") })),
    );
    expect(
      withMessage.visual.querySelector('[data-marker="messageflow-message"]'),
    ).not.toBeNull();
  });

  it("fills the symbol at the sender and leaves it open at the receiver", () => {
    const sender = {
      id: "Send_1",
      type: "bpmn:SendTask",
      x: 0,
      y: 0,
      width: 100,
      height: 80,
      businessObject: bo("bpmn:SendTask"),
    } as BpmnShape;
    const sent = drawConnection(
      flow(bo("bpmn:MessageFlow", { messageRef: bo("bpmn:Message") }), sender),
    );
    expect(
      sent.visual
        .querySelector('[data-marker="messageflow-message"]')
        ?.getAttribute("data-initiating"),
    ).toBe("true");

    const received = drawConnection(
      flow(bo("bpmn:MessageFlow", { messageRef: bo("bpmn:Message") })),
    );
    expect(
      received.visual
        .querySelector('[data-marker="messageflow-message"]')
        ?.getAttribute("data-initiating"),
    ).toBe("false");
  });

  it("places it at half the length of the polyline, not in the middle of the box", () => {
    // For an L-shaped edge these are two different points, and only the
    // first lies on the line.
    expect(
      midpointOf([
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ]),
    ).toEqual({ x: 100, y: 0 });
    expect(midpointOf([{ x: 0, y: 0 }])).toBeUndefined();
    expect(
      midpointOf([
        { x: 0, y: 0 },
        { x: 0, y: 0 },
      ]),
    ).toEqual({ x: 0, y: 0 });
  });
});

describe("OP-046 · DI colour attributes", () => {
  const task = (di: Record<string, unknown>): BpmnShape =>
    ({
      id: "Task_1",
      type: "bpmn:Task",
      x: 0,
      y: 0,
      width: 100,
      height: 80,
      businessObject: bo("bpmn:Task", { name: "Prüfen" }),
      di: di as unknown as ModdleElement,
    }) as BpmnShape;

  it("takes over the bpmn.io notation", () => {
    const { visual } = drawShape(
      task({ "bioc:stroke": "#ff0000", "bioc:fill": "#00ff00" }),
    );
    const outline = visual.querySelector("[data-di-stroke]");
    expect(outline?.getAttribute("stroke")).toBe("#ff0000");
    expect(outline?.getAttribute("fill")).toBe("#00ff00");
  });

  it("also takes over the OMG notation from $attrs", () => {
    const { visual } = drawShape(
      task({
        $attrs: {
          "color:border-color": "#123456",
          "color:background-color": "#abcdef",
        },
      }),
    );
    expect(
      visual.querySelector("[data-di-stroke]")?.getAttribute("stroke"),
    ).toBe("#123456");
  });

  it("discards everything that is not a hex colour", () => {
    // The value comes from an uploaded file and ends up in an SVG attribute.
    // That is exactly the place where an unchecked string has no business.
    for (const evil of [
      "url(#x)",
      "expression(alert(1))",
      "red; stroke: black",
      "javascript:1",
      "#12",
      42,
      null,
    ]) {
      expect(
        hexColor(evil),
        `"${String(evil)}" was let through`,
      ).toBeUndefined();
      const { visual } = drawShape(task({ "bioc:stroke": evil }));
      expect(visual.querySelector("[data-di-stroke]")).toBeNull();
    }
    expect(hexColor(undefined)).toBeUndefined();
  });

  it("does not colour an edge", () => {
    // An edge has `fill="none"`; a background on it would make it fill up as
    // an area.
    const { visual } = drawConnection({
      id: "Flow_1",
      type: "bpmn:SequenceFlow",
      waypoints: [
        { x: 0, y: 0 },
        { x: 50, y: 0 },
      ],
      businessObject: bo("bpmn:SequenceFlow"),
      di: {
        "bioc:stroke": "#ff0000",
        "bioc:fill": "#00ff00",
      } as unknown as ModdleElement,
    } as BpmnConnection);
    const line = visual.querySelector("[data-di-stroke]");
    expect(line?.getAttribute("stroke")).toBe("#ff0000");
    expect(line?.getAttribute("fill")).toBe("none");
  });
});
