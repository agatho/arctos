// @vitest-environment jsdom
//
// [ARCTOS-FULL-2026-08-31 · OP-018, OP-026, OP-028, OP-029]
//
// Four points that all have the same shape: `packages/bpmn` could do it, and
// `apps/web` did not let it through.
//
//  - OP-028: `chrome: "full"` was built in `editorModulesFor`/`editorChromeModule`,
//    but `arctos-bpmn-canvas.tsx` hard-coded
//    `chrome: mode === "edit" ? "full" : "minimal"` — every reading surface
//    got `minimal`, including those whose `read` follows from a missing right.
//  - OP-029: the build effect depended on `[xml, mode]`; a mode switch threw
//    away view, selection and plane.
//  - OP-018: since this wave `BpmnCanvas` can show any `BPMNPlane`; the
//    surface needed the breadcrumb for it.
//  - OP-026: two reading embeddings without a GRC view selector.
//
// `@grc/bpmn` is **not** mocked — the assertions should depend on the real
// build, not on a dummy that confirms everything.

import React from "react";
import { render, screen, waitFor, cleanup, act } from "@testing-library/react";
import { beforeAll, afterEach, describe, expect, it, vi } from "vitest";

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

class FakeBpmnInstance {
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

import {
  ArctosBpmnCanvas,
  defaultChromeFor,
} from "@/components/bpmn/arctos-bpmn-canvas";
import { BpmnGrcViewer, BpmnViewer } from "@/components/bpmn/bpmn-viewer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

installSvgPolyfills();

// [OP-245] `BpmnGrcViewer` now fetches overlay and preference via
// `useQuery`; in the tree the provider sits in the root layout, here the
// test provides it itself.
function withQuery(children: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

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
  vi.unstubAllGlobals();
});

/** A flat diagram with exactly one plane. */
const FLAT = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
  xmlns:di="http://www.omg.org/spec/DD/20100524/DI"
  id="Definitions_F" targetNamespace="http://arctos.test">
  <bpmn:process id="Process_F" isExecutable="false">
    <bpmn:startEvent id="Start_F" name="Start" />
    <bpmn:task id="Task_F" name="Antrag pruefen" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_F">
    <bpmndi:BPMNPlane id="Plane_F" bpmnElement="Process_F">
      <bpmndi:BPMNShape id="Start_F_di" bpmnElement="Start_F">
        <dc:Bounds x="120" y="100" width="36" height="36" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_F_di" bpmnElement="Task_F">
        <dc:Bounds x="220" y="78" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

/** Two planes: the process and the collapsed subprocess `Sub_1`. */
const NESTED = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
  xmlns:di="http://www.omg.org/spec/DD/20100524/DI"
  id="Definitions_N" targetNamespace="http://arctos.test">
  <bpmn:process id="Process_N" isExecutable="false">
    <bpmn:startEvent id="Start_N" name="Antrag eingegangen" />
    <bpmn:subProcess id="Sub_1" name="Pruefung">
      <bpmn:startEvent id="Sub_Start" name="Beginn der Pruefung" />
      <bpmn:task id="Sub_Task" name="Unterlagen sichten" />
    </bpmn:subProcess>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_N">
    <bpmndi:BPMNPlane id="Plane_N" bpmnElement="Process_N">
      <bpmndi:BPMNShape id="Start_N_di" bpmnElement="Start_N">
        <dc:Bounds x="120" y="100" width="36" height="36" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Sub_1_di" bpmnElement="Sub_1" isExpanded="false">
        <dc:Bounds x="220" y="78" width="120" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
  <bpmndi:BPMNDiagram id="Diagram_Sub_1">
    <bpmndi:BPMNPlane id="Plane_Sub_1" bpmnElement="Sub_1">
      <bpmndi:BPMNShape id="Sub_Start_di" bpmnElement="Sub_Start">
        <dc:Bounds x="120" y="100" width="36" height="36" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Sub_Task_di" bpmnElement="Sub_Task">
        <dc:Bounds x="220" y="78" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

/**
 * [OP-300] The waits in this file are generous on purpose.
 *
 * They wait for an asynchronous mount; they are not performance assertions. A
 * `waitFor` returns as soon as its condition holds, so a fast machine never
 * pays the larger number -- only a run that would otherwise have failed for
 * being slow does.
 *
 * The previous 10 s mount wait and 20 s test budgets were tuned on a
 * GitHub-hosted runner. On the self-hosted runner -- a workstation also
 * running Docker, two databases and an agent session -- the first test here
 * failed on 2026-10-09 with `expected null not to be null` while the
 * component still showed its `bpmn.a11y.loading` spinner, and in the same run
 * a sibling test in `bpmn-engine-switch.test.tsx` needed 11.5 s just to draw.
 * The mount wait is now 30 s and every test budget 60 s.
 */
