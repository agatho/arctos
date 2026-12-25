/// <reference lib="dom" />

import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { renderScene } from "../../src/draw/StaticRenderer";
import { importXml } from "../../src/model/index";
import { BpmnCanvas } from "../../src/viewer/BpmnCanvas";
import { decorateGrc } from "../../src/grc/decorate";
import { buildOverlayModel } from "../../src/grc/engine";
import { badgesOf, GrcBadgeCursor } from "../../src/grc/announce";
import { openFindingsFilter } from "../../src/grc/catalog";
import type { GrcInteraction } from "../../src/grc/contract";
import { viewById } from "../../src/grc/views";
import { GRC_PALETTE } from "../../src/grc/tokens";
import { installSvgPolyfills } from "../draw/helpers/jsdom-svg";
import {
  bankPrivacyData,
  bankSodData,
  largeProcessData,
  procurementComplianceData,
  salesRiskControlData,
  tourOutageData,
} from "./fixtures";
import { corpusScene, corpusXml } from "./helpers";

// [OP-246, timeout under load] Three tests below decorate
// `synth-large-flat-process` (52 tasks, 30 kB BPMN) in the full static
// renderer. Locally 0.5–0.9 s; on the CI runner under the parallelism of the
// unit job 2.8 / 3.7 / 5.6 s (run 34380036750) — the last one over vitest's
// 5 s default, without anything having changed in the code. The same limit
// as the corpus tests under test/draw; the expectations remain unchanged.
const LARGE_CORPUS_TIMEOUT = 30_000;

/**
 * The drawing layer of the GRC overlay.
 *
 * Both are checked: the static SVG (export, evidence, server-side rendering)
 * and the `diagram-js` surface — the decoration has to stick to the shape in
 * both embeddings.
 */

beforeAll(() => {
  installSvgPolyfills();
});

async function staticDecoration(
  corpus: string,
  data: Parameters<typeof buildOverlayModel>[1],
  view: string,
  options: {
    legend?: boolean;
    onInteract?: (event: GrcInteraction) => void;
  } = {},
) {
  const scene = await corpusScene(corpus);
  const model = buildOverlayModel(scene, data, { view: viewById(view) });
  const rendered = renderScene(scene, { padding: 60 });
  const result = decorateGrc({
    root: rendered.svg,
    model,
    legend: options.legend ?? false,
    ...(options.onInteract ? { onInteract: options.onInteract } : {}),
  });
  return { scene, model, svg: rendered.svg, result };
}

