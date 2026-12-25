/// <reference lib="dom" />

import { describe, expect, it } from "vitest";

import {
  MAX_BADGES,
  resolveSlots,
  type GrcElementSignal,
  type OwnedSignal,
} from "../../src/grc/slots";
import { buildOverlayModel } from "../../src/grc/engine";
import { createLayerRegistry, type GrcLayer } from "../../src/grc/layers";
import {
  defaultRegistry,
  defaultViewForRole,
  GRC_VIEWS,
  resolveView,
  viewById,
} from "../../src/grc/views";
import { openFindingsFilter, ALL_LAYERS } from "../../src/grc/catalog";
import { largeProcessData, salesRiskControlData } from "./fixtures";
import { corpusModel, corpusScene } from "./helpers";

function owned(
  layerId: string,
  priority: number,
  signal: GrcElementSignal,
): OwnedSignal<GrcElementSignal> {
  return { layerId, layerTitle: layerId, priority, signal };
}

/**
 * The slot and budget system from §3.3.1/§3.3.2 — the most important design
 * decision of the section.
 */

describe("Slot conflicts", () => {
  it("gives a slot to the higher priority and pushes the loser into the overflow badge", () => {
    const resolution = resolveSlots([
      owned("a", 10, {
        kind: "badge",
        slot: "TR",
        text: "A",
        tone: "warn",
        describe: "Signal A.",
      }),
      owned("b", 90, {
        kind: "badge",
        slot: "TR",
        text: "B",
        tone: "critical",
        describe: "Signal B.",
      }),
    ]);

    expect(resolution.badges.get("TR")?.layerId).toBe("b");
    expect(resolution.overflow?.count).toBe(1);
    expect(resolution.overflow?.suppressed[0]?.text).toBe("Signal A.");
  });

  it("breaks ties alphabetically — never by registration order", () => {
    const first = resolveSlots([
      owned("zebra", 50, {
        kind: "badge",
        slot: "TL",
        text: "Z",
        tone: "ok",
        describe: "z",
      }),
      owned("alpha", 50, {
        kind: "badge",
        slot: "TL",
        text: "A",
        tone: "ok",
        describe: "a",
      }),
    ]);
    const second = resolveSlots([
      owned("alpha", 50, {
        kind: "badge",
        slot: "TL",
        text: "A",
        tone: "ok",
        describe: "a",
      }),
      owned("zebra", 50, {
        kind: "badge",
        slot: "TL",
        text: "Z",
        tone: "ok",
        describe: "z",
      }),
    ]);
    expect(first.badges.get("TL")?.layerId).toBe("alpha");
    expect(second.badges.get("TL")?.layerId).toBe("alpha");
  });

  it("occupies at most three badge slots and keeps the fourth free for the overflow badge", () => {
    const resolution = resolveSlots([
      owned("a", 40, {
        kind: "badge",
        slot: "TL",
        text: "1",
        tone: "ok",
        describe: "a",
      }),
      owned("b", 30, {
        kind: "badge",
        slot: "TR",
        text: "2",
        tone: "ok",
        describe: "b",
      }),
      owned("c", 20, {
        kind: "badge",
        slot: "BL",
        text: "3",
        tone: "ok",
        describe: "c",
      }),
      owned("d", 10, {
        kind: "badge",
        slot: "BR",
        text: "4",
        tone: "ok",
        describe: "d",
      }),
    ]);

    expect(resolution.badges.size).toBe(MAX_BADGES);
    expect(resolution.overflow?.slot).toBe("BR");
    expect(resolution.overflow?.count).toBe(1);
    // The weakest gives way — not the one entered last.
    expect(resolution.overflow?.suppressed[0]?.layerId).toBe("d");
  });

  it("allows at most one shape encoding and names the displaced one", () => {
    const resolution = resolveSlots([
      owned("heat", 90, {
        kind: "shape",
        tone: "critical",
        hatch: "heavy",
        describe: "Abdeckung.",
      }),
      owned("privacy", 50, {
        kind: "shape",
        tone: "accent",
        hatch: "none",
        describe: "Personenbezug.",
      }),
    ]);
    expect(resolution.shape?.layerId).toBe("heat");
    expect(
      resolution.overflow?.suppressed.map((entry) => entry.text),
    ).toContain("Personenbezug.");
  });

  it("occupies no slot for empty layers", () => {
    const resolution = resolveSlots([]);
    expect(resolution.badges.size).toBe(0);
    expect(resolution.overflow).toBeUndefined();
    expect(resolution.descriptions).toHaveLength(0);
  });

  it("the overflow badge is never silent — it names what it hides", () => {
    const resolution = resolveSlots([
      owned("a", 40, {
        kind: "badge",
        slot: "TL",
        text: "1",
        tone: "ok",
        describe: "A.",
      }),
      owned("b", 30, {
        kind: "badge",
        slot: "TL",
        text: "2",
        tone: "ok",
        describe: "B.",
      }),
    ]);
    expect(resolution.descriptions.join(" ")).toContain("1 more note: B.");
  });

  it("pin and LoD stripe do not compete for badge slots", () => {
    const resolution = resolveSlots([
      owned("comments", 30, {
        kind: "pin",
        text: "3",
        tone: "neutral",
        openThreads: 3,
        describe: "Kommentare: 3 offen.",
      }),
      owned("lod", 60, {
        kind: "stripe",
        tone: "info",
        label: "1. Verteidigungslinie",
        describe: "1. Verteidigungslinie.",
      }),
      owned("risk", 80, {
        kind: "badge",
        slot: "TR",
        text: "2·16",
        tone: "critical",
        describe: "Risiken.",
      }),
    ]);
    expect(resolution.badges.size).toBe(1);
    expect(resolution.pin).toBeDefined();
    expect(resolution.stripe).toBeDefined();
    expect(resolution.overflow).toBeUndefined();
  });
});