const root = (): HTMLElement | null =>
  document.querySelector('[data-bpmn-engine="arctos"]');

async function drawn(): Promise<HTMLElement> {
  await waitFor(
    () => {
      expect(root()?.querySelector("svg")).not.toBeNull();
    },
    { timeout: 30_000 },
  );
  return root() as HTMLElement;
}

describe("OP-028 — chrome full in read mode", () => {
  it("shows the palette disabled and with a reason when read follows from a missing permission", async () => {
    render(<ArctosBpmnCanvas xml={FLAT} mode="read" chrome="full" />);
    const node = await drawn();

    // [OP-300] The palette mounts after the first svg, so it is waited for
    // itself: on a loaded runner a single synchronous look right after
    // drawn() found the svg and no palette yet (2026-10-20, twice).
    await waitFor(
      () => {
        expect(
          node.querySelector(".djs-palette"),
          "no palette in read mode with chrome=full",
        ).not.toBeNull();
      },
      { timeout: 30_000 },
    );
    const palette = node.querySelector(".djs-palette");

    const buttons = Array.from(
      palette?.querySelectorAll<HTMLElement>("button.entry") ?? [],
    );
    expect(buttons.length).toBeGreaterThan(0);
    // `aria-disabled`, not `disabled`: a `disabled` button drops out of focus
    // and announcement — then a keyboard user never learns that the function
    // exists and why it is not available right now. That is exactly what
    // `full` is meant to prevent.
    for (const button of buttons) {
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(button.hasAttribute("disabled")).toBe(false);
    }
    // And the reason is on the button, not only in the code.
    expect(
      buttons.some((b) =>
        (b.getAttribute("aria-label") ?? "").includes("chrome.disabledReason"),
      ),
      "no button names the reason",
    ).toBe(true);
  }, 180_000);

  it("omits it when read follows from the context", async () => {
    render(<ArctosBpmnCanvas xml={FLAT} mode="read" chrome="minimal" />);
    const node = await drawn();
    expect(node.querySelector(".djs-palette")).toBeNull();
  }, 180_000);

  it("sets the default to full — the origin of read decides, not the mode", () => {
    expect(defaultChromeFor("read")).toBe("full");
    expect(defaultChromeFor("edit")).toBe("full");
  });

  it("BpmnViewer picks minimal because its read comes from the context", async () => {
    render(<BpmnViewer xml={FLAT} engine="arctos" />);
    const node = await drawn();
    expect(node.querySelector(".djs-palette")).toBeNull();
  }, 180_000);
});

describe("OP-018 — the plane breadcrumb", () => {
  it("appears only with more than one BPMNPlane", async () => {
    render(<ArctosBpmnCanvas xml={FLAT} mode="read" />);
    await drawn();
    expect(screen.queryByLabelText("bpmn.plane.breadcrumb")).toBeNull();
    cleanup();

    render(<ArctosBpmnCanvas xml={NESTED} mode="read" />);
    await drawn();
    const nav = await waitFor(() =>
      screen.getByLabelText("bpmn.plane.breadcrumb"),
    );
    expect(nav.textContent).toContain("Process_N");
  }, 180_000);

  it("leads into the sub-plane after the drill-down and back again", async () => {
    render(<ArctosBpmnCanvas xml={NESTED} mode="read" />);
    const node = await drawn();

    // The surface initially shows plane 1.
    expect(node.querySelector('[data-element-id="Sub_1"]')).not.toBeNull();
    expect(node.querySelector('[data-element-id="Sub_Task"]')).toBeNull();

    // Drill down with the `o` key after the focus has been set with an arrow
    // key — both without a mouse.
    const surface = node.querySelector<HTMLElement>(
      "[role='application']",
    ) as HTMLElement;
    const press = (key: string, shift = false): void => {
      act(() => {
        surface.dispatchEvent(
          new KeyboardEvent("keydown", { key, shiftKey: shift, bubbles: true }),
        );
      });
    };
    press("ArrowRight");
    press("ArrowRight");
    press("o");

    await waitFor(() => {
      expect(node.querySelector('[data-element-id="Sub_Task"]')).not.toBeNull();
    });
    expect(node.querySelector('[data-element-id="Start_N"]')).toBeNull();

    // The breadcrumb now shows two levels, and the upper one is a button.
    const nav = screen.getByLabelText("bpmn.plane.breadcrumb");
    expect(nav.textContent).toContain("Pruefung");
    const back = nav.querySelector("button");
    expect(back, "the upper plane cannot be selected").not.toBeNull();

    press("O", true);
    await waitFor(() => {
      expect(node.querySelector('[data-element-id="Start_N"]')).not.toBeNull();
    });
  }, 180_000);
});