describe("Element decoration in the static SVG", () => {
  it("draws badges into the element group, not next to it", async () => {
    const { svg } = await staticDecoration(
      "repo-prd-sales-with-gateway",
      salesRiskControlData(),
      "risk-control",
    );
    const group = svg.querySelector('[data-element-id="Task_offer"]');
    expect(group).not.toBeNull();
    const badges = group?.querySelectorAll('[data-grc="badge"]') ?? [];
    expect(badges.length).toBeGreaterThan(0);
    expect(badges.length).toBeLessThanOrEqual(4);
  });

  it("tints the carrying outline instead of laying a fill over it", async () => {
    const { svg } = await staticDecoration(
      "repo-prd-sales-with-gateway",
      salesRiskControlData(),
      "risk-control",
    );
    const outline = svg.querySelector(
      '[data-element-id="Task_offer"] .bpmn-outline',
    );
    // "Create quote" carries an uncontrolled risk → red tint.
    expect(outline?.getAttribute("fill")).toBe(GRC_PALETTE.critical.tint);
    // The original fill is saved and restored on cleanup.
    expect(outline?.getAttribute("data-grc-base-fill")).toBe("#ffffff");
    // Outline and label stay untouched and lie on top.
    expect(outline?.getAttribute("stroke")).toBe("#12181f");
    const texts = svg.querySelectorAll('[data-element-id="Task_offer"] tspan');
    expect(texts.length).toBeGreaterThan(0);
  });

  it("restores the fill on cleanup", async () => {
    const scene = await corpusScene("repo-prd-sales-with-gateway");
    const model = buildOverlayModel(scene, salesRiskControlData(), {
      view: viewById("risk-control"),
    });
    const rendered = renderScene(scene, { padding: 60 });
    const result = decorateGrc({ root: rendered.svg, model });
    result.destroy();
    expect(
      rendered.svg
        .querySelector('[data-element-id="Task_offer"] .bpmn-outline')
        ?.getAttribute("fill"),
    ).toBe("#ffffff");
  });

  it("additionally encodes the stage via a hatch", async () => {
    const { svg } = await staticDecoration(
      "repo-prd-sales-with-gateway",
      salesRiskControlData(),
      "risk-control",
    );
    const hatch = svg.querySelector(
      '[data-element-id="Task_offer"] [data-grc="hatch"]',
    );
    expect(hatch).not.toBeNull();
    const pattern = svg.querySelector("#arctos-grc-defs pattern");
    expect(pattern).not.toBeNull();
    expect(pattern?.getAttribute("patternUnits")).toBe("userSpaceOnUse");
  });

  it("follows the BPMN shape: circle at the event, diamond at the gateway", async () => {
    const { svg } = await staticDecoration(
      "repo-prd-sales-with-gateway",
      salesRiskControlData(),
      "risk-control",
    );
    const gateway = svg
      .querySelector('[data-element-id="Gateway_1"] [data-grc="hatch"]')
      ?.getAttribute("d");
    expect(gateway).toBeTruthy();
    // Diamond: four corners, no arc.
    expect(gateway).not.toContain("A ");
    expect((gateway ?? "").split("L").length).toBe(4);
  });

  it("draws the LoD stripe at the left element edge", async () => {
    const { svg, scene } = await staticDecoration(
      "repo-prd-sales-with-gateway",
      salesRiskControlData(),
      "risk-control",
    );
    const stripe = svg.querySelector(
      '[data-element-id="Task_offer"] [data-grc="stripe"]',
    );
    const shape = scene.shapes.find((entry) => entry.id === "Task_offer");
    expect(stripe).not.toBeNull();
    expect(Number(stripe?.getAttribute("x"))).toBeCloseTo(shape!.x - 3, 3);
    expect(Number(stripe?.getAttribute("height"))).toBe(shape!.height);
  });

  it("places the pin rail outside on the left — it competes with no finding", async () => {
    const { svg, scene } = await staticDecoration(
      "repo-prd-sales-with-gateway",
      salesRiskControlData(),
      "risk-control",
    );
    const pin = svg.querySelector(
      '[data-element-id="Task_qualify"] [data-grc="pin"]',
    );
    expect(pin).not.toBeNull();
    const shape = scene.shapes.find((entry) => entry.id === "Task_qualify");
    const cx = Number(
      /M (-?[\d.]+)/.exec(
        pin?.querySelector("path")?.getAttribute("d") ?? "",
      )?.[1],
    );
    expect(cx).toBeLessThan(shape!.x);
  });

  it("writes the gutter line below the shape, at most three figures", async () => {
    const { svg } = await staticDecoration(
      "repo-seed-tour-planning",
      tourOutageData(),
      "continuity",
    );
    const gutter = svg.querySelector(
      '[data-element-id="Task_TP_Route"] [data-grc="gutter"]',
    );
    expect(gutter?.textContent).toMatch(/RTO 2 h/);
    expect((gutter?.textContent ?? "").split("·").length).toBeLessThanOrEqual(
      3,
    );
  });

  it(
    "draws the overflow badge when there are more signals than slots",
    async () => {
      const { svg, model } = await staticDecoration(
        "synth-large-flat-process",
        largeProcessData(),
        "risk-control",
      );
      const withOverflow = [...model.elements.values()].find(
        (decoration) => decoration.resolution.overflow,
      );
      expect(withOverflow).toBeDefined();
      const group = svg.querySelector(
        `[data-element-id="${withOverflow?.elementId ?? ""}"]`,
      );
      const texts = Array.from(group?.querySelectorAll("text") ?? []).map(
        (node) => node.textContent ?? "",
      );
      expect(texts.some((text) => text.startsWith("+"))).toBe(true);
    },
    LARGE_CORPUS_TIMEOUT,
  );
});

