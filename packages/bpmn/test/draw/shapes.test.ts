/// <reference lib="dom" />

import { describe, expect, it } from "vitest";

import { SUPPORTED_SHAPE_TYPES } from "../../src/draw/semantic";
import {
  ACTIVITY_RADIUS,
  STROKE_THICK,
  STROKE_THIN,
} from "../../src/draw/theme";
import {
  createRenderer,
  drawConnection,
  drawShape,
  makeConnection,
  makeShape,
  markerNames,
  outlineOf,
  strokeWidthOf,
  symbolNames,
  textContentOf,
} from "./helpers/render";

/**
 * One test per supported element type: does the generated SVG carry the
 * characteristic features of the BPMN notation — shape, symbol, marker,
 * border width?
 */

describe("events", () => {
  it("start event: single circle with a thin border", () => {
    const { visual } = drawShape(
      makeShape("bpmn:StartEvent", { width: 36, height: 36 }),
    );
    const outline = outlineOf(visual);

    expect(outline.tagName).toBe("circle");
    expect(outline.getAttribute("r")).toBe("18");
    expect(strokeWidthOf(outline)).toBe(STROKE_THIN);
    expect(outline.getAttribute("data-border")).toBe("thin");
    expect(visual.querySelectorAll("circle")).toHaveLength(1);
  });

  it("end event: thick border", () => {
    const { visual } = drawShape(
      makeShape("bpmn:EndEvent", { width: 36, height: 36 }),
    );
    const outline = outlineOf(visual);

    expect(outline.tagName).toBe("circle");
    expect(strokeWidthOf(outline)).toBe(STROKE_THICK);
    expect(outline.getAttribute("data-border")).toBe("thick");
  });

  it("terminate end event: filled circle as symbol", () => {
    const { visual } = drawShape(
      makeShape("bpmn:EndEvent", {
        width: 36,
        height: 36,
        businessObject: {
          $type: "bpmn:EndEvent",
          id: "end",
          eventDefinitions: [{ $type: "bpmn:TerminateEventDefinition" }],
        },
      }),
    );
    expect(symbolNames(visual)).toContain("terminate");
    const symbol = visual.querySelector('[data-symbol="terminate"]');
    expect(symbol?.getAttribute("data-symbol-style")).toBe("filled");
  });

  it("intermediate catch event: double border and unfilled symbol", () => {
    const { visual } = drawShape(
      makeShape("bpmn:IntermediateCatchEvent", {
        width: 36,
        height: 36,
        businessObject: {
          $type: "bpmn:IntermediateCatchEvent",
          id: "catch",
          eventDefinitions: [{ $type: "bpmn:MessageEventDefinition" }],
        },
      }),
    );

    const circles = visual.querySelectorAll("circle");
    expect(circles).toHaveLength(2);
    expect(outlineOf(visual).getAttribute("data-border")).toBe("double");
    expect(
      visual
        .querySelector('[data-symbol="message"]')
        ?.getAttribute("data-symbol-style"),
    ).toBe("hollow");
  });

  it("intermediate throw event: double border and filled symbol", () => {
    const { visual } = drawShape(
      makeShape("bpmn:IntermediateThrowEvent", {
        width: 36,
        height: 36,
        businessObject: {
          $type: "bpmn:IntermediateThrowEvent",
          id: "throw",
          eventDefinitions: [{ $type: "bpmn:SignalEventDefinition" }],
        },
      }),
    );
    expect(visual.querySelectorAll("circle")).toHaveLength(2);
    expect(
      visual
        .querySelector('[data-symbol="signal"]')
        ?.getAttribute("data-symbol-style"),
    ).toBe("filled");
  });

  it("boundary event, interrupting: double solid border", () => {
    const { visual } = drawShape(
      makeShape("bpmn:BoundaryEvent", {
        width: 36,
        height: 36,
        businessObject: {
          $type: "bpmn:BoundaryEvent",
          id: "b1",
          cancelActivity: true,
          eventDefinitions: [{ $type: "bpmn:ErrorEventDefinition" }],
        },
      }),
    );
    const outline = outlineOf(visual);
    expect(outline.getAttribute("stroke-dasharray")).toBeNull();
    expect(visual.querySelectorAll("circle")).toHaveLength(2);
    expect(symbolNames(visual)).toContain("error");
  });

  it("boundary event, non-interrupting: dashed borders", () => {
    const { visual } = drawShape(
      makeShape("bpmn:BoundaryEvent", {
        width: 36,
        height: 36,
        businessObject: {
          $type: "bpmn:BoundaryEvent",
          id: "b2",
          cancelActivity: false,
          eventDefinitions: [{ $type: "bpmn:TimerEventDefinition" }],
        },
      }),
    );
    for (const circle of Array.from(visual.querySelectorAll("circle"))) {
      expect(circle.getAttribute("stroke-dasharray")).toBeTruthy();
    }
    expect(symbolNames(visual)).toContain("timer");
  });

  it.each([
    ["bpmn:MessageEventDefinition", "message"],
    ["bpmn:TimerEventDefinition", "timer"],
    ["bpmn:ErrorEventDefinition", "error"],
    ["bpmn:EscalationEventDefinition", "escalation"],
    ["bpmn:CancelEventDefinition", "cancel"],
    ["bpmn:CompensateEventDefinition", "compensate"],
    ["bpmn:ConditionalEventDefinition", "conditional"],
    ["bpmn:LinkEventDefinition", "link"],
    ["bpmn:SignalEventDefinition", "signal"],
  ])("event definition %s is drawn as %s", (definitionType, symbol) => {
    const { visual } = drawShape(
      makeShape("bpmn:IntermediateCatchEvent", {
        width: 36,
        height: 36,
        businessObject: {
          $type: "bpmn:IntermediateCatchEvent",
          id: "x",
          eventDefinitions: [{ $type: definitionType }],
        },
      }),
    );
    expect(symbolNames(visual)).toContain(symbol);
    expect(
      visual.querySelectorAll(`[data-symbol="${symbol}"] path`).length,
    ).toBeGreaterThan(0);
  });

  it("several event definitions yield the multiple symbol", () => {
    const { visual } = drawShape(
      makeShape("bpmn:StartEvent", {
        width: 36,
        height: 36,
        businessObject: {
          $type: "bpmn:StartEvent",
          id: "m",
          eventDefinitions: [
            { $type: "bpmn:MessageEventDefinition" },
            { $type: "bpmn:TimerEventDefinition" },
          ],
        },
      }),
    );
    expect(symbolNames(visual)).toContain("multiple");
  });
});