describe("OP-029 — mode switch at runtime", () => {
  it("keeps view, selection and plane across the switch read → edit", async () => {
    const { rerender } = render(<ArctosBpmnCanvas xml={NESTED} mode="read" />);
    const node = await drawn();

    // Establish a working state: open the sub-plane, zoom in,
    // select something.
    const surface = node.querySelector<HTMLElement>(
      "[role='application']",
    ) as HTMLElement;
    const press = (key: string, shift = false): void => {
      act(() => {
        surface.dispatchEvent(
          new KeyboardEvent("keydown", { key, shiftKey: shift, bubbles: true }),
        );
      });
    };
    press("ArrowRight");
    press("ArrowRight");
    press("o");
    await waitFor(() => {
      expect(node.querySelector('[data-element-id="Sub_Task"]')).not.toBeNull();
    });

    rerender(<ArctosBpmnCanvas xml={NESTED} mode="edit" />);

    // After the switch the surface is rebuilt — but on the **same** plane.
    // Before this wave it was back on plane 1, and the user had to look for
    // their subprocess again.
    await waitFor(
      () => {
        const now = root();
        expect(now?.querySelector("svg")).not.toBeNull();
        expect(
          now?.querySelector('[data-element-id="Sub_Task"]'),
          "the mode switch discarded the plane",
        ).not.toBeNull();
      },
      { timeout: 30_000 },
    );
  }, 180_000);

  it("restores nothing when the diagram changes", async () => {
    // A remembered state belongs to **one** document. Applying it to another
    // one showed a viewbox on an empty area.
    const { rerender } = render(<ArctosBpmnCanvas xml={NESTED} mode="read" />);
    await drawn();
    rerender(<ArctosBpmnCanvas xml={FLAT} mode="edit" />);
    await waitFor(
      () => {
        expect(
          root()?.querySelector('[data-element-id="Task_F"]'),
        ).not.toBeNull();
      },
      { timeout: 30_000 },
    );
  }, 180_000);
});

describe("OP-026 — GRC view selection on read-only surfaces", () => {
  it("shows the view selection as soon as a process id is present", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { computedAt: "2026-09-02T08:00:00.000Z" } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      withQuery(<BpmnGrcViewer xml={FLAT} processId="p-1" engine="arctos" />),
    );
    await drawn();

    const select = screen.getByLabelText("bpmn.grcView.label");
    expect(select).toBeDefined();
    // Default "off": without a selection the OVERLAY endpoint is not even
    // queried — the 23 queries do not run.
    expect((select as HTMLSelectElement).value).toBe("");
    const overlayCalls = () =>
      fetchMock.mock.calls.filter(
        (call) =>
          String(call[0]).includes("/diagram-overlay") &&
          !String(call[0]).includes("/preference"),
      );
    expect(overlayCalls()).toHaveLength(0);
    // [ARCTOS-FULL-2026-08-31 · OP-003] The PREFERENCE is indeed fetched,
    // and immediately: without it the surface could not restore the most
    // recently selected view. One row, one index — that is the price for
    // the selection surviving a page change.
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some((call) =>
          String(call[0]).includes("/diagram-overlay/preference"),
        ),
      ).toBe(true);
    });
  }, 180_000);

  it("omits it where there is no process to ask", async () => {
    render(withQuery(<BpmnGrcViewer xml={FLAT} engine="arctos" />));
    await drawn();
    expect(screen.queryByLabelText("bpmn.grcView.label")).toBeNull();
  }, 180_000);

  it("queries the endpoint only once a view is chosen", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { computedAt: "2026-09-02T08:00:00.000Z" } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      withQuery(
        <BpmnGrcViewer
          xml={FLAT}
          processId="p-1"
          versionId="v-3"
          engine="arctos"
        />,
      ),
    );
    await drawn();

    const select = screen.getByLabelText(
      "bpmn.grcView.label",
    ) as HTMLSelectElement;
    await act(async () => {
      select.value = "risk-control";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });

    // The overlay call, not the preference call: since OP-003 the view
    // selector fetches its stored selection when it is built, and that call
    // comes before the selection in the call list.
    const overlayCall = () =>
      fetchMock.mock.calls.find(
        (call) =>
          String(call[0]).includes("/diagram-overlay") &&
          !String(call[0]).includes("/preference"),
      );
    await waitFor(() => {
      expect(overlayCall()).toBeDefined();
    });
    // The version is passed along — otherwise today's state would lie over
    // an old version.
    expect(String(overlayCall()?.[0])).toContain("version=v-3");
  }, 180_000);
});
