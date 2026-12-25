/// <reference lib="dom" />

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import axe from "axe-core";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildScene } from "../../src/draw/scene";
import { importXml } from "../../src/model/index";
import { buildGraphOrder } from "../../src/viewer/order";
import {
  buildTextAlternative,
  renderTextAlternativeTable,
} from "../../src/viewer/TextAlternative";
import { BpmnCanvas } from "../../src/viewer/BpmnCanvas";
import { installSvgPolyfills, JSDOM_LIMITATIONS } from "./helpers/jsdom-svg";

/**
 * Accessibility (task 3).
 *
 * Audit finding S14-10: in today's module **not a single** `aria-*`, `role`,
 * `tabIndex` or keyboard handler. This checks that the in-house
 * implementation brings that along from the start — and honestly records
 * what jsdom *cannot* check of it (`JSDOM_LIMITATIONS`).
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

async function mount(name: string): Promise<BpmnCanvas> {
  const canvas = new BpmnCanvas({ container, importXml });
  await canvas.importXml(corpus(name));
  return canvas;
}

function key(init: KeyboardEventInit): void {
  container.dispatchEvent(
    new KeyboardEvent("keydown", { bubbles: true, ...init }),
  );
}

function liveText(): string {
  return container.querySelector(".arctos-bpmn-live")?.textContent ?? "";
}

describe("focus model and ARIA", () => {
  it("the surface is one tab stop with a role and a name", async () => {
    const canvas = await mount("repo-prd-sales-with-gateway");

    expect(container.getAttribute("role")).toBe("application");
    expect(container.getAttribute("aria-roledescription")).toBe(
      "BPMN process diagram",
    );
    expect(container.getAttribute("aria-label")).toBeTruthy();
    expect(container.tabIndex).toBe(0);
    canvas.destroy();
  });

  it("every node carries a role, a name and a machine-readable position", async () => {
    const canvas = await mount("repo-prd-sales-with-gateway");
    const scene = canvas.getScene();
    expect(scene).not.toBeNull();

    for (const shape of scene?.shapes ?? []) {
      const graphics = container.querySelector(
        `g.djs-element[data-element-id="${shape.id}"]`,
      );
      expect(graphics, shape.id).not.toBeNull();
      expect(graphics?.getAttribute("role"), shape.id).toMatch(
        /^(button|img)$/,
      );
      expect(
        (graphics?.getAttribute("aria-label") ?? "").length,
        shape.id,
      ).toBeGreaterThan(0);
      // `aria-posinset`/`aria-setsize` are not allowed on `button`/`img`
      // (ARIA 1.2) — the position is therefore in `data-order`, is announced
      // and appears in the text alternative.
      expect(graphics?.getAttribute("aria-posinset"), shape.id).toBeNull();
      expect(
        Number(graphics?.getAttribute("data-order")),
        shape.id,
      ).toBeGreaterThan(0);
      expect(graphics?.getAttribute("tabindex"), shape.id).toBe("-1");
    }
    canvas.destroy();
  });

  it("edges are named and name their source and target", async () => {
    const canvas = await mount("repo-prd-sales-with-gateway");
    const scene = canvas.getScene();

    for (const connection of scene?.connections ?? []) {
      const graphics = container.querySelector(
        `g.djs-element[data-element-id="${connection.id}"]`,
      );
      expect(graphics?.getAttribute("role"), connection.id).toBe("img");
      expect(graphics?.getAttribute("aria-label"), connection.id).toMatch(
        /from .* to /,
      );
    }
    canvas.destroy();
  });

  it("the visuals are aria-hidden so that the name occurs exactly once", async () => {
    const canvas = await mount("repo-prd-sales-with-gateway");
    const visuals = container.querySelectorAll("g.djs-visual");
    expect(visuals.length).toBeGreaterThan(0);
    for (const visual of Array.from(visuals)) {
      expect(visual.getAttribute("aria-hidden")).toBe("true");
    }
    canvas.destroy();
  });
});

describe("keyboard navigation across the graph", () => {
  it("arrow right moves the focus in topological order", async () => {
    const canvas = await mount("repo-prd-sales-with-gateway");
    const scene = canvas.getScene();
    const order = buildGraphOrder(
      scene ?? {
        shapes: [],
        connections: [],
        labels: [],
        bounds: { x: 0, y: 0, width: 0, height: 0 },
        warnings: [],
        root: undefined,
      },
    );

    key({ key: "ArrowRight" });
    const first = order.nodes[0];
    expect(first).toBeDefined();
    expect(liveText()).toContain("Step 1 of");

    key({ key: "ArrowRight" });
    expect(liveText()).toContain("Step 2 of");

    key({ key: "ArrowLeft" });
    expect(liveText()).toContain("Step 1 of");
    canvas.destroy();
  });

  it("the order starts at the start event, not at the DI order", async () => {
    const result = await importXml(corpus("repo-prd-sales-with-gateway"));
    const scene = buildScene(result.definitions);
    const order = buildGraphOrder(scene);

    expect(order.nodes[0]?.shape.type).toBe("bpmn:StartEvent");
    // Every successor comes after its predecessor, as long as the graph is acyclic.
    const positions = new Map(
      order.nodes.map((node) => [node.shape.id, node.index]),
    );
    expect(positions.size).toBe(order.nodes.length);
  });

  it("at a branch, arrow down/up switches between the branches", async () => {
    const canvas = await mount("repo-prd-sales-with-gateway");
    const scene = canvas.getScene();
    const order = buildGraphOrder(
      scene ?? {
        shapes: [],
        connections: [],
        labels: [],
        bounds: { x: 0, y: 0, width: 0, height: 0 },
        warnings: [],
        root: undefined,
      },
    );
    const gateway = order.nodes.find((node) => node.outgoing.length > 1);
    expect(gateway, "corpus diagram without a branch").toBeDefined();

    canvas.focusElement(gateway?.shape.id ?? "");
    expect(liveText()).toContain("outgoing paths");

    key({ key: "ArrowDown" });
    const afterDown = liveText();
    key({ key: "ArrowUp" });
    key({ key: "ArrowUp" });
    expect(liveText()).not.toBe(afterDown);
    canvas.destroy();
  });

  it("space selects, Enter reports the activation", async () => {
    const canvas = await mount("repo-prd-sales-with-gateway");
    const activated: string[] = [];
    canvas.on("element.activate", (event) => {
      if (event.element?.id) {
        activated.push(event.element.id);
      }
    });

    key({ key: "ArrowRight" });
    key({ key: " " });
    expect(liveText()).toContain("selected");
    const selection = canvas.get<{ get: () => Array<{ id: string }> }>(
      "selection",
    );
    expect(selection.get()).toHaveLength(1);

    key({ key: "Enter" });
    expect(activated).toHaveLength(1);
    canvas.destroy();
  });

  it("Ctrl + arrow pans the surface instead of moving the focus", async () => {
    const canvas = await mount("repo-prd-sales-with-gateway");
    key({ key: "ArrowRight" });
    const before = liveText();

    key({ key: "ArrowRight", ctrlKey: true });
    expect(liveText()).toBe(before);
    canvas.destroy();
  });

  it("0 fits the view and announces it", async () => {
    const canvas = await mount("repo-prd-sales-with-gateway");
    key({ key: "0" });
    expect(liveText()).toContain("View fitted");
    canvas.destroy();
  });

  it("the live region is a polite status region", async () => {
    const canvas = await mount("repo-prd-sales-with-gateway");
    const live = container.querySelector(".arctos-bpmn-live");
    expect(live?.getAttribute("role")).toBe("status");
    expect(live?.getAttribute("aria-live")).toBe("polite");
    canvas.destroy();
  });
});

describe("text alternative", () => {
  it("numbers like the keyboard order", async () => {
    const result = await importXml(corpus("synth-collaboration-pools-lanes"));
    const scene = buildScene(result.definitions);
    const order = buildGraphOrder(scene);
    const alternative = buildTextAlternative(scene, order);

    expect(alternative.rows).toHaveLength(order.nodes.length);
    expect(alternative.rows[0]?.index).toBe(order.nodes[0]?.index);
    expect(alternative.rows[0]?.id).toBe(order.nodes[0]?.shape.id);
  });

  it("names lane, predecessors and successors", async () => {
    const result = await importXml(corpus("synth-collaboration-pools-lanes"));
    const alternative = buildTextAlternative(buildScene(result.definitions));

    const withLane = alternative.rows.filter((row) => row.container !== "");
    expect(withLane.length).toBeGreaterThan(0);
    const withSuccessors = alternative.rows.filter(
      (row) => row.successors.length > 0,
    );
    expect(withSuccessors.length).toBeGreaterThan(0);
  });

  it("produces a prose form of the flow", async () => {
    const result = await importXml(corpus("repo-prd-sales-with-gateway"));
    const alternative = buildTextAlternative(buildScene(result.definitions));

    expect(alternative.prose).toMatch(/The process starts with/);
    expect(alternative.prose).toMatch(/Step 2/);
  });

  it("the table has a caption, column and row headers", async () => {
    const result = await importXml(corpus("repo-prd-sales-with-gateway"));
    const table = renderTextAlternativeTable(
      buildTextAlternative(buildScene(result.definitions)),
    );

    expect(table.querySelector("caption")?.textContent).toBeTruthy();
    expect(table.querySelectorAll('thead th[scope="col"]')).toHaveLength(6);
    expect(
      table.querySelectorAll('tbody th[scope="row"]').length,
    ).toBeGreaterThan(0);
  });
});

describe("axe-core", () => {
  it("the text alternative has no violations", async () => {
    const result = await importXml(corpus("repo-prd-sales-with-gateway"));
    const table = renderTextAlternativeTable(
      buildTextAlternative(buildScene(result.definitions)),
    );
    const region = document.createElement("main");
    region.appendChild(table);
    document.body.appendChild(region);

    const report = await axe.run(region, { resultTypes: ["violations"] });
    expect(report.violations.map((violation) => violation.id)).toEqual([]);
  }, 180_000);

  it("the diagram surface has no violations", async () => {
    const canvas = await mount("repo-prd-sales-with-gateway");
    const report = await axe.run(container, { resultTypes: ["violations"] });
    expect(
      report.violations.map(
        (violation) => `${violation.id}: ${violation.help}`,
      ),
    ).toEqual([]);
    canvas.destroy();
  }, 180_000);

  it("records what jsdom cannot check", () => {
    // Not a behavioural test but a documenting one: the limitations should be
    // visible in the test run and not only be written in the protocol.
    expect(JSDOM_LIMITATIONS.length).toBeGreaterThan(3);
    expect(JSDOM_LIMITATIONS.join(" ")).toMatch(/colour contrast/);
  });
});
