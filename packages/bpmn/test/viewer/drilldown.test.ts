/// <reference lib="dom" />

/**
 * [ARCTOS-FULL-2026-08-31 · OP-018] Drill-down into subprocesses.
 *
 * **The finding, re-measured.** `test/corpus/synth-nested-subprocesses.bpmn`
 * carries two `BPMNPlane`s. Before this work every surface drew level 1
 * (3 shapes, 2 edges); the 4 shapes and 3 edges of the second level were not
 * reachable by any control — `buildScene` could draw them (the
 * `diagramIndex` parameter has been there since the spike), but nobody called
 * it with anything other than the implicit `0`.
 *
 * This test pins down both: that the level is reachable, **and** that the
 * control for it works without a mouse.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import {
  planeIndexFor,
  planeLabel,
  planePath,
  planesOf,
} from "../../src/draw/planes";
import type { ModdleElement } from "../../src/draw/types";
import { importXml } from "../../src/model/index";
import { BpmnCanvas } from "../../src/viewer/BpmnCanvas";
import { installSvgPolyfills } from "../draw/helpers/jsdom-svg";

installSvgPolyfills();

const NESTED = join(
  process.cwd(),
  "test/corpus/synth-nested-subprocesses.bpmn",
);
const FLAT = join(process.cwd(), "test/corpus/repo-prd-procurement.bpmn");

let nestedXml: string;
let flatXml: string;

beforeAll(() => {
  nestedXml = readFileSync(NESTED, "utf8");
  flatXml = readFileSync(FLAT, "utf8");
});

async function load(xml: string): Promise<ModdleElement> {
  const { definitions } = await importXml(xml);
  return definitions as unknown as ModdleElement;
}

function openCanvas(mode: "read" | "edit"): {
  canvas: BpmnCanvas;
  container: HTMLElement;
} {
  const container = document.createElement("div");
  container.style.width = "1200px";
  container.style.height = "800px";
  document.body.appendChild(container);
  const canvas = new BpmnCanvas({
    container,
    mode,
    importXml: importXml as never,
  });
  return { canvas, container };
}

describe("planes of a document (planes.ts)", () => {
  it("finds both planes and assigns the lower one to its subprocess", async () => {
    const definitions = await load(nestedXml);
    const planes = planesOf(definitions);

    expect(planes).toHaveLength(2);
    expect(planes[0]?.rootId).toBe("Process_Nested");
    expect(planes[0]?.parentIndex).toBeUndefined();
    // The second level belongs to `Sub_L1` — and `Sub_L1` is a shape on
    // level 0. Exactly this link makes the breadcrumb possible.
    expect(planes[1]?.rootId).toBe("Sub_L1");
    expect(planes[1]?.parentIndex).toBe(0);
    expect(planeLabel(planes[1]!)).toBe("Ebene 1");
  });

  it("gives every plane the index buildScene expects", async () => {
    const definitions = await load(nestedXml);
    expect(planeIndexFor(definitions, "Sub_L1")).toBe(1);
    // A collapsed subprocess **without** its own level is the normal case:
    // Sub_L2, Sub_L3 and Sub_AdHoc have none. There must be no drill-down for
    // them, and `planeIndexFor` says so.
    expect(planeIndexFor(definitions, "Sub_L2")).toBeUndefined();
    expect(planeIndexFor(definitions, "N_Start")).toBeUndefined();
  });

  it("builds the breadcrumb from top to bottom", async () => {
    const definitions = await load(nestedXml);
    const path = planePath(definitions, 1);
    expect(path.map((plane) => plane.rootId)).toEqual([
      "Process_Nested",
      "Sub_L1",
    ]);
  });

  it("has exactly one plane without an exit for a flat document", async () => {
    const definitions = await load(flatXml);
    const planes = planesOf(definitions);
    expect(planes).toHaveLength(1);
    expect(planePath(definitions, 0)).toHaveLength(1);
  });
});

describe("drill-down on the read-only surface", () => {
  it("draws the elements of the second plane after the drill-down", async () => {
    const { canvas } = openCanvas("read");
    const first = await canvas.importXml(nestedXml);

    // The measured starting state: level 1, five drawn elements.
    expect(canvas.getPlaneIndex()).toBe(0);
    expect(first.elementCount).toBe(5);
    expect(canvas.canDrillDown("Sub_L1")).toBe(true);
    expect(canvas.canDrillDown("Sub_L2")).toBe(false);

    expect(canvas.drillDown("Sub_L1")).toBe(true);
    expect(canvas.getPlaneIndex()).toBe(1);

    const scene = canvas.getScene();
    expect(scene?.shapes.map((shape) => shape.id).sort()).toEqual([
      "L1_End",
      "L1_Start",
      "Sub_AdHoc",
      "Sub_L2",
    ]);
    expect(scene?.connections.map((edge) => edge.id).sort()).toEqual([
      "L1_F1",
      "L1_F2",
      "L1_F3",
    ]);
    canvas.destroy();
  });

  it("keeps a breadcrumb and finds the way back", async () => {
    const { canvas } = openCanvas("read");
    await canvas.importXml(nestedXml);
    canvas.drillDown("Sub_L1");

    expect(canvas.getPlanePath().map((plane) => plane.rootId)).toEqual([
      "Process_Nested",
      "Sub_L1",
    ]);
    expect(canvas.currentPlaneLabel()).toBe("Ebene 1");
    expect(canvas.canDrillUp()).toBe(true);

    expect(canvas.drillUp()).toBe(true);
    expect(canvas.getPlaneIndex()).toBe(0);
    expect(canvas.canDrillUp()).toBe(false);
    expect(canvas.drillUp()).toBe(false);
    canvas.destroy();
  });

  it("keeps guarantee Z-D across the plane switch", async () => {
    // Switching levels is **not** an edit. Whoever only looks inside and saves
    // again must get back byte for byte the same text — otherwise merely
    // viewing a sub-level would create a new version.
    const { canvas } = openCanvas("read");
    await canvas.importXml(nestedXml);
    canvas.drillDown("Sub_L1");
    await expect(canvas.exportXml()).resolves.toBe(nestedXml);
    canvas.drillUp();
    await expect(canvas.exportXml()).resolves.toBe(nestedXml);
    canvas.destroy();
  });

  it("describes the new plane after the switch, not the old one", async () => {
    const { canvas } = openCanvas("read");
    await canvas.importXml(nestedXml);
    const before = canvas.getTextAlternative();
    canvas.drillDown("Sub_L1");
    const after = canvas.getTextAlternative();

    expect(before.rows.map((row) => row.id)).toContain("N_Start");
    expect(after.rows.map((row) => row.id)).toContain("L1_Start");
    expect(after.rows.map((row) => row.id)).not.toContain("N_Start");
    canvas.destroy();
  });

  it("leaves an unknown or identical index untouched", async () => {
    const { canvas } = openCanvas("read");
    await canvas.importXml(nestedXml);
    expect(canvas.showPlane(0)).toBe(false);
    expect(canvas.showPlane(7)).toBe(false);
    expect(canvas.getPlaneIndex()).toBe(0);
    canvas.destroy();
  });
});

describe("drill-down without a mouse", () => {
  /**
   * The proof the way of working demands: **one** control function, executed
   * exclusively via the keyboard, with announcement.
   */
  it("opens and leaves the plane with `o` and `Shift+O`", async () => {
    const { canvas, container } = openCanvas("read");
    await canvas.importXml(nestedXml);

    const live = (): string =>
      container.querySelector(".arctos-bpmn-live")?.textContent ?? "";

    // Bring focus to `Sub_L1` via the keyboard — not set it via the API.
    const press = (key: string, shift = false): void => {
      container.dispatchEvent(
        new window.KeyboardEvent("keydown", {
          key,
          shiftKey: shift,
          bubbles: true,
        }),
      );
    };
    press("ArrowRight"); // first element
    for (let i = 0; i < 8 && !live().includes("Ebene 1"); i += 1) {
      press("ArrowRight");
    }
    expect(live()).toContain("Ebene 1");

    press("o");
    expect(canvas.getPlaneIndex()).toBe(1);
    expect(live()).toContain("Level Ebene 1");
    expect(live()).toContain("7 elements");
    expect(live()).toContain("Shift and O");

    press("O", true);
    expect(canvas.getPlaneIndex()).toBe(0);
    canvas.destroy();
  });

  it("announces when the element has no plane of its own", async () => {
    const { canvas, container } = openCanvas("read");
    await canvas.importXml(flatXml);
    const live = (): string =>
      container.querySelector(".arctos-bpmn-live")?.textContent ?? "";

    container.dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    container.dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "o", bubbles: true }),
    );
    expect(live()).toContain("has no level of its own");
    expect(canvas.getPlaneIndex()).toBe(0);
    canvas.destroy();
  });

  it("announces when there is no parent plane", async () => {
    const { canvas, container } = openCanvas("read");
    await canvas.importXml(flatXml);
    container.dispatchEvent(
      new window.KeyboardEvent("keydown", {
        key: "O",
        shiftKey: true,
        bubbles: true,
      }),
    );
    expect(
      container.querySelector(".arctos-bpmn-live")?.textContent ?? "",
    ).toContain("already the top level");
    canvas.destroy();
  });

  it("passes the host translation through to the plane announcement", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const canvas = new BpmnCanvas({
      container,
      mode: "read",
      importXml: importXml as never,
      translate: (key, params) =>
        key === "viewer.canvas.planeChanged.other"
          ? `host:${String(params?.["plane"])}:${String(params?.["n"])}`
          : undefined,
    });
    await canvas.importXml(nestedXml);
    expect(canvas.showPlane(1)).toBe(true);
    expect(
      container.querySelector(".arctos-bpmn-live")?.textContent ?? "",
    ).toBe("host:Ebene 1:7");
    canvas.destroy();
  });
});

