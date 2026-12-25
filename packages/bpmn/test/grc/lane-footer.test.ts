/// <reference lib="dom" />

/**
 * [ARCTOS-FULL-2026-08-31 · OP-006] The eighth slot and the layer on it.
 *
 * `STUFE2-A2-GRC.md` §6 deferred F11, because the share bar needs a slot
 * that §3.3.1 does not provide for. That is why both are checked: that the
 * slot behaves like the seven others (exactly one, whatever is displaced
 * goes into the collective badge, every decoration has a text) — and the one
 * domain guarantee of the layer: **the share states what it refers to.**
 */

import { describe, expect, it } from "vitest";

import { computeLaneCosts } from "../../src/grc/analysis";
import { buildGrcGraph, laneOf } from "../../src/grc/graph";
import { resolveSlots } from "../../src/grc/slots";
import type { GrcElementSignal, OwnedSignal } from "../../src/grc/slots";
import { GRC_VIEWS } from "../../src/grc/views";
import { laneCostData } from "./fixtures";
import { corpusModel, corpusScene } from "./helpers";

const CORPUS = "synth-collaboration-pools-lanes";

async function laneCosts() {
  const scene = await corpusScene(CORPUS);
  const graph = buildGrcGraph(scene);
  return computeLaneCosts(graph, laneCostData(), (id) => laneOf(graph, id)?.id);
}

describe("F11 — cost distribution per lane", () => {
  it("is active in the operations and efficiency view", () => {
    expect(GRC_VIEWS.operations.layers).toContain("cost");
  });

  it("computes cost per run times runs, not per run", async () => {
    const result = await laneCosts();
    // 4 € × 500 + 40 € × 200 = 2.000 + 8.000
    expect(result.total).toBe(10_000);
    expect(result.currency).toBe("€");
  });

  it("does NOT count an activity without a run count", async () => {
    // Otherwise the sum would be a mix of "cost per run" and "total cost" —
    // two quantities under one name. Assuming `executions = 1` would be the
    // same invention, just less conspicuous.
    const scene = await corpusScene(CORPUS);
    const graph = buildGrcGraph(scene);
    const result = computeLaneCosts(
      graph,
      {
        computedAt: "2026-03-01T09:00:00.000Z",
        elements: {
          Task_Bank_Pruefen: {
            simulation: { costPerExecution: 999 },
          },
        },
      },
      (id) => laneOf(graph, id)?.id,
    );
    expect(result.total).toBe(0);
    expect(result.withCost).toBe(0);
  });

  it("reports the coverage — the share applies to the KNOWN costs", async () => {
    const result = await laneCosts();
    expect(result.withCost).toBe(2);
    expect(result.activities).toBeGreaterThan(2);
    expect(result.coverage).toBeLessThan(1);
  });

  it("names the coverage in the text as soon as it is incomplete", async () => {
    const { model } = await corpusModel(CORPUS, laneCostData(), "operations");
    const description = [...model.elements.values()]
      .flatMap((entry) => entry.descriptions)
      .join(" ");
    expect(description).toContain("Cost share");
    expect(description).toContain("with a cost entry");
  });

  it("draws no bar when no costs are known", async () => {
    // "0 %" on every frame would be a statement about a distribution nobody
    // knows.
    const { model } = await corpusModel(
      CORPUS,
      { computedAt: "2026-03-01T09:00:00.000Z", elements: {} },
      "operations",
    );
    for (const entry of model.elements.values()) {
      expect(entry.resolution.laneFooter).toBeUndefined();
    }
  });

  it("occupies the footer exactly once and reports the displaced one", () => {
    const signal = (
      layerId: string,
      priority: number,
      share: number,
    ): OwnedSignal<GrcElementSignal> => ({
      layerId,
      layerTitle: layerId,
      priority,
      signal: {
        kind: "lane-footer",
        share,
        tone: "info",
        label: `${String(share * 100)} %`,
        describe: `Anteil von ${layerId}.`,
      },
    });
    const resolution = resolveSlots([
      signal("a", 10, 0.2),
      signal("b", 90, 0.8),
    ]);
    expect(resolution.laneFooter?.layerId).toBe("b");
    // The displaced one is never silent — the same promise as for the shape
    // encoding (§3.3.2).
    expect(
      resolution.overflow?.suppressed.some((entry) => entry.layerId === "a"),
    ).toBe(true);
  });

  it("includes the share in the descriptions", () => {
    const resolution = resolveSlots([
      {
        layerId: "cost",
        layerTitle: "Kostenverteilung",
        priority: 39,
        signal: {
          kind: "lane-footer",
          share: 0.8,
          tone: "accent",
          label: "8.000 € · 80 %",
          describe: "Kostenanteil 80 %.",
        },
      },
    ]);
    expect(resolution.descriptions).toContain("Kostenanteil 80 %.");
  });

  it("draws the bar into the lane and carries the value as text", async () => {
    const { renderGrcScene, toGrcSvgString } =
      await import("../../src/grc/render");
    const { installSvgPolyfills } = await import("../draw/helpers/jsdom-svg");
    installSvgPolyfills();
    const scene = await corpusScene(CORPUS);
    const result = renderGrcScene(scene, laneCostData(), {
      view: GRC_VIEWS.operations,
      title: "Kostenverteilung",
      legend: true,
    });
    const svg = toGrcSvgString(result);
    expect(svg).toContain('data-grc="lane-footer"');
    // Colour is never the only carrier: the amount is shown as text next to it.
    expect(svg).toContain("8,000 €");
    expect(svg).not.toContain("NaN");
  });
});