describe("Edges and diagram-wide decoration", () => {
  it("draws the trust boundary as a double edge with a country chip", async () => {
    const { svg } = await staticDecoration(
      "synth-collaboration-pools-lanes",
      bankPrivacyData(),
      "privacy",
    );
    const edge = svg.querySelector(
      '[data-element-id="Flow_B2"] [data-grc="edge"]',
    );
    expect(edge).not.toBeNull();
    expect(edge?.querySelectorAll("path")).toHaveLength(2);
    expect(edge?.querySelector("text")?.textContent).toBe("US");
  });

  it("draws the SoD arc with a lock and labels it", async () => {
    const { svg, result } = await staticDecoration(
      "synth-collaboration-pools-lanes",
      bankSodData(),
      "organization",
    );
    expect(result.arcs).toBe(1);
    const arc = svg.querySelector('[data-grc="arc"]');
    expect(arc).not.toBeNull();
    expect(arc?.querySelector(".arctos-grc-lock")).not.toBeNull();
    // Short label on the arc (the full role names are in the name and in the
    // list — a wide text would spread across the diagram).
    expect(arc?.querySelector("text")?.textContent).toMatch(/^SoD: SB \/ SB$/);
    expect(
      svg.querySelector('[data-grc="arc"]')?.getAttribute("aria-hidden"),
    ).toBe("true");
  });

  it("draws the banner of the outage simulation", async () => {
    const { svg } = await staticDecoration(
      "repo-seed-tour-planning",
      tourOutageData(),
      "continuity",
    );
    const banner = svg.querySelector('[data-grc="banner"] text');
    expect(banner?.textContent).toMatch(/Outage “DispoSuite”/);
    expect(banner?.textContent).toMatch(/breaking point/);
  });

  it(
    "draws observed, unmodelled paths as a ghost edge",
    async () => {
      const { svg } = await staticDecoration(
        "synth-large-flat-process",
        largeProcessData(),
        "operations",
      );
      const ghost = svg.querySelector('[data-grc="ghost-edge"]');
      expect(ghost).not.toBeNull();
      expect(ghost?.querySelector("text")?.textContent).toBe("12%");
    },
    LARGE_CORPUS_TIMEOUT,
  );

  it("draws the legend only on request and names the coverage ratio in it", async () => {
    const without = await staticDecoration(
      "repo-prd-procurement",
      procurementComplianceData(),
      "compliance",
    );
    expect(without.svg.querySelector('[data-grc="legend"]')).toBeNull();

    const withLegend = await staticDecoration(
      "repo-prd-procurement",
      procurementComplianceData(),
      "compliance",
      { legend: true },
    );
    const legendText = Array.from(
      withLegend.svg.querySelectorAll('[data-grc="legend"] text'),
    )
      .map((node) => node.textContent ?? "")
      .join(" ");
    expect(legendText).toMatch(/Coverage/);
    expect(legendText).toMatch(/as of/);
  });
});

describe("Accessibility of the decoration", () => {
  it("appends every visible note to the accessible name", async () => {
    const { svg, model } = await staticDecoration(
      "repo-prd-sales-with-gateway",
      salesRiskControlData(),
      "risk-control",
    );
    for (const decoration of model.elements.values()) {
      const label =
        svg
          .querySelector(`[data-element-id="${decoration.elementId}"]`)
          ?.getAttribute("aria-label") ?? "";
      for (const sentence of decoration.descriptions) {
        expect(label, decoration.elementId).toContain(sentence);
      }
    }
  });

  it("hides every decoration from screen readers — the name carries it", async () => {
    const { svg } = await staticDecoration(
      "repo-prd-sales-with-gateway",
      salesRiskControlData(),
      "risk-control",
    );
    for (const node of Array.from(svg.querySelectorAll("[data-grc]"))) {
      if (node.getAttribute("data-grc") === "defs") {
        continue;
      }
      const hidden =
        node.getAttribute("aria-hidden") === "true" ||
        node.closest('[aria-hidden="true"]') !== null;
      expect(hidden, node.getAttribute("data-grc") ?? "").toBe(true);
    }
  });

  it("does not lengthen the name on repeated drawing", async () => {
    const scene = await corpusScene("repo-prd-sales-with-gateway");
    const model = buildOverlayModel(scene, salesRiskControlData(), {
      view: viewById("risk-control"),
    });
    const rendered = renderScene(scene, { padding: 60 });

    decorateGrc({ root: rendered.svg, model });
    const first = rendered.svg
      .querySelector('[data-element-id="Task_offer"]')
      ?.getAttribute("aria-label");
    decorateGrc({ root: rendered.svg, model });
    const second = rendered.svg
      .querySelector('[data-element-id="Task_offer"]')
      ?.getAttribute("aria-label");

    expect(second).toBe(first);
  });

  it("restores the original name on cleanup", async () => {
    const scene = await corpusScene("repo-prd-sales-with-gateway");
    const model = buildOverlayModel(scene, salesRiskControlData(), {
      view: viewById("risk-control"),
    });
    const rendered = renderScene(scene, { padding: 60 });
    const before = rendered.svg
      .querySelector('[data-element-id="Task_offer"]')
      ?.getAttribute("aria-label");

    const result = decorateGrc({ root: rendered.svg, model });
    result.destroy();

    expect(
      rendered.svg
        .querySelector('[data-element-id="Task_offer"]')
        ?.getAttribute("aria-label"),
    ).toBe(before);
    expect(rendered.svg.querySelectorAll("[data-grc]")).toHaveLength(0);
  });

  it("dims filtered elements but does not remove them", async () => {
    const scene = await corpusScene("repo-prd-sales-with-gateway");
    const model = buildOverlayModel(scene, salesRiskControlData(), {
      view: viewById("risk-control"),
      filter: openFindingsFilter,
    });
    const rendered = renderScene(scene, { padding: 60 });
    decorateGrc({ root: rendered.svg, model });

    const dimmed = rendered.svg.querySelector(
      '[data-element-id="Task_qualify"]',
    );
    expect(dimmed?.getAttribute("data-grc-dimmed")).toBe("true");
    expect(dimmed?.getAttribute("opacity")).toBe("0.25");
    // Nothing disappears: the element is still there and named.
    expect(dimmed?.getAttribute("aria-label")).toBeTruthy();
    expect(
      rendered.svg.querySelectorAll('[style*="display: none"]'),
    ).toHaveLength(0);
  });
});