describe("drill-down in edit mode", () => {
  it("makes the elements of the second plane editable", async () => {
    const { canvas } = openCanvas("edit");
    await canvas.importXml(nestedXml);

    const registry = canvas.get<{
      getAll: () => Array<{ id?: string }>;
      get: (id: string) => unknown;
    }>("elementRegistry");
    expect(registry.get("L1_Start")).toBeUndefined();

    expect(canvas.drillDown("Sub_L1")).toBe(true);
    // Now the children of the sub-level exist as real elements — that is the
    // difference between "visible" and "editable".
    expect(registry.get("L1_Start")).toBeDefined();
    expect(registry.get("N_Start")).toBeUndefined();
    canvas.destroy();
  });

  it("keeps edits of the other plane in the model", async () => {
    // Switching levels rebuilds the element objects. The truth lives in the
    // moddle tree, and that is not touched in the process — this test pins
    // exactly that down, because it is the condition for drill-down and
    // saving not excluding each other.
    const { canvas } = openCanvas("edit");
    await canvas.importXml(nestedXml);

    const registry = canvas.get<{ get: (id: string) => unknown }>(
      "elementRegistry",
    );
    const modeling = canvas.get<{
      updateProperties: (
        element: unknown,
        props: Record<string, unknown>,
      ) => void;
    }>("modeling");
    modeling.updateProperties(registry.get("N_Start"), {
      name: "Umbenannt auf Ebene 1",
    });

    canvas.drillDown("Sub_L1");
    canvas.drillUp();

    const xml = await canvas.exportXml();
    expect(xml).toContain("Umbenannt auf Ebene 1");
    canvas.destroy();
  });
});
