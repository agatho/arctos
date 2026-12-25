/// <reference lib="dom" />

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { importXml } from "../../src/model/index";
import { BpmnCanvas } from "../../src/viewer/BpmnCanvas";
import { modulesFor } from "../../src/viewer/modules";
import { installSvgPolyfills } from "./helpers/jsdom-svg";

/**
 * The viewer as a whole: bootstrap, import, canvas, selection, overlays,
 * cleanup. Runs in jsdom with the SVG polyfills from `helpers/jsdom-svg.ts`.
 *
 * The tests live under `test/draw/`, because this work strand only has file
 * ownership there; in substance they belong to `src/viewer`.
 */

const here = dirname(fileURLToPath(import.meta.url));
const CORPUS = join(here, "..", "corpus");

function corpus(name: string): string {
  return readFileSync(join(CORPUS, `${name}.bpmn`), "utf8");
}

let container: HTMLElement;

beforeAll(() => {
  installSvgPolyfills();
});

beforeEach(() => {
  document.body.replaceChildren();
  container = document.createElement("div");
  container.style.width = "1200px";
  container.style.height = "800px";
  document.body.appendChild(container);
});

describe("mode instead of a second implementation", () => {
  it("read and review load the same module list", () => {
    expect(modulesFor("read")).toEqual(modulesFor("review"));
  });

  it("edit loads additional modules", () => {
    expect(modulesFor("edit").length).toBeGreaterThan(
      modulesFor("read").length,
    );
  });

  it("edit mode brings the BPMN services, read mode does not", () => {
    const editor = new BpmnCanvas({ container, mode: "edit" });
    for (const service of [
      "bpmnRules",
      "bpmnUpdater",
      "bpmnFactory",
      "bpmnImporter",
      "modeling",
      "commandStack",
      "paletteProvider",
      "contextPadProvider",
      "labelEditing",
    ]) {
      expect(editor.get(service), service).toBeTruthy();
    }
    expect(editor.editable).toBe(true);
    editor.destroy();

    const reader = new BpmnCanvas({ container, mode: "read" });
    expect(reader.editable).toBe(false);
    // Not "forbidden" but **not registered** — that is the whole difference
    // between the modes.
    expect(() => reader.get("modeling")).toThrow();
    expect(() => reader.get("paletteProvider")).toThrow();
    expect(reader.canUndo()).toBe(false);
    reader.destroy();
  });
});