describe("Budget in the real diagram", () => {
  it("keeps the budget even with six simultaneously active layers", async () => {
    const { model } = await corpusModel(
      "synth-large-flat-process",
      largeProcessData(),
      "risk-control",
    );
    for (const decoration of model.elements.values()) {
      expect(
        decoration.resolution.badges.size,
        decoration.elementId,
      ).toBeLessThanOrEqual(MAX_BADGES);
    }
    // And at least one element actually has more to say than it shows.
    const withOverflow = [...model.elements.values()].filter(
      (decoration) => decoration.resolution.overflow,
    );
    expect(withOverflow.length).toBeGreaterThan(0);
  });

  it("is deterministic: the same model twice, the same picture", async () => {
    const scene = await corpusScene("synth-large-flat-process");
    const data = largeProcessData();
    const view = viewById("risk-control");
    const a = buildOverlayModel(scene, data, { view });
    const b = buildOverlayModel(scene, data, { view });

    const flatten = (model: typeof a): string =>
      [...model.elements.values()]
        .map(
          (decoration) =>
            `${decoration.elementId}|${[
              ...decoration.resolution.badges.entries(),
            ]
              .map(
                ([slot, owned_]) =>
                  `${slot}:${owned_.layerId}:${owned_.signal.text}`,
              )
              .join(",")}|${decoration.resolution.shape?.layerId ?? "-"}`,
        )
        .join("\n");
    expect(flatten(a)).toBe(flatten(b));
  });
});

describe("Views", () => {
  it("reflects the table from §3.3.3", () => {
    expect(GRC_VIEWS["risk-control"].shapeCodingLayer).toBe("control-coverage");
    expect(GRC_VIEWS.compliance.shapeCodingLayer).toBe("evidence");
    expect(GRC_VIEWS.privacy.layers).toContain("trust-boundary");
    expect(GRC_VIEWS.modeling.layers).not.toContain("control-coverage");
  });

  it("resolves every view completely against the registry", () => {
    for (const view of Object.values(GRC_VIEWS)) {
      const resolved = resolveView(view, defaultRegistry());
      expect(resolved.missing, view.id).toEqual([]);
      expect(resolved.layers.length, view.id).toBe(view.layers.length);
    }
  });

  it("sorts the layers by priority", () => {
    const resolved = resolveView(GRC_VIEWS["risk-control"], defaultRegistry());
    const priorities = resolved.layers.map((layer) => layer.priority);
    expect([...priorities].sort((a, b) => b - a)).toEqual(priorities);
  });

  it("knows role presets and a safe fallback", () => {
    expect(defaultViewForRole("data_protection_officer").id).toBe("privacy");
    expect(defaultViewForRole("bcm_officer").id).toBe("continuity");
    expect(defaultViewForRole(undefined).id).toBe("responsibility");
    expect(defaultViewForRole("gibt-es-nicht").id).toBe("responsibility");
  });

  it("allows adding individual layers without changing the budget", async () => {
    const scene = await corpusScene("repo-prd-sales-with-gateway");
    const model = buildOverlayModel(scene, salesRiskControlData(), {
      view: GRC_VIEWS.modeling,
      extraLayers: ["risk", "finding"],
    });
    expect(model.layers.map((layer) => layer.id)).toContain("risk");
    for (const decoration of model.elements.values()) {
      expect(decoration.resolution.badges.size).toBeLessThanOrEqual(MAX_BADGES);
    }
  });

  it("points out unknown layers instead of silently swallowing them", async () => {
    const scene = await corpusScene("repo-prd-sales-with-gateway");
    const model = buildOverlayModel(scene, salesRiskControlData(), {
      view: GRC_VIEWS.modeling,
      extraLayers: ["gibt-es-nicht"],
    });
    expect(model.warnings.join(" ")).toContain("gibt-es-nicht");
  });
});

