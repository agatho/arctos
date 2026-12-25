// @vitest-environment jsdom
//
// Running two BPMN engines in parallel, tested at the switch position.
//
// What can really fail here — and is therefore tested:
//
//  1. The resolution of the switch (`ARCTOS_BPMN_ENGINE`) with its order of
//     precedence. A wrong precedence silently ships the wrong engine; the
//     default `legacy` is the most important single statement.
//  2. The switch points themselves: with `engine="legacy"` `bpmn-js` must be
//     instantiated, with `engine="arctos"` it must **not** — and conversely a
//     real SVG from `@grc/bpmn` must then be in the DOM.
//  3. That both positions accept the same prop surface. That is the actual
//     promise of the adapter: no call site changes.
//  4. The bridge from today's API responses to the GRC contract.
//
// `bpmn-js` is mocked (as in `all-components-smoke.test.tsx`) so that the
// legacy branch stays testable without a real renderer. `@grc/bpmn` is **not**
// mocked: the ARCTOS branch is meant to actually draw here.

import React from "react";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import {
  beforeAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
// jsdom implements the SVG DOM only structurally: `getBBox`, `getCTM`,
// `createSVGPoint` and `transform.baseVal` are missing, and `diagram-js` needs
// exactly those to compute the viewport. `@grc/bpmn` already ships the helper
// for its own tests — the same one is used here, so that no second, diverging
// version comes into being. In the browser none of this is needed.
import { installSvgPolyfills } from "../../../../../packages/bpmn/test/draw/helpers/jsdom-svg";

vi.mock("next-intl", () => ({
  useTranslations: (ns?: string) =>
    Object.assign(
      (key: string, params?: Record<string, unknown>) => {
        const full = ns ? `${ns}.${key}` : key;
        return params ? `${full}(${JSON.stringify(params)})` : full;
      },
      // [OP-546] The canvas asks `t.has` before handing engine text to
      // packages/bpmn; no key exists here, so the engine speaks English.
      { has: () => false },
    ),
  useLocale: () => "de",
}));

const navigatedViewerCtor = vi.fn();

class FakeBpmnInstance {
  constructor(options: unknown) {
    navigatedViewerCtor(options);
  }
  importXML = vi.fn().mockResolvedValue({ warnings: [] });
  saveXML = vi.fn().mockResolvedValue({ xml: "<bpmn />" });
  saveSVG = vi.fn().mockResolvedValue({ svg: "<svg />" });
  destroy = vi.fn();
  on = vi.fn();
  off = vi.fn();
  get = vi.fn(() => ({
    zoom: vi.fn(),
    scroll: vi.fn(),
    on: vi.fn(),
    getAll: vi.fn(() => []),
    add: vi.fn(),
    remove: vi.fn(),
  }));
}

vi.mock("bpmn-js/lib/NavigatedViewer", () => ({ default: FakeBpmnInstance }));
vi.mock("bpmn-js/lib/Modeler", () => ({ default: FakeBpmnInstance }));

import { BPMN_ENGINE_DEFAULT, resolveBpmnEngine } from "@/lib/feature-flags";
import { BpmnViewer, viewerEngineFor } from "@/components/bpmn/bpmn-viewer";
import {
  BpmnEditor,
  editorEngineFor,
  modeFor,
  type BpmnEditorRef,
} from "@/components/bpmn/bpmn-editor";
import {
  buildGrcOverlayData,
  BRIDGE_LIMITS,
  MISSING_TODAY as BRIDGE_MISSING_TODAY,
} from "@/components/bpmn/bpmn-grc-bridge";
import { MISSING_TODAY } from "@/lib/grc-overlay";

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
  id="Definitions_1" targetNamespace="http://arctos.test">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:startEvent id="Start_1" name="Antrag eingegangen">
      <bpmn:outgoing>Flow_1</bpmn:outgoing>
    </bpmn:startEvent>
    <bpmn:task id="Task_1" name="Antrag pruefen">
      <bpmn:incoming>Flow_1</bpmn:incoming>
    </bpmn:task>
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Start_1" targetRef="Task_1" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_1">
    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Start_1_di" bpmnElement="Start_1">
        <dc:Bounds x="120" y="100" width="36" height="36" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">
        <dc:Bounds x="220" y="78" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">
        <di:waypoint xmlns:di="http://www.omg.org/spec/DD/20100524/DI" x="156" y="118" />
        <di:waypoint xmlns:di="http://www.omg.org/spec/DD/20100524/DI" x="220" y="118" />
      </bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

installSvgPolyfills();

beforeEach(() => {
  navigatedViewerCtor.mockClear();
  delete globalThis.__ARCTOS_BPMN_ENGINE__;
});

// [OP-300] Load the engine modules once, before the first test. The canvas
// imports @grc/bpmn/viewer and @grc/bpmn/grc dynamically; cold, under
// coverage on a loaded runner, that import alone outlasted a test's 30 s
// mount wait and the component was still showing its loading state
// (2026-10-21, after the element waits of the previous fix). A warm module
// cache leaves the per-test wait to cover the mount, not the load.
beforeAll(async () => {
  await import("@grc/bpmn/viewer");
  await import("@grc/bpmn/grc");
}, 180_000);

afterEach(() => {
  cleanup();
  delete globalThis.__ARCTOS_BPMN_ENGINE__;
});

describe("switch ARCTOS_BPMN_ENGINE", () => {
  it("defaults to legacy when nothing is set", () => {
    expect(BPMN_ENGINE_DEFAULT).toBe("legacy");
    expect(
      resolveBpmnEngine({ env: {}, url: null, globalOverride: null }),
    ).toBe("legacy");
  });

  it("takes both environment variables, public before server-side", () => {
    expect(
      resolveBpmnEngine({
        env: { ARCTOS_BPMN_ENGINE: "arctos" },
        url: null,
        globalOverride: null,
      }),
    ).toBe("arctos");
    expect(
      resolveBpmnEngine({
        env: {
          NEXT_PUBLIC_ARCTOS_BPMN_ENGINE: "arctos",
          ARCTOS_BPMN_ENGINE: "legacy",
        },
        url: null,
        globalOverride: null,
      }),
    ).toBe("arctos");
  });

  it("keeps the precedence: prop > address bar > global > environment", () => {
    const base = {
      env: { ARCTOS_BPMN_ENGINE: "legacy" },
      url: "https://x/p?engine=arctos",
      globalOverride: "legacy",
    } as const;
    expect(resolveBpmnEngine({ ...base, explicit: "legacy" })).toBe("legacy");
    expect(resolveBpmnEngine(base)).toBe("arctos");
    expect(resolveBpmnEngine({ ...base, url: null })).toBe("legacy");
    expect(
      resolveBpmnEngine({ ...base, url: null, globalOverride: "arctos" }),
    ).toBe("arctos");
  });

  it("does not guess on an unknown value but stays on legacy", () => {
    expect(
      resolveBpmnEngine({
        env: { ARCTOS_BPMN_ENGINE: "artcos" },
        url: null,
        globalOverride: null,
      }),
    ).toBe("legacy");
  });
});

// [OP-246, timeout under load] The tests that wait for the own engine to draw
// carry two budgets: that of `waitFor` and that of the test. The FIRST was
// binding — `waitFor` expired after 10 s and reported the last assertion
// ("expected null not to be null"), while the component was still visibly in
// its loading state in the DOM (CI unit job, run 34395761770, 10,058 ms). On
// this machine running alone: 4,970 ms — not even twice the headroom, and the
// CI runner is slower. Both budgets are now sized by the measured value
// instead of just above it. All wait points in this file have the same shape
// (waiting for the asynchronously drawn engine) and are therefore treated
// alike; no assertion has been changed.
describe("switch: the same prop surface, two engines", () => {
  const props = {
    xml: XML,
    minHeight: 300,
    riskOverlayData: [
      { bpmnElementId: "Task_1", riskCount: 2, highestScore: 12 },
    ],
    callActivityOverlayData: [
      {
        bpmnElementId: "Task_1",
        calledProcessId: "p-2",
        calledProcessName: "Teilprozess",
      },
    ],
    onElementClick: () => undefined,
    onNavigateToProcess: () => undefined,
  };

  it("legacy: instantiates bpmn-js", async () => {
    render(<BpmnViewer {...props} engine="legacy" />);
    await waitFor(() => {
      expect(navigatedViewerCtor).toHaveBeenCalledTimes(1);
    });
    // The arctos moddle extension is still passed along — the round trip of
    // `arctos:grcMetadata` depends on it.
    const options = navigatedViewerCtor.mock.calls[0]?.[0] as {
      moddleExtensions?: Record<string, unknown>;
    };
    expect(options.moddleExtensions?.["arctos"]).toBeDefined();
    expect(document.querySelector('[data-bpmn-engine="arctos"]')).toBeNull();
  });

  it("arctos: draws with @grc/bpmn and does not touch bpmn-js", async () => {
    render(<BpmnViewer {...props} engine="arctos" />);

    // [OP-300] Waited for the drawn elements, not only for the svg: the
    // frame appears first, and on a loaded runner a synchronous look right
    // after it found the svg without its shapes (2026-10-20).
    await waitFor(
      () => {
        const root = document.querySelector('[data-bpmn-engine="arctos"]');
        expect(root?.querySelector("svg")).not.toBeNull();
        // The elements are really drawn, not just the frame.
        expect(
          root?.querySelector('[data-element-id="Task_1"]'),
        ).not.toBeNull();
        expect(
          root?.querySelector('[data-element-id="Start_1"]'),
        ).not.toBeNull();
      },
      { timeout: 30_000 },
    );
    expect(navigatedViewerCtor).not.toHaveBeenCalled();
  }, 180_000);

  it("arctos: provides the text alternative to the image", async () => {
    render(<BpmnViewer {...props} engine="arctos" />);
    await waitFor(
      () => {
        expect(screen.getByText("Antrag pruefen")).toBeDefined();
      },
      { timeout: 30_000 },
    );
  }, 180_000);

  it("both settings accept the same props without a special case", () => {
    expect(viewerEngineFor({ engine: "legacy" })).toBe("legacy");
    expect(viewerEngineFor({ engine: "arctos" })).toBe("arctos");
  });

  it("the editor runs on the in-house engine under both permission states", () => {
    // Read-only as well as editable: the fallback for `readOnly=false` has
    // been dropped since `BpmnCanvas` registers palette, context menu and
    // direct editing in `edit` mode. The switch point only asks the switch.
    expect(editorEngineFor({ engine: "arctos", readOnly: true })).toBe(
      "arctos",
    );
    expect(editorEngineFor({ engine: "arctos", readOnly: false })).toBe(
      "arctos",
    );
    // The switch remains the only condition.
    expect(editorEngineFor({ engine: "legacy", readOnly: true })).toBe(
      "legacy",
    );
    expect(editorEngineFor({ engine: "legacy", readOnly: false })).toBe(
      "legacy",
    );
    // And the mode follows the permission, not the other way round.
    expect(modeFor(true)).toBe("read");
    expect(modeFor(false)).toBe("edit");
  });
});

/**
 * The editing path via the switch point — the fourth embedding.
 *
 * What is tested is what previously justified the fallback to `bpmn-js`:
 * that the surface in `edit` mode actually has a palette, that the command
 * stack is usable, and that `saveXml()` gets both right — unedited it is
 * byte-for-byte identical, edited it comes from the model.
 */
describe("the editing path on the in-house engine", () => {
  const editorProps = {
    initialXml: XML,
    onElementClick: () => undefined,
    onNavigateToProcess: () => undefined,
  };

  it("draws with a palette and does not touch bpmn-js", async () => {
    render(<BpmnEditor {...editorProps} engine="arctos" readOnly={false} />);
    await waitFor(
      () => {
        expect(
          document.querySelector('[data-bpmn-engine="arctos"] svg'),
        ).not.toBeNull();
      },
      { timeout: 30_000 },
    );
    expect(navigatedViewerCtor).not.toHaveBeenCalled();
    // The palette is the reason the fallback existed.
    expect(document.querySelector(".djs-palette")).not.toBeNull();
  }, 180_000);

  it("saveXml returns unedited XML byte for byte and edited XML from the model", async () => {
    const ref = React.createRef<BpmnEditorRef>();
    render(
      <BpmnEditor
        {...editorProps}
        ref={ref}
        engine="arctos"
        readOnly={false}
      />,
    );
    await waitFor(
      () => {
        expect(
          document.querySelector('[data-bpmn-engine="arctos"] svg'),
        ).not.toBeNull();
      },
      { timeout: 30_000 },
    );

    // Z-D: nothing edited, so the input text — character for character.
    expect(await ref.current?.saveXml()).toBe(XML);
    expect(ref.current?.canUndo()).toBe(false);

    const modeler = ref.current?.getModeler() as {
      get: <T>(name: string) => T;
    } | null;
    expect(modeler).not.toBeNull();
    const modeling = modeler?.get<{
      updateProperties: (element: unknown, props: unknown) => void;
    }>("modeling");
    const registry = modeler?.get<{ get: (id: string) => unknown }>(
      "elementRegistry",
    );
    modeling?.updateProperties(registry?.get("Task_1"), {
      name: "Antrag gepruefen",
    });

    const written = await ref.current?.saveXml();
    expect(written).not.toBe(XML);
    expect(written).toContain("Antrag gepruefen");
    // And the command stack really is that of the own engine.
    expect(ref.current?.canUndo()).toBe(true);
    ref.current?.undo();
    expect(ref.current?.canRedo()).toBe(true);
  }, 180_000);
});

/**
 * The GRC decoration in the SVG — the call that `STUFE2-B2-EINBINDUNG.md` §5.1
 * reported as open. Both are tested: that it is drawn, **and** that the HTML
 * badges are then absent (the same statement not twice on the picture).
 */
describe("GRC decoration", () => {
  const data = buildGrcOverlayData({
    computedAt: "2026-09-02T08:00:00.000Z",
    stepRisks: [
      {
        bpmnElementId: "Task_1",
        risks: [{ riskId: "r-1", riskTitle: "Fehlbuchung", riskScore: 16 }],
      },
    ],
    controlCoverage: [
      { bpmnElementId: "Task_1", controlCount: 2, effectiveCount: 1 },
    ],
    steps: [{ id: "s-1", bpmnElementId: "Task_1", lineOfDefense: "second" }],
  });

  it("draws into the SVG and omits the HTML badges", async () => {
    render(
      <BpmnViewer
        xml={XML}
        engine="arctos"
        riskOverlayData={[
          { bpmnElementId: "Task_1", riskCount: 1, highestScore: 16 },
        ]}
        grcOverlayData={data}
      />,
    );

    await waitFor(
      () => {
        expect(document.querySelector("[data-grc]")).not.toBeNull();
      },
      { timeout: 30_000 },
    );
    // The HTML badge channel stays silent as long as the decoration draws.
    expect(document.querySelector(".djs-overlay")).toBeNull();
  }, 180_000);

  it("does not draw without a record and leaves the badges running as before", async () => {
    render(
      <BpmnViewer
        xml={XML}
        engine="arctos"
        riskOverlayData={[
          { bpmnElementId: "Task_1", riskCount: 1, highestScore: 16 },
        ]}
      />,
    );

    await waitFor(
      () => {
        expect(document.querySelector(".djs-overlay")).not.toBeNull();
      },
      { timeout: 30_000 },
    );
    expect(document.querySelector("[data-grc]")).toBeNull();
  }, 180_000);
});

describe("bridge from the API routes to the GRC contract", () => {
  const built = buildGrcOverlayData({
    computedAt: "2026-09-02T08:00:00.000Z",
    stepRisks: [
      {
        bpmnElementId: "Task_1",
        risks: [
          { riskId: "r-1", riskTitle: "Fehlbuchung", riskScore: 12 },
          { riskId: "r-2", riskTitle: "Verzug", riskScore: 4 },
        ],
      },
      { bpmnElementId: null, risks: [{ riskId: "r-3" }] },
    ],
    controlCoverage: [
      { bpmnElementId: "Task_1", controlCount: 3, effectiveCount: 2 },
      { bpmnElementId: "Task_2", controlCount: 0, effectiveCount: 0 },
    ],
    steps: [
      { id: "s-1", bpmnElementId: "Task_1", lineOfDefense: "second" },
      { id: "s-2", bpmnElementId: "Task_2", lineOfDefense: "unsinn" },
    ],
    findings: [
      {
        id: "f-1",
        title: "Kontrolle nicht belegt",
        severity: "critical",
        status: "open",
        process_step_id: "s-1",
      },
      {
        id: "f-2",
        title: "Erledigt",
        severity: "low",
        status: "remediated",
        process_step_id: "s-1",
      },
      { id: "f-3", title: "Ohne Schritt", severity: "high", status: "open" },
    ],
    callLinks: [
      {
        bpmnElementId: "Task_2",
        calledProcessId: "p-9",
        calledProcessName: "Freigabe",
      },
    ],
  });

  it("carries the reference time — a required field of the contract", () => {
    expect(built.computedAt).toBe("2026-09-02T08:00:00.000Z");
  });

  it("maps risks to the net score and omits ids without an element", () => {
    const task1 = built.elements["Task_1"];
    expect(task1?.risks?.map((r) => r.id)).toEqual(["r-1", "r-2"]);
    expect(task1?.risks?.[0]?.residualScore).toBe(12);
    // No gross (inherent) score guessed where none is supplied.
    expect(task1?.risks?.[0]?.inherentScore).toBeUndefined();
  });

  it("turns counts into controls with a recognisable placeholder id", () => {
    const controls = built.elements["Task_1"]?.controls ?? [];
    expect(controls).toHaveLength(3);
    expect(
      controls.filter((c) => c.effectiveness === "effective"),
    ).toHaveLength(2);
    expect(controls.every((c) => c.id.startsWith("coverage:"))).toBe(true);
    // No invented title.
    expect(controls.every((c) => c.title === "")).toBe(true);
    // An element without controls does not get an empty field slipped in.
    expect(built.elements["Task_2"]?.controls).toBeUndefined();
  });

  it("attaches findings to the right element via process_step_id", () => {
    const findings = built.elements["Task_1"]?.findings ?? [];
    expect(findings.map((f) => f.id)).toEqual(["f-1", "f-2"]);
    expect(findings[0]?.status).toBe("open");
    expect(findings[1]?.status).toBe("closed");
    expect(findings[0]?.dueAt).toBeUndefined();
  });

  it("accepts only valid line-of-defense values", () => {
    expect(built.elements["Task_1"]?.lineOfDefense).toBe("second");
    expect(built.elements["Task_2"]?.lineOfDefense).toBeUndefined();
  });

  it("links the call activity, but without an invented roll-up", () => {
    expect(built.elements["Task_2"]?.calledProcess?.processId).toBe("p-9");
    expect(built.elements["Task_2"]?.calledProcess?.rollup).toBeUndefined();
  });

  it("returns empty instead of guessing where no data exists today", () => {
    expect(built.lanes).toBeUndefined();
    expect(built.edges).toBeUndefined();
    expect(built.diagram).toBeUndefined();
    expect(built.elements["Task_1"]?.ropa).toBeUndefined();
    expect(built.elements["Task_1"]?.bia).toBeUndefined();
    expect(built.elements["Task_1"]?.conformance).toBeUndefined();
    expect(built.elements["Task_1"]?.stepKey).toBeUndefined();
    // And the need is recorded as data, not only as a comment.
    expect(BRIDGE_LIMITS.length).toBeGreaterThan(3);
    expect(BRIDGE_LIMITS.every((entry) => entry.reason.length > 20)).toBe(true);
  });
});

/**
 * [ARCTOS-FULL-2026-08-31 · OP-160] Guard over the **one** list.
 *
 * The finding was not that a list was incomplete, but that there were two
 * and the older one had no guard
 * (`OFFENE-PUNKTE-REGISTER.md` B.1). These assertions close both gaps: the
 * bridge passes the authoritative list through instead of keeping its own,
 * and neither of the two lists may claim a schema gap that no longer
 * exists.
 */
describe("OP-160 — there is only one MISSING_TODAY left", () => {
  it("passes the list from lib/grc-overlay.ts through instead of keeping a second one", () => {
    expect(BRIDGE_MISSING_TODAY).toBe(MISSING_TODAY);
  });

  it("claims no table and no column that has existed since 0444–0454", () => {
    // Verbatim the eight claims of the old bridge list. Each was false at the
    // time of the measurement; none may come back — not even into the
    // authoritative list.
    const refuted = [
      "process_lane",
      "sod_rule",
      "process_step_raci",
      "process_step_ropa",
      "process_step_bia",
      "process_step_document",
      "process_event_activity_map",
      "step_key",
      "due_at",
    ];
    for (const list of [MISSING_TODAY, BRIDGE_LIMITS]) {
      for (const entry of list) {
        for (const table of refuted) {
          const claimsMissing = new RegExp(
            `${table}[^.]{0,40}(is missing|does not exist|there (is|are) no)`,
            "i",
          );
          expect(
            claimsMissing.test(entry.reason),
            `"${entry.field}" claims ${table} is missing — the migration exists`,
          ).toBe(false);
        }
      }
    }
  });

  it("names only route reasons in BRIDGE_LIMITS, no schema reasons", () => {
    // The difference between the two lists is the kind of statement. If it
    // blurs, the duplicate arises all over again.
    for (const entry of BRIDGE_LIMITS) {
      expect(
        /route|GET |endpoint|returns/i.test(entry.reason),
        `"${entry.field}" does not reason from what a route returns`,
      ).toBe(true);
    }
  });
});