describe("activities", () => {
  it("task: rounded rectangle with a thin border and a centred label", () => {
    const { visual } = drawShape(
      makeShape("bpmn:Task", {
        businessObject: {
          $type: "bpmn:Task",
          id: "t1",
          name: "Rechnung prüfen",
        },
      }),
    );
    const outline = outlineOf(visual);

    expect(outline.tagName).toBe("rect");
    expect(Number(outline.getAttribute("rx"))).toBe(ACTIVITY_RADIUS);
    expect(strokeWidthOf(outline)).toBe(STROKE_THIN);
    expect(textContentOf(visual)).toContain("Rechnung prüfen");
  });

  it.each([
    ["bpmn:UserTask", "UserTask"],
    ["bpmn:ServiceTask", "ServiceTask"],
    ["bpmn:SendTask", "SendTask"],
    ["bpmn:ReceiveTask", "ReceiveTask"],
    ["bpmn:ManualTask", "ManualTask"],
    ["bpmn:BusinessRuleTask", "BusinessRuleTask"],
    ["bpmn:ScriptTask", "ScriptTask"],
  ])("%s carries its type symbol top left", (type, symbol) => {
    const { visual } = drawShape(makeShape(type));
    expect(symbolNames(visual)).toContain(symbol);

    const group = visual.querySelector(`[data-symbol="${symbol}"]`);
    const transform = group?.getAttribute("transform") ?? "";
    // The symbol sits in the top left corner of the activity.
    expect(transform).toMatch(/translate\(6 6\)/);
  });

  it("task without a type carries no type symbol", () => {
    const { visual } = drawShape(makeShape("bpmn:Task"));
    expect(symbolNames(visual)).toHaveLength(0);
  });

  it("CallActivity: thick border", () => {
    const { visual } = drawShape(makeShape("bpmn:CallActivity"));
    const outline = outlineOf(visual);
    expect(strokeWidthOf(outline)).toBe(STROKE_THICK);
    expect(outline.getAttribute("data-border")).toBe("thick");
    expect(markerNames(visual)).toContain("collapsed");
  });

  it("collapsed subprocess: plus box as marker", () => {
    const { visual } = drawShape(makeShape("bpmn:SubProcess"));
    expect(markerNames(visual)).toContain("collapsed");
    expect(strokeWidthOf(outlineOf(visual))).toBe(STROKE_THIN);
  });

  it("expanded subprocess: no plus box, label on top", () => {
    const { visual } = drawShape(
      makeShape("bpmn:SubProcess", {
        width: 350,
        height: 200,
        di: { $type: "bpmndi:BPMNShape", isExpanded: true },
        businessObject: {
          $type: "bpmn:SubProcess",
          id: "sp",
          name: "Freigabe",
        },
      }),
    );
    expect(markerNames(visual)).not.toContain("collapsed");
    expect(textContentOf(visual)).toContain("Freigabe");
  });

  it("event subprocess: dashed border", () => {
    const { visual } = drawShape(
      makeShape("bpmn:SubProcess", {
        businessObject: {
          $type: "bpmn:SubProcess",
          id: "esp",
          triggeredByEvent: true,
        },
      }),
    );
    expect(outlineOf(visual).getAttribute("stroke-dasharray")).toBeTruthy();
  });

  it("transaction: double border", () => {
    const { visual } = drawShape(
      makeShape("bpmn:Transaction", {
        di: { $type: "bpmndi:BPMNShape", isExpanded: true },
      }),
    );
    expect(visual.querySelectorAll("rect")).toHaveLength(2);
    expect(outlineOf(visual).getAttribute("data-border")).toBe("double");
  });

  it("ad-hoc subprocess: tilde marker", () => {
    const { visual } = drawShape(
      makeShape("bpmn:AdHocSubProcess", {
        di: { $type: "bpmndi:BPMNShape", isExpanded: true },
        width: 300,
        height: 200,
      }),
    );
    expect(markerNames(visual)).toContain("adHoc");
  });

  it.each([
    [
      "loop",
      { loopCharacteristics: { $type: "bpmn:StandardLoopCharacteristics" } },
      "loop",
    ],
    [
      "parallel multi-instance",
      {
        loopCharacteristics: { $type: "bpmn:MultiInstanceLoopCharacteristics" },
      },
      "parallelMultiInstance",
    ],
    [
      "sequential multi-instance",
      {
        loopCharacteristics: {
          $type: "bpmn:MultiInstanceLoopCharacteristics",
          isSequential: true,
        },
      },
      "sequentialMultiInstance",
    ],
    ["compensation", { isForCompensation: true }, "compensation"],
  ])("activity marker %s", (_name, boExtras, marker) => {
    const { visual } = drawShape(
      makeShape("bpmn:Task", {
        businessObject: { $type: "bpmn:Task", id: "t", ...boExtras },
      }),
    );
    expect(markerNames(visual)).toContain(marker);
  });

  it("several markers sit side by side, not on top of each other", () => {
    const { visual } = drawShape(
      makeShape("bpmn:SubProcess", {
        businessObject: {
          $type: "bpmn:SubProcess",
          id: "s",
          loopCharacteristics: {
            $type: "bpmn:MultiInstanceLoopCharacteristics",
          },
        },
      }),
    );
    const transforms = Array.from(visual.querySelectorAll("[data-marker]")).map(
      (node) => node.getAttribute("transform"),
    );
    expect(transforms).toHaveLength(2);
    expect(new Set(transforms).size).toBe(2);
  });
});

