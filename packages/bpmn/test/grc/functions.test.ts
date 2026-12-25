/// <reference lib="dom" />

import { describe, expect, it } from "vitest";

import {
  buildGrcGraph,
  onCommonPath,
  reachableFrom,
} from "../../src/grc/graph";
import { computeSod } from "../../src/grc/sod";
import { computeTrustBoundaries } from "../../src/grc/trust";
import { formatMinutes, simulateOutage } from "../../src/grc/outage";
import { flowWidth } from "../../src/grc/catalog";
import { createBpmnText } from "../../src/i18n/text";
import {
  bankPrivacyData,
  bankSodData,
  procurementSodData,
  salesRiskControlData,
  tourOutageData,
} from "./fixtures";
import { corpusScene } from "./helpers";

/**
 * F3, F5, F6 — the three functions that work on the graph structure.
 * Each against a real corpus diagram.
 */

describe("F3 — segregation of duties", () => {
  it("finds the conflict of two tasks of the same role on the same path", async () => {
    const scene = await corpusScene("repo-prd-procurement");
    const graph = buildGrcGraph(scene);
    const result = computeSod(graph, procurementSodData());

    const involved = result.conflicts.map((conflict) =>
      [conflict.a.elementId, conflict.b.elementId].sort().join("+"),
    );
    expect(involved).toContain("Task_approve_pr+Task_po");
    const conflict = result.conflicts[0];
    expect(conflict?.severity).toBe("critical");
    expect(conflict?.describe).toMatch(/Segregation-of-duties conflict/);
    expect(conflict?.describe).toMatch(/IDW PS 261/);
  });

  it("reports the conflict at both ends", async () => {
    const scene = await corpusScene("repo-prd-procurement");
    const graph = buildGrcGraph(scene);
    const result = computeSod(graph, procurementSodData());

    expect(result.involved.get("Task_po")?.length).toBeGreaterThan(0);
    expect(result.involved.get("Task_approve_pr")?.length).toBeGreaterThan(0);
  });

  it("finds conflicts across lane boundaries too", async () => {
    const scene = await corpusScene("synth-collaboration-pools-lanes");
    const graph = buildGrcGraph(scene);
    const result = computeSod(graph, bankSodData());

    const conflict = result.conflicts[0];
    expect(conflict).toBeDefined();
    expect([conflict?.a.laneName, conflict?.b.laneName].sort()).toEqual([
      "Kreditentscheidung",
      "Sachbearbeitung",
    ]);
  });

  it("reports nothing without a rule set", async () => {
    const scene = await corpusScene("repo-prd-procurement");
    const graph = buildGrcGraph(scene);
    const result = computeSod(graph, {
      computedAt: "2026-03-01T00:00:00Z",
      elements: {},
    });
    expect(result.conflicts).toHaveLength(0);
  });

  it("checks reachability — separate branches are no conflict", async () => {
    const scene = await corpusScene("repo-prd-sales-with-gateway");
    const graph = buildGrcGraph(scene);
    // "Create quote" and "Send rejection" lie in separate branches of the
    // exclusive gateway: they never occur together.
    expect(onCommonPath(graph, "Task_offer", "Task_reject")).toBe(false);
    expect(onCommonPath(graph, "Task_qualify", "Task_offer")).toBe(true);

    const result = computeSod(graph, {
      ...salesRiskControlData(),
      diagram: {
        sodRules: [
          {
            id: "r",
            roleAId: "role-vertrieb",
            roleBId: "role-vertrieb",
            severity: "high",
          },
        ],
      },
    });
    const pairs = result.conflicts.map((conflict) =>
      [conflict.a.elementId, conflict.b.elementId].sort().join("+"),
    );
    expect(pairs).not.toContain("Task_offer+Task_reject");
  });

  it("detects self-control in the first line of defence", async () => {
    const scene = await corpusScene("synth-collaboration-pools-lanes");
    const graph = buildGrcGraph(scene);
    const result = computeSod(graph, bankSodData());

    expect(result.selfControls).toHaveLength(1);
    expect(result.selfControls[0]?.elementId).toBe("Task_Bank_Pruefen");
    expect(result.selfControls[0]?.describe).toMatch(/Self-control/);
  });
});