describe("Interaction upwards", () => {
  it("reports a badge click with layer, slot and the objects behind it", async () => {
    const events: GrcInteraction[] = [];
    const { svg } = await staticDecoration(
      "repo-prd-sales-with-gateway",
      salesRiskControlData(),
      "risk-control",
      { onInteract: (event) => events.push(event) },
    );
    const badge = svg.querySelector(
      '[data-element-id="Task_offer"] [data-grc="badge"]',
    );
    badge?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(events).toHaveLength(1);
    const event = events[0];
    expect(event?.type).toBe("badge.activate");
    if (event?.type === "badge.activate") {
      expect(event.elementId).toBe("Task_offer");
      expect(event.refs.length).toBeGreaterThan(0);
    }
  });

  it(
    "reports the overflow badge with the list of displaced signals",
    async () => {
      const events: GrcInteraction[] = [];
      const { svg, model } = await staticDecoration(
        "synth-large-flat-process",
        largeProcessData(),
        "risk-control",
        { onInteract: (event) => events.push(event) },
      );
      const target = [...model.elements.values()].find(
        (decoration) => decoration.resolution.overflow,
      );
      const group = svg.querySelector(
        `[data-element-id="${target?.elementId ?? ""}"]`,
      );
      const overflowBadge = Array.from(
        group?.querySelectorAll('[data-grc-interactive="overflow.open"]') ?? [],
      )[0];
      overflowBadge?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

      const event = events[0];
      expect(event?.type).toBe("overflow.open");
      if (event?.type === "overflow.open") {
        expect(event.suppressed.length).toBeGreaterThan(0);
      }
    },
    LARGE_CORPUS_TIMEOUT,
  );

  it("reports pin, edge and arc with their own event types", async () => {
    const events: GrcInteraction[] = [];
    const { svg } = await staticDecoration(
      "synth-collaboration-pools-lanes",
      bankSodData(),
      "organization",
      { onInteract: (event) => events.push(event) },
    );
    svg
      .querySelector('[data-grc="arc"]')
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    svg
      .querySelector('[data-grc="pin"]')
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(events.map((event) => event.type)).toContain("arc.activate");
    expect(events.map((event) => event.type)).toContain("pin.open");
  });

  it("stops listening after destroy()", async () => {
    const events: GrcInteraction[] = [];
    const { svg, result } = await staticDecoration(
      "repo-prd-sales-with-gateway",
      salesRiskControlData(),
      "risk-control",
      { onInteract: (event) => events.push(event) },
    );
    result.destroy();
    svg.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(events).toHaveLength(0);
  });
});