describe("Gateways", () => {
  it.each([
    ["bpmn:ExclusiveGateway", "exclusive"],
    ["bpmn:ParallelGateway", "parallel"],
    ["bpmn:InclusiveGateway", "inclusive"],
    ["bpmn:EventBasedGateway", "eventBased"],
    ["bpmn:ComplexGateway", "complex"],
  ])("%s: diamond with %s symbol", (type, symbol) => {
    const { visual } = drawShape(makeShape(type, { width: 50, height: 50 }));
    const outline = outlineOf(visual);

    expect(outline.tagName).toBe("path");
    // Diamond: four corners, closed.
    expect(outline.getAttribute("d")).toBe("M 25 0 L 50 25 L 25 50 L 0 25 z");
    expect(strokeWidthOf(outline)).toBe(STROKE_THIN);
    expect(symbolNames(visual)).toContain(symbol);
  });
});

describe("data", () => {
  it("data object: sheet with a folded corner", () => {
    const { visual } = drawShape(
      makeShape("bpmn:DataObjectReference", {
        width: 36,
        height: 50,
        businessObject: {
          $type: "bpmn:DataObjectReference",
          id: "d1",
          name: "Rechnung",
        },
      }),
    );
    expect(outlineOf(visual).tagName).toBe("path");
    expect(markerNames(visual)).toContain("fold");
    // The label of data objects is outside the shape and is drawn as a
    // separate `label` shape (see scene.test.ts) — not here.
    expect(textContentOf(visual)).toBe("");
  });

  it("data object as collection: three bars", () => {
    const { visual } = drawShape(
      makeShape("bpmn:DataObjectReference", {
        width: 36,
        height: 50,
        businessObject: {
          $type: "bpmn:DataObjectReference",
          id: "d2",
          dataObjectRef: { $type: "bpmn:DataObject", isCollection: true },
        },
      }),
    );
    expect(
      markerNames(visual).filter((name) => name === "collection"),
    ).toHaveLength(3);
  });

  it("data store: cylinder with layer lines", () => {
    const { visual } = drawShape(
      makeShape("bpmn:DataStoreReference", { width: 50, height: 50 }),
    );
    expect(outlineOf(visual).tagName).toBe("path");
    expect(
      markerNames(visual).filter((name) => name === "store-layer"),
    ).toHaveLength(2);
  });

  it("data input and data output differ in the arrow", () => {
    const input = drawShape(
      makeShape("bpmn:DataInput", { width: 36, height: 50 }),
    );
    const output = drawShape(
      makeShape("bpmn:DataOutput", { width: 36, height: 50 }),
    );

    expect(symbolNames(input.visual)).toContain("dataInput");
    expect(symbolNames(output.visual)).toContain("dataOutput");
    const inputArrow = input.visual.querySelector('[data-symbol="dataInput"]');
    const outputArrow = output.visual.querySelector(
      '[data-symbol="dataOutput"]',
    );
    expect(inputArrow?.getAttribute("fill")).not.toBe(
      outputArrow?.getAttribute("fill"),
    );
  });
});