describe("F5 — data flow across trust boundaries", () => {
  it("detects the transition into the lane of a provider in a third country", async () => {
    const scene = await corpusScene("synth-collaboration-pools-lanes");
    const graph = buildGrcGraph(scene);
    const result = computeTrustBoundaries(graph, bankPrivacyData());

    const crossing = result.byEdgeId.get("Flow_B2");
    expect(crossing).toBeDefined();
    expect(crossing?.reason).toBe("third-country");
    expect(crossing?.country).toBe("US");
    expect(crossing?.toParty).toBe("ScoreWorks Inc.");
    expect(crossing?.personalData).toBe(true);
    expect(crossing?.describe).toMatch(/No transfer safeguard/);
  });

  it("also treats the move into an external pool as a boundary", async () => {
    const scene = await corpusScene("synth-collaboration-pools-lanes");
    const graph = buildGrcGraph(scene);
    const result = computeTrustBoundaries(graph, bankPrivacyData());

    expect(result.byEdgeId.has("MessageFlow_1")).toBe(true);
  });

  it("reports nothing within the same lane", async () => {
    const scene = await corpusScene("synth-collaboration-pools-lanes");
    const graph = buildGrcGraph(scene);
    const result = computeTrustBoundaries(graph, bankPrivacyData());
    expect(result.byEdgeId.has("Flow_B1")).toBe(false);
  });

  it("reports nothing without lane data instead of guessing", async () => {
    const scene = await corpusScene("synth-collaboration-pools-lanes");
    const graph = buildGrcGraph(scene);
    const result = computeTrustBoundaries(graph, {
      computedAt: "2026-03-01T00:00:00Z",
      elements: {},
    });
    expect(result.crossings).toHaveLength(0);
  });

  it("marks special categories separately", async () => {
    const scene = await corpusScene("synth-collaboration-pools-lanes");
    const graph = buildGrcGraph(scene);
    const result = computeTrustBoundaries(graph, bankPrivacyData());
    const crossing = result.byEdgeId.get("Flow_B2");
    expect(crossing?.specialCategory).toBe(true);
    expect(crossing?.describe).toMatch(/Special categories/);
  });
});

describe("F6 — outage simulation", () => {
  it("marks directly affected and blocked steps", async () => {
    const scene = await corpusScene("repo-seed-tour-planning");
    const graph = buildGrcGraph(scene);
    const result = simulateOutage(graph, tourOutageData());

    expect(result).toBeDefined();
    expect(result?.steps.get("Task_TP_Route")?.state).toBe("affected");
    // "Dispatch vehicles" has a documented fallback procedure.
    expect(result?.steps.get("Task_TP_Dispo")?.state).toBe("workaround");
    expect(result?.affectedCount).toBe(1);
    expect(result?.workaroundCount).toBe(1);
  });

  it("blocks downstream steps without a fallback procedure", async () => {
    const scene = await corpusScene("repo-seed-tour-planning");
    const graph = buildGrcGraph(scene);
    const data = tourOutageData();
    const withoutWorkaround = {
      ...data,
      elements: {
        ...data.elements,
        Task_TP_Dispo: {
          ...data.elements["Task_TP_Dispo"],
          bia: { criticality: "high" as const, mtpdMinutes: 480 },
        },
      },
    };
    const result = simulateOutage(graph, withoutWorkaround);
    expect(result?.steps.get("Task_TP_Dispo")?.state).toBe("blocked");
    expect(result?.blockedCount).toBeGreaterThanOrEqual(1);
  });

  it("computes the MTPD breaking point from the shortest affected MTPD", async () => {
    const scene = await corpusScene("repo-seed-tour-planning");
    const graph = buildGrcGraph(scene);
    const result = simulateOutage(graph, tourOutageData());

    expect(result?.mtpdMinutes).toBe(240);
    expect(result?.mtpdElementId).toBe("Task_TP_Route");
    expect(result?.minutesToBreach).toBe(105);
    expect(result?.summary).toMatch(/breaking point in 1 h 45 min/);
  });

  it("reports an already exceeded deadline as such", async () => {
    const scene = await corpusScene("repo-seed-tour-planning");
    const graph = buildGrcGraph(scene);
    const data = tourOutageData();
    const result = simulateOutage(graph, {
      ...data,
      diagram: {
        ...data.diagram,
        outage: {
          assetId: "asset-dispo",
          assetName: "DispoSuite",
          elapsedMinutes: 400,
        },
      },
    });
    expect(result?.minutesToBreach).toBe(-160);
    expect(result?.summary).toMatch(/exceeded for/);
  });

  it("returns no result without a scenario", async () => {
    const scene = await corpusScene("repo-seed-tour-planning");
    const graph = buildGrcGraph(scene);
    expect(
      simulateOutage(graph, {
        computedAt: "2026-03-01T00:00:00Z",
        elements: {},
      }),
    ).toBeUndefined();
  });

  it("formats durations readably, with the units from the catalogue", () => {
    expect(formatMinutes(45)).toBe("45 min");
    expect(formatMinutes(240)).toBe("4 h");
    expect(formatMinutes(135)).toBe("2 h 15 min");
    expect(formatMinutes(2880)).toBe("2 d");
    expect(formatMinutes(3000)).toBe("2 d 2 h");
    // A host language brings its own unit symbols; the structure stays.
    const host = createBpmnText((key) =>
      key === "grc.duration.unit.days" ? "T" : undefined,
    );
    expect(formatMinutes(2880, host)).toBe("2 T");
    expect(formatMinutes(3000, host)).toBe("2 T 2 h");
  });
});

describe("Graph helpers", () => {
  it("reaches all downstream elements", async () => {
    const scene = await corpusScene("repo-prd-sales-with-gateway");
    const graph = buildGrcGraph(scene);
    const reachable = reachableFrom(graph, "Task_qualify");
    expect([...reachable].sort()).toEqual(
      ["End_1", "Gateway_1", "Task_offer", "Task_reject"].sort(),
    );
  });
});

describe("Edge width from frequency", () => {
  it("grows logarithmically and stays within bounds", () => {
    expect(flowWidth(0)).toBe(1.5);
    expect(flowWidth(100)).toBeGreaterThan(flowWidth(10));
    expect(flowWidth(100_000)).toBeLessThanOrEqual(6);
  });
});