describe("Keyboard operation of the badges (. and ,)", () => {
  it("cycles through the badges of the focused element and announces them", async () => {
    const scene = await corpusScene("repo-prd-sales-with-gateway");
    const model = buildOverlayModel(scene, salesRiskControlData(), {
      view: viewById("risk-control"),
    });
    const announced: string[] = [];
    const cursor = new GrcBadgeCursor(model, {
      announce: (message) => announced.push(message),
      focusedElementId: () => "Task_offer",
    });

    expect(cursor.handleKey(new KeyboardEvent("keydown", { key: "." }))).toBe(
      true,
    );
    expect(cursor.handleKey(new KeyboardEvent("keydown", { key: "." }))).toBe(
      true,
    );
    expect(announced).toHaveLength(2);
    expect(announced[0]).toMatch(/note 1 of/);
    expect(announced[1]).toMatch(/note 2 of/);
    expect(announced.join(" ")).toMatch(/Risk|Control|Finding/);
  });

  it("fires the same event on a cycled badge as a click", async () => {
    const scene = await corpusScene("repo-prd-sales-with-gateway");
    const model = buildOverlayModel(scene, salesRiskControlData(), {
      view: viewById("risk-control"),
    });
    const events: GrcInteraction[] = [];
    const cursor = new GrcBadgeCursor(
      model,
      { announce: () => undefined, focusedElementId: () => "Task_offer" },
      (event) => events.push(event),
    );
    cursor.handleKey(new KeyboardEvent("keydown", { key: "." }));
    cursor.handleKey(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(events[0]?.type).toMatch(/badge.activate|overflow.open|pin.open/);
  });

  it("reports honestly when an element carries no notes", async () => {
    const scene = await corpusScene("repo-prd-sales-with-gateway");
    const model = buildOverlayModel(scene, salesRiskControlData(), {
      view: viewById("risk-control"),
    });
    const announced: string[] = [];
    const cursor = new GrcBadgeCursor(model, {
      announce: (message) => announced.push(message),
      focusedElementId: () => "Start_1",
    });
    cursor.handleKey(new KeyboardEvent("keydown", { key: "." }));
    expect(announced[0]).toMatch(/no GRC notes/);
  });

  it("badgesOf names badges, overflow badge and pin in a fixed order", async () => {
    const scene = await corpusScene("repo-prd-sales-with-gateway");
    const model = buildOverlayModel(scene, salesRiskControlData(), {
      view: viewById("risk-control"),
    });
    const entries = badgesOf(model, "Task_offer");
    expect(entries.length).toBeGreaterThan(1);
    expect(entries.every((entry) => entry.describe.length > 0)).toBe(true);
  });
});

describe("Embedding in the diagram-js surface", () => {
  let container: HTMLElement;

  beforeEach(() => {
    document.body.replaceChildren();
    container = document.createElement("div");
    container.style.width = "1200px";
    container.style.height = "800px";
    document.body.appendChild(container);
  });

  it("decorates the canvas element groups and follows their movement", async () => {
    const canvas = new BpmnCanvas({ container, importXml });
    const imported = await canvas.importXml(
      corpusXml("repo-prd-sales-with-gateway"),
    );
    const model = buildOverlayModel(imported.scene, salesRiskControlData(), {
      view: viewById("risk-control"),
    });
    const result = decorateGrc({ root: container, model });

    expect(result.decoratedElements).toBeGreaterThan(0);
    const group = container.querySelector('[data-element-id="Task_offer"]');
    const badge = group?.querySelector('[data-grc="badge"] rect');
    const outline = group?.querySelector(".bpmn-outline");
    expect(badge).not.toBeNull();
    // Decoration and visual are in the same group and thus under the same
    // transformation — the badge position follows the shape.
    expect(Number(badge?.getAttribute("x"))).toBeGreaterThan(
      Number(outline?.getAttribute("x")) - 40,
    );
    result.destroy();
    canvas.destroy();
  });

  it("attaches the diagram-wide decoration to the viewport", async () => {
    const canvas = new BpmnCanvas({ container, importXml });
    const imported = await canvas.importXml(
      corpusXml("synth-collaboration-pools-lanes"),
    );
    const model = buildOverlayModel(imported.scene, bankSodData(), {
      view: viewById("organization"),
    });
    decorateGrc({ root: container, model });

    const overlay = container.querySelector(".viewport .arctos-grc-overlay");
    expect(overlay).not.toBeNull();
    expect(overlay?.querySelector('[data-grc="arc"]')).not.toBeNull();
    canvas.destroy();
  });
});