describe("pools, lanes and artefacts", () => {
  it("pool: rectangle with a header bar and a rotated label", () => {
    const { visual } = drawShape(
      makeShape("bpmn:Participant", {
        width: 600,
        height: 250,
        businessObject: {
          $type: "bpmn:Participant",
          id: "p1",
          name: "Buchhaltung",
          processRef: { $type: "bpmn:Process", id: "proc" },
        },
      }),
    );
    expect(outlineOf(visual).tagName).toBe("rect");
    expect(markerNames(visual)).toContain("lane-header");
    expect(visual.querySelector("text")?.getAttribute("transform")).toMatch(
      /rotate\(-90/,
    );
    expect(textContentOf(visual)).toContain("Buchhaltung");
  });

  it("black-box pool: no header bar, label centred", () => {
    const { visual } = drawShape(
      makeShape("bpmn:Participant", {
        width: 400,
        height: 100,
        businessObject: { $type: "bpmn:Participant", id: "p2", name: "Kunde" },
      }),
    );
    expect(outlineOf(visual).getAttribute("data-blackbox")).toBe("true");
    expect(markerNames(visual)).not.toContain("lane-header");
    expect(visual.querySelector("text")?.getAttribute("transform")).toBeNull();
  });

  it("lane: rectangle with a header bar", () => {
    const { visual } = drawShape(
      makeShape("bpmn:Lane", {
        width: 570,
        height: 120,
        businessObject: { $type: "bpmn:Lane", id: "l1", name: "Einkauf" },
      }),
    );
    expect(outlineOf(visual).classList.contains("bpmn-lane")).toBe(true);
    expect(markerNames(visual)).toContain("lane-header");
  });

  it("vertical pool: horizontal header bar", () => {
    const { visual } = drawShape(
      makeShape("bpmn:Participant", {
        width: 250,
        height: 600,
        di: { $type: "bpmndi:BPMNShape", isHorizontal: false },
        businessObject: {
          $type: "bpmn:Participant",
          id: "p3",
          name: "Vertrieb",
          processRef: { $type: "bpmn:Process", id: "proc3" },
        },
      }),
    );
    expect(outlineOf(visual).getAttribute("data-orientation")).toBe("vertical");
    expect(visual.querySelector("text")?.getAttribute("transform")).toBeNull();
  });

  it("text annotation: open bracket on the left, no closed rectangle", () => {
    const { visual } = drawShape(
      makeShape("bpmn:TextAnnotation", {
        width: 120,
        height: 40,
        businessObject: {
          $type: "bpmn:TextAnnotation",
          id: "a1",
          text: "Nur mit Vier-Augen-Prinzip",
        },
      }),
    );
    const outline = outlineOf(visual);
    expect(outline.getAttribute("d")).not.toContain("z");
    expect(outline.getAttribute("fill")).toBe("none");
    expect(textContentOf(visual)).toContain("Vier-Augen");
  });

  it("group: dashed rounded rectangle without fill", () => {
    const { visual } = drawShape(
      makeShape("bpmn:Group", {
        width: 300,
        height: 200,
        businessObject: {
          $type: "bpmn:Group",
          id: "g1",
          categoryValueRef: {
            $type: "bpmn:CategoryValue",
            value: "Kernprozess",
          },
        },
      }),
    );
    const outline = outlineOf(visual);
    expect(outline.getAttribute("fill")).toBe("none");
    expect(outline.getAttribute("stroke-dasharray")).toBeTruthy();
    expect(outline.getAttribute("pointer-events")).toBe("none");
    expect(textContentOf(visual)).toContain("Kernprozess");
  });
});

describe("edges", () => {
  it("sequence flow: solid with a filled arrowhead", () => {
    const { svg, visual } = drawConnection(makeConnection("bpmn:SequenceFlow"));
    const line = visual.querySelector("path");

    expect(line?.getAttribute("stroke-dasharray")).toBeNull();
    expect(line?.getAttribute("marker-end")).toMatch(
      /^url\(#arctos-sequenceflow-end/,
    );
    expect(svg.querySelector("defs marker")).not.toBeNull();
  });

  it("conditional sequence flow: diamond at the start", () => {
    const source = makeShape("bpmn:Task", { id: "t1" });
    const { visual } = drawConnection(
      makeConnection("bpmn:SequenceFlow", {
        source,
        businessObject: {
          $type: "bpmn:SequenceFlow",
          id: "f1",
          conditionExpression: {
            $type: "bpmn:FormalExpression",
            body: "x > 1",
          },
        },
      }),
    );
    const line = visual.querySelector("path");
    expect(line?.getAttribute("data-flow")).toBe("conditional");
    expect(line?.getAttribute("marker-start")).toMatch(
      /conditional-flow-start/,
    );
  });

  it("default flow: slash at the start", () => {
    const source = makeShape("bpmn:ExclusiveGateway", {
      id: "g1",
      businessObject: {
        $type: "bpmn:ExclusiveGateway",
        id: "g1",
        default: { $type: "bpmn:SequenceFlow", id: "f2" },
      },
    });
    const { visual } = drawConnection(
      makeConnection("bpmn:SequenceFlow", { id: "f2", source }),
    );
    const line = visual.querySelector("path");
    expect(line?.getAttribute("data-flow")).toBe("default");
    expect(line?.getAttribute("marker-start")).toMatch(/default-flow-start/);
  });

  it("message flow: dashed, circle at the start, open head at the end", () => {
    const { visual } = drawConnection(makeConnection("bpmn:MessageFlow"));
    const line = visual.querySelector("path");

    expect(line?.getAttribute("stroke-dasharray")).toBeTruthy();
    expect(line?.getAttribute("marker-start")).toMatch(/messageflow-start/);
    expect(line?.getAttribute("marker-end")).toMatch(/messageflow-end/);
  });

  /**
   * Until now the circle at the origin was present but invisible: 3.5 px in
   * diameter, half of it under the outline of the source shape, and in
   * rasterisers that wrongly inherit `stroke-dasharray` into the marker,
   * additionally a broken arc. That is why the geometry is checked, not just
   * the presence of the reference.
   */
  it("message flow: the circle at the origin is visible and lies outside the source", () => {
    const { svg, visual } = drawConnection(makeConnection("bpmn:MessageFlow"));
    const line = visual.querySelector("path");
    const id = /url\(#(.*)\)/.exec(
      line?.getAttribute("marker-start") ?? "",
    )?.[1];
    expect(id).toBeDefined();

    const marker = svg.querySelector(`#${id ?? ""}`);
    const circle = marker?.querySelector("circle");
    expect(circle).not.toBeNull();

    // viewBox units per user pixel: viewBox width / markerWidth.
    const viewBox = (marker?.getAttribute("viewBox") ?? "").split(/\s+/);
    const perPixel =
      Number(viewBox[2]) / Number(marker?.getAttribute("markerWidth"));
    const radius = Number(circle?.getAttribute("r")) / perPixel;
    // At least 6 px in diameter — below that the circle disappears next to a
    // 2 px edge.
    expect(radius * 2).toBeGreaterThanOrEqual(6);

    // Reference point behind the circle: the circle sits in front of the
    // starting point of the edge, not on it, and is not hidden by the source
    // outline.
    const refX = Number(marker?.getAttribute("refX"));
    const cx = Number(circle?.getAttribute("cx"));
    const r = Number(circle?.getAttribute("r"));
    expect(refX).toBeLessThanOrEqual(cx - r);

    // Unfilled (fill colour, not line colour) and solid.
    expect(circle?.getAttribute("fill")).not.toBe(
      circle?.getAttribute("stroke"),
    );
    expect(circle?.getAttribute("stroke-dasharray")).toBe("10000 1");
  });

  it("message flow: the head at the target is open, not filled", () => {
    const { svg, visual } = drawConnection(makeConnection("bpmn:MessageFlow"));
    const line = visual.querySelector("path");
    const id = /url\(#(.*)\)/.exec(line?.getAttribute("marker-end") ?? "")?.[1];
    const head = svg.querySelector(`#${id ?? ""}`)?.querySelector("path");

    expect(head?.getAttribute("fill")).toBe("none");
    // No `z` in the path: the arrowhead is not closed.
    expect(head?.getAttribute("d")).not.toMatch(/z/i);
  });

  it("association without direction: dotted, without arrowhead", () => {
    const { visual } = drawConnection(makeConnection("bpmn:Association"));
    const line = visual.querySelector("path");

    expect(line?.getAttribute("stroke-dasharray")).toBeTruthy();
    expect(line?.getAttribute("marker-end")).toBeNull();
  });

  it("directed association: open arrowhead", () => {
    const { visual } = drawConnection(
      makeConnection("bpmn:Association", {
        businessObject: {
          $type: "bpmn:Association",
          id: "a1",
          associationDirection: "One",
        },
      }),
    );
    expect(visual.querySelector("path")?.getAttribute("marker-end")).toMatch(
      /association-end/,
    );
  });

  it.each(["bpmn:DataInputAssociation", "bpmn:DataOutputAssociation"])(
    "%s: dotted with an open head",
    (type) => {
      const { visual } = drawConnection(makeConnection(type));
      const line = visual.querySelector("path");
      expect(line?.getAttribute("stroke-dasharray")).toBeTruthy();
      expect(line?.getAttribute("marker-end")).toMatch(/association-end/);
    },
  );

  it("an edge with fewer than two waypoints fails instead of silently disappearing", () => {
    expect(() =>
      drawConnection(
        makeConnection("bpmn:SequenceFlow", { waypoints: [{ x: 0, y: 0 }] }),
      ),
    ).toThrow(/waypoints/);
  });
});

describe("labels and robustness", () => {
  it("an external label is drawn as a label shape of its own", () => {
    const target = makeShape("bpmn:StartEvent", {
      id: "s1",
      businessObject: {
        $type: "bpmn:StartEvent",
        id: "s1",
        name: "Antrag geht ein",
      },
    });
    const { visual } = drawShape(
      makeShape("label", {
        id: "s1_label",
        width: 90,
        height: 20,
        labelTarget: target,
      }),
    );
    expect(textContentOf(visual)).toContain("Antrag geht ein");
  });

  it("long labels are wrapped", () => {
    const { visual } = drawShape(
      makeShape("bpmn:Task", {
        businessObject: {
          $type: "bpmn:Task",
          id: "t",
          name: "Eingehende Lieferantenrechnung sachlich und rechnerisch prüfen",
        },
      }),
    );
    expect(visual.querySelectorAll("tspan").length).toBeGreaterThan(2);
  });

  it("zero area is reported as an error, not drawn silently", () => {
    expect(() => drawShape(makeShape("bpmn:Task", { width: 0 }))).toThrow(
      /zero area/,
    );
  });

  it("NaN coordinates are reported as an error", () => {
    expect(() => drawShape(makeShape("bpmn:Task", { x: Number.NaN }))).toThrow(
      /not finite/,
    );
  });

  it("an unknown type is drawn visibly as unsupported", () => {
    const { visual } = drawShape(
      makeShape("bpmn:Choreography", { width: 100, height: 80 }),
    );
    expect(outlineOf(visual).getAttribute("data-unsupported")).toBe("true");
  });

  it("canRender covers all declared types", () => {
    const renderer = createRenderer();
    for (const type of SUPPORTED_SHAPE_TYPES) {
      expect(renderer.canRender({ id: "x", type })).toBe(true);
    }
    expect(renderer.canRender({ id: "x", type: "label" })).toBe(true);
    expect(renderer.canRender({ id: "x", type: "bpmn:Choreography" })).toBe(
      false,
    );
  });

  it("every supported node type produces an outline", () => {
    for (const type of SUPPORTED_SHAPE_TYPES) {
      const shape = makeShape(type, {
        width: type === "bpmn:Participant" ? 400 : 100,
        height: type === "bpmn:Participant" ? 200 : 80,
        businessObject:
          type === "bpmn:Participant"
            ? {
                $type: type,
                id: "p",
                processRef: { $type: "bpmn:Process", id: "pp" },
              }
            : { $type: type, id: "n" },
      });
      const { visual } = drawShape(shape);
      expect(
        visual.querySelector(".bpmn-outline"),
        `no outline for ${type}`,
      ).not.toBeNull();
      expect(visual.getAttribute("data-bpmn-type")).toBe(type);
    }
  });

  it("the contrast variant draws the same shapes with a pure outline", () => {
    const normal = drawShape(makeShape("bpmn:Task"));
    const contrast = drawShape(makeShape("bpmn:Task"), { contrast: "more" });

    expect(outlineOf(contrast.visual).tagName).toBe(
      outlineOf(normal.visual).tagName,
    );
    expect(outlineOf(contrast.visual).getAttribute("stroke")).toBe("#000000");
  });
});