describe("BpmnCanvas (read path)", () => {
  it("imports XML and creates a graphic for every element", async () => {
    const canvas = new BpmnCanvas({ container, importXml });
    const result = await canvas.importXml(corpus("repo-seed-risk-management"));

    expect(result.elementCount).toBeGreaterThan(3);
    const graphics = container.querySelectorAll(
      "g.djs-element[data-element-id]",
    );
    expect(graphics.length).toBeGreaterThanOrEqual(result.elementCount);
    canvas.destroy();
  });

  it("provides the five diagram-js services used today", async () => {
    const canvas = new BpmnCanvas({ container, importXml });
    await canvas.importXml(corpus("repo-prd-sales-with-gateway"));

    for (const service of [
      "canvas",
      "elementRegistry",
      "eventBus",
      "overlays",
      "selection",
    ]) {
      expect(canvas.get(service), service).toBeTruthy();
    }
    canvas.destroy();
  });

  it("overlays can be attached and removed as today", async () => {
    const canvas = new BpmnCanvas({ container, importXml });
    const result = await canvas.importXml(
      corpus("repo-prd-sales-with-gateway"),
    );
    const task = result.scene.shapes.find((shape) =>
      shape.type.includes("Task"),
    );
    expect(task).toBeDefined();

    const overlays = canvas.get<{
      add: (id: string, type: string, options: unknown) => string;
      remove: (filter: unknown) => void;
      get: (filter: unknown) => unknown[];
    }>("overlays");

    const badge = document.createElement("div");
    badge.textContent = "3 Risiken";
    overlays.add(task?.id ?? "", "risk-badge", {
      position: { top: -14, right: 8 },
      html: badge,
    });
    expect(overlays.get({ type: "risk-badge" })).toHaveLength(1);

    overlays.remove({ type: "risk-badge" });
    expect(overlays.get({ type: "risk-badge" })).toHaveLength(0);
    canvas.destroy();
  });

  it("selection sets the diagram-js marker", async () => {
    const canvas = new BpmnCanvas({ container, importXml });
    const result = await canvas.importXml(
      corpus("repo-prd-sales-with-gateway"),
    );
    const first = result.scene.shapes[0];
    expect(first).toBeDefined();

    canvas.select(first?.id ?? null);
    const selection = canvas.get<{ get: () => Array<{ id: string }> }>(
      "selection",
    );
    expect(selection.get().map((element) => element.id)).toEqual([first?.id]);
    canvas.destroy();
  });

  it("zoom and pan are operable", async () => {
    const canvas = new BpmnCanvas({ container, importXml });
    await canvas.importXml(corpus("repo-prd-sales-with-gateway"));

    canvas.zoom(1.5);
    expect(canvas.zoom()).toBeCloseTo(1.5, 5);
    expect(() => {
      canvas.scroll({ dx: 40, dy: -20 });
    }).not.toThrow();
    canvas.destroy();
  });

  it("auto-fit computes a zoom level without failing", async () => {
    const canvas = new BpmnCanvas({ container, importXml });
    await canvas.importXml(corpus("synth-large-flat-process"));

    canvas.fitViewport();
    expect(Number.isFinite(canvas.zoom())).toBe(true);
    expect(canvas.zoom()).toBeGreaterThan(0);
    canvas.destroy();
  });

  it("a second import replaces the content instead of adding to it", async () => {
    const canvas = new BpmnCanvas({ container, importXml });
    const first = await canvas.importXml(corpus("repo-prd-sales-with-gateway"));
    const second = await canvas.importXml(corpus("repo-seed-customer-service"));

    const ids = Array.from(container.querySelectorAll("[data-element-id]")).map(
      (node) => node.getAttribute("data-element-id"),
    );
    for (const shape of first.scene.shapes) {
      expect(ids).not.toContain(shape.id);
    }
    expect(ids).toContain(second.scene.shapes[0]?.id);
    canvas.destroy();
  });

  it("destroy cleans up DOM, ARIA attributes and live region", async () => {
    const canvas = new BpmnCanvas({ container, importXml });
    await canvas.importXml(corpus("repo-prd-sales-with-gateway"));
    expect(container.querySelector(".arctos-bpmn-live")).not.toBeNull();

    canvas.destroy();
    expect(container.childElementCount).toBe(0);
    expect(container.getAttribute("role")).toBeNull();
    expect(container.getAttribute("tabindex")).toBeNull();
    expect(() => {
      canvas.destroy();
    }).not.toThrow();
  });

  it("exports a standalone SVG with title and description", async () => {
    const canvas = new BpmnCanvas({ container, importXml });
    await canvas.importXml(corpus("repo-prd-sales-with-gateway"));

    const svg = canvas.exportSvg("Vertriebsprozess");
    expect(svg).toContain("<?xml");
    expect(svg).toContain("Vertriebsprozess");
    expect(svg).toMatch(/<desc/);
    expect(svg).not.toMatch(/NaN/);
    // The export contains exactly one xmlns declaration — otherwise strict
    // parsers (librsvg, Batik) reject the file.
    expect(svg.match(/xmlns="/g) ?? []).toHaveLength(1);
    canvas.destroy();
  });

  it("reports a missing model layer clearly", async () => {
    const canvas = new BpmnCanvas({
      container,
      importXml: () => {
        throw new Error("broken");
      },
    });
    await expect(canvas.importXml("<xml/>")).rejects.toThrow(/broken/);
    canvas.destroy();
  });
});

/**
 * The editing path — the gap that `STUFE2-B2-EINBINDUNG.md` §3.4 described
 * as "three of four integrations". What is checked is not the mouse (that
 * does not work in jsdom, B1 §7.1) but that the same component in `edit`
 * mode operates the modelling layer and can **write**.
 */
describe("BpmnCanvas (edit path)", () => {
  it("imports through the modelling layer: nested instead of flat", async () => {
    const canvas = new BpmnCanvas({
      container,
      mode: "edit",
      importXml,
    });
    await canvas.importXml(corpus("synth-boundary-events"));

    const registry = canvas.get<{
      get: (id: string) => { parent?: { id?: string }; host?: { id?: string } };
    }>("elementRegistry");
    // The flat scene construction of the read path knows neither `parent` nor `host`.
    expect(registry.get("Boundary_Timer").host?.id).toBe("Task_Freigabe");
    expect(registry.get("Task_Freigabe").parent?.id).toBe("Process_Boundary");
    canvas.destroy();
  });

  it("returns unedited XML byte for byte unchanged (Z-D)", async () => {
    const source = corpus("repo-prd-sales-with-gateway");
    const canvas = new BpmnCanvas({ container, mode: "edit", importXml });
    await canvas.importXml(source);

    expect(canvas.dirty).toBe(false);
    expect(await canvas.exportXml()).toBe(source);
    canvas.destroy();
  });

  it("exports from the model after an edit — and includes it", async () => {
    const source = corpus("repo-prd-sales-with-gateway");
    const canvas = new BpmnCanvas({ container, mode: "edit", importXml });
    await canvas.importXml(source);

    const modeling = canvas.get<{
      createShape: (
        attrs: unknown,
        position: unknown,
        parent: unknown,
      ) => { id: string };
    }>("modeling");
    const root = canvas.get<{ getRootElement: () => unknown }>("canvas");
    const created = modeling.createShape(
      { type: "bpmn:Task", name: "Nachtraeglich ergaenzt" },
      { x: 900, y: 400 },
      root.getRootElement(),
    );

    expect(canvas.dirty).toBe(true);
    const written = await canvas.exportXml();
    expect(written).not.toBe(source);
    expect(written).toContain("Nachtraeglich ergaenzt");
    expect(written).toContain(created.id);
    // And the text alternative shows the new state, not the old one.
    expect(canvas.getTextAlternative().prose).toContain(
      "Nachtraeglich ergaenzt",
    );
    canvas.destroy();
  });

  it("operates undo and redo, read mode does not", async () => {
    const canvas = new BpmnCanvas({ container, mode: "edit", importXml });
    await canvas.importXml(corpus("repo-prd-sales-with-gateway"));
    expect(canvas.canUndo()).toBe(false);

    const modeling = canvas.get<{
      updateProperties: (element: unknown, properties: unknown) => void;
    }>("modeling");
    const registry = canvas.get<{ get: (id: string) => unknown }>(
      "elementRegistry",
    );
    const target = registry.get("Task_offer");
    expect(target).toBeDefined();
    modeling.updateProperties(target, { name: "Umbenannt" });

    expect(canvas.canUndo()).toBe(true);
    canvas.undo();
    expect(canvas.canRedo()).toBe(true);
    canvas.destroy();
  });
});