describe("Layer registry", () => {
  it("accepts no layer without describe() (§3.3.5 rule 3)", () => {
    const broken = {
      id: "ohne-text",
      title: "Ohne Text",
      priority: 10,
      feature: "F0",
    } as unknown as GrcLayer;
    expect(() => createLayerRegistry([broken])).toThrow(/describe/);
  });

  it("rejects duplicate IDs", () => {
    const layer = ALL_LAYERS[0];
    expect(layer).toBeDefined();
    expect(() => createLayerRegistry([layer!, layer!])).toThrow(/Duplicate/);
  });

  it("every built layer names its function from §3.12", () => {
    for (const layer of ALL_LAYERS) {
      expect(layer.feature, layer.id).toMatch(/^(F\d+|[AB]\d+|§3\.\d+)$/);
      expect(typeof layer.describe).toBe("function");
    }
  });
});

describe("Filters dim instead of hiding (§3.3.5 rule 1)", () => {
  it("marks non-matching elements as dimmed and keeps them", async () => {
    const scene = await corpusScene("repo-prd-sales-with-gateway");
    const model = buildOverlayModel(scene, salesRiskControlData(), {
      view: GRC_VIEWS["risk-control"],
      filter: openFindingsFilter,
    });

    const dimmed = [...model.elements.values()].filter(
      (decoration) => decoration.resolution.dimmed,
    );
    const kept = [...model.elements.values()];
    expect(dimmed.length).toBeGreaterThan(0);
    expect(kept.length).toBeGreaterThan(dimmed.length);
    // The step with open findings stays bright.
    expect(model.elements.get("Task_offer")?.resolution.dimmed).toBe(false);
    expect(model.warnings.join(" ")).toContain("nothing hidden");
  });
});

/* ------------------------------------------------------------------ *
 * [ARCTOS-FULL-2026-08-31 · OP-004/OP-005] F14 and F16 in the slot system
 * ------------------------------------------------------------------ */

describe("F14/F16 — the two layers added later", () => {
  it("are registered and active in the intended views", () => {
    const registry = defaultRegistry();
    expect(registry.get("incident")).toBeDefined();
    expect(registry.get("work-item")).toBeDefined();
    expect(GRC_VIEWS["risk-control"].layers).toContain("incident");
    expect(GRC_VIEWS["risk-control"].layers).toContain("work-item");
    expect(GRC_VIEWS.continuity.layers).toContain("incident");
    expect(GRC_VIEWS.responsibility.layers).toContain("work-item");
  });

  it("puts the incident on TL and thus leaves the risk traffic light in place", async () => {
    // The decision from the header comment of `incidentLayer`, as a guard.
    // On TR the incident (92) displaced the risk traffic light (85) at
    // exactly the steps where something is happening right now — and the
    // "Risk & control" view would lose its main statement there.
    const { model } = await corpusModel(
      "repo-prd-sales-with-gateway",
      salesRiskControlData(),
      "risk-control",
    );
    const badges = model.elements.get("Task_offer")?.resolution.badges;
    expect(badges?.get("TL")?.layerId).toBe("incident");
    expect(badges?.get("TR")?.layerId).toBe("risk");
    expect(badges?.get("BR")?.layerId).toBe("finding");
  });

  it("does not hide the displaced measures badge", () => {
    // The budget allows only three badges at this step; the measures drop
    // out. The collective badge must then NAME them — a silently displaced
    // signal would be the worse half of the budget.
    return corpusModel(
      "repo-prd-sales-with-gateway",
      salesRiskControlData(),
      "risk-control",
    ).then(({ model }) => {
      const resolution = model.elements.get("Task_offer")?.resolution;
      expect(resolution?.overflow).toBeDefined();
      expect(
        resolution?.overflow?.suppressed.some(
          (entry) => entry.layerId === "work-item",
        ),
      ).toBe(true);
      expect(resolution?.descriptions.join(" ")).toContain("open actions");
    });
  });

  it("shows the measures where they are the main statement", async () => {
    // In the "Responsibility" view F16 only competes with RACI (54),
    // documents (48) and the line of defence (62) — here the badge is shown.
    const { model } = await corpusModel(
      "repo-prd-sales-with-gateway",
      salesRiskControlData(),
      "responsibility",
    );
    const badges = model.elements.get("Task_offer")?.resolution.badges;
    expect(
      [...(badges?.values() ?? [])].map((owned) => owned.layerId),
    ).toContain("work-item");
  });
});
