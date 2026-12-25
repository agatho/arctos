/// <reference lib="dom" />

import { describe, expect, it } from "vitest";

import {
  computeCoverage,
  computeEvidence,
  computeKri,
  isKriStale,
  KRI_STALE_FACTOR,
  computeFindings,
  computeFrameworkElement,
  computeIncidents,
  computeRetention,
  computeWorkItems,
  conformanceGate,
  personalDataStage,
  riskLevel,
  rollupRisk,
  summarizeFramework,
} from "../../src/grc/analysis";
import { describeQualificationGaps } from "../../src/grc/catalog";
import { buildGrcGraph } from "../../src/grc/graph";
import { buildOverlayModel } from "../../src/grc/engine";
import { viewById } from "../../src/grc/views";
import {
  AS_OF,
  iso,
  bankPrivacyData,
  goodsReceiptRetentionData,
  largeProcessData,
  largeProcessWithoutCoverage,
  laneRiskConcentrationData,
  orderRollupData,
  procurementComplianceData,
  salesRiskControlData,
} from "./fixtures";
import { corpusModel, corpusScene } from "./helpers";

const asOf = new Date(AS_OF);

/**
 * The computation cores of the functions from §3.12 — each against a real
 * corpus diagram and invented but plausible GRC data.
 */

describe("F1 — control coverage", () => {
  const data = salesRiskControlData();

  it("computes the ratio over residual risk scores, not over the control count", () => {
    const result = computeCoverage(data.elements["Task_offer"]);
    // 16 (ineffective control) + 9 (effective) = 25 in total, 9 covered.
    expect(result.totalScore).toBe(25);
    expect(result.coveredScore).toBe(9);
    expect(result.ratio).toBeCloseTo(0.36, 5);
    expect(result.controlCount).toBe(2);
    expect(result.effectiveControlCount).toBe(1);
  });

  it("reports the uncontrolled risk by name", () => {
    const result = computeCoverage(data.elements["Task_offer"]);
    expect(result.uncoveredRisks.map((risk) => risk.id)).toEqual(["risk-3"]);
  });

  it("classifies a high uncontrolled risk as uncovered regardless of the ratio", () => {
    const result = computeCoverage({
      risks: [
        { id: "a", title: "klein", residualScore: 1, controlIds: ["c1"] },
        { id: "b", title: "klein", residualScore: 1, controlIds: ["c1"] },
        { id: "c", title: "groß", residualScore: 15, controlIds: [] },
      ],
      controls: [{ id: "c1", title: "wirksam", effectiveness: "effective" }],
    });
    expect(result.stage).toBe("uncovered");
  });

  it("treats a risk without a control link as uncovered", () => {
    const result = computeCoverage(data.elements["Gateway_1"]);
    expect(result.stage).toBe("uncovered");
    expect(result.ratio).toBe(0);
  });

  it("reports the stage “no risk” without risks", () => {
    expect(computeCoverage(data.elements["Task_reject"]).stage).toBe("none");
    expect(computeCoverage(undefined).stage).toBe("none");
  });

  it("detects full coverage", () => {
    expect(computeCoverage(data.elements["Task_qualify"]).stage).toBe("full");
  });
});

describe("F2 — risk roll-up", () => {
  it("inherits the target process's risk at the call activity", async () => {
    const scene = await corpusScene("repo-seed-order-callactivity");
    const graph = buildGrcGraph(scene);
    const data = orderRollupData();
    const call = graph.shapes.get("CallActivity_OA_Touren");
    expect(call).toBeDefined();

    const profile = rollupRisk(graph, data, call!);
    expect(profile.count).toBe(3);
    expect(profile.maxResidual).toBe(20);
    expect(profile.origin).toBe("rolled-up");
    expect(profile.inheritedFrom).toContain("Tourenplanung");
  });

  it("shows the risk concentration of its activities at the lane", async () => {
    const scene = await corpusScene("synth-collaboration-pools-lanes");
    const graph = buildGrcGraph(scene);
    const data = laneRiskConcentrationData();

    const lane = graph.shapes.get("Lane_Genehmigung");
    expect(lane).toBeDefined();
    const profile = rollupRisk(graph, data, lane!);
    expect(profile.count).toBe(1);
    expect(profile.maxResidual).toBe(18);
    expect(profile.origin).toBe("rolled-up");
    expect(profile.inheritedFrom).toContain("Entscheiden");
  });

  it("aggregates over all lanes at the pool", async () => {
    const scene = await corpusScene("synth-collaboration-pools-lanes");
    const graph = buildGrcGraph(scene);
    const pool = graph.shapes.get("Participant_Bank");
    expect(pool).toBeDefined();
    const profile = rollupRisk(graph, laneRiskConcentrationData(), pool!);
    expect(profile.count).toBe(2);
    expect(profile.sumResidual).toBe(25);
  });

  it("leaves an element without children unchanged", async () => {
    const scene = await corpusScene("synth-collaboration-pools-lanes");
    const graph = buildGrcGraph(scene);
    const leaf = graph.shapes.get("Task_Bank_Entscheiden");
    expect(leaf).toBeDefined();
    const profile = rollupRisk(graph, laneRiskConcentrationData(), leaf!);
    expect(profile.origin).toBe("own");
    expect(profile.count).toBe(1);
  });

  it("colours the call activity by the inherited coverage", async () => {
    const scene = await corpusScene("repo-seed-order-callactivity");
    const model = buildOverlayModel(scene, orderRollupData(), {
      view: viewById("risk-control"),
    });
    const decoration = model.elements.get("CallActivity_OA_Touren");
    const shape = decoration?.resolution.shape;
    // The target process is 35 % covered → partial, with the note "inherited".
    expect(shape?.signal.tone).toBe("warn");
    expect(shape?.signal.describe).toMatch(/inherited from “Tourenplanung”/);
  });

  it("uses the existing traffic-light thresholds", () => {
    expect(riskLevel(16)).toBe("high");
    expect(riskLevel(15)).toBe("high");
    expect(riskLevel(9)).toBe("medium");
    expect(riskLevel(8)).toBe("low");
  });
});

describe("F4 — evidence due dates", () => {
  const data = procurementComplianceData();

  it("classifies fresh evidence as current", () => {
    const result = computeEvidence(data.elements["Task_pr"], asOf);
    expect(result.stage).toBe("fresh");
    expect(result.ageDays).toBe(20);
  });

  it("detects a due date within 30 days", () => {
    const result = computeEvidence(data.elements["Task_approve_pr"], asOf);
    expect(result.stage).toBe("due");
    expect(result.daysUntilDue).toBe(21);
  });

  it("detects overdue state with the number of days", () => {
    const result = computeEvidence(data.elements["Task_rfq"], asOf);
    expect(result.stage).toBe("overdue");
    expect(result.daysUntilDue).toBe(-135);
  });

  it("keeps “never provided” as a stage separate from “very overdue”", () => {
    const result = computeEvidence(data.elements["Task_po"], asOf);
    expect(result.stage).toBe("never");
    expect(result.withoutEvidence.map((control) => control.id)).toEqual([
      "c-po-1",
    ]);
  });
});

describe("A3 — findings with due dates", () => {
  it("counts open, overdue, due soon and critical separately", () => {
    const result = computeFindings(
      salesRiskControlData().elements["Task_offer"],
      asOf,
    );
    expect(result.open).toBe(2);
    expect(result.overdue).toBe(1);
    expect(result.dueSoon).toBe(1);
    expect(result.critical).toBe(1);
    expect(result.stage).toBe("overdue");
  });

  it("ignores closed findings", () => {
    const result = computeFindings(
      {
        findings: [
          { id: "x", title: "erledigt", severity: "high", status: "closed" },
        ],
      },
      asOf,
    );
    expect(result.stage).toBe("none");
  });
});

describe("F10 — retention and deletion", () => {
  const data = goodsReceiptRetentionData();

  it("classifies short periods as needing management", () => {
    const result = computeRetention(data.elements["Task_WE_Annahme"]?.ropa);
    expect(result.months).toBe(3);
    expect(result.stage).toBe("short");
    expect(result.categories).toContain("Fahrerdaten");
  });

  it("detects long commercial-law periods", () => {
    const result = computeRetention(data.elements["Task_WE_Sortierung"]?.ropa);
    expect(result.stage).toBe("long");
    expect(result.basis).toBe("§ 257 HGB");
  });

  it("distinguishes personal data and special category", () => {
    expect(personalDataStage(undefined)).toBe("none");
    expect(personalDataStage(data.elements["Task_WE_Annahme"]?.ropa)).toBe(
      "personal",
    );
    expect(
      personalDataStage({
        isProcessingActivity: true,
        dataCategories: [
          { id: "g", title: "Gesundheit", isSpecialCategory: true },
        ],
      }),
    ).toBe("special");
  });
});

describe("F7 — gatekeeper of the conformance heatmap", () => {
  it("releases the heatmap only with a stated coverage ratio", () => {
    const gate = conformanceGate(largeProcessData());
    expect(gate.available).toBe(true);
    expect(gate.note).toContain("87%");
    expect(gate.note).toContain("not mapped");
  });

  it("refuses the heatmap without a ratio — with a reason", () => {
    const gate = conformanceGate(largeProcessWithoutCoverage());
    expect(gate.available).toBe(false);
    expect(gate.note).toMatch(/coverage ratio/);
  });
});

describe("F8 — framework coverage", () => {
  const data = procurementComplianceData();

  it("evaluates the relevant requirements per element", () => {
    const result = computeFrameworkElement(
      data.elements["Task_rfq"],
      data.diagram?.framework,
    );
    expect(result.stage).toBe("gap");
    expect(result.relevant).toHaveLength(1);
  });

  it("counts per requirement, not per link — a gap covers nothing up", () => {
    const summary = summarizeFramework(data, data.diagram?.framework);
    expect(summary).toBeDefined();
    // A.5.19 covered, A.5.20 (linked twice: partial + covered) partial,
    // A.5.21 gap.
    expect(summary?.requirements).toBe(3);
    expect(summary?.covered).toBe(1);
    expect(summary?.partial).toBe(1);
    expect(summary?.gaps).toBe(1);
    expect(summary?.gapRequirements).toEqual(["A.5.21"]);
    expect(summary?.coverageRatio).toBeCloseTo(1 / 3, 5);
  });

  it("filters to the selected requirements", () => {
    const result = computeFrameworkElement(data.elements["Task_pr"], {
      frameworkId: "iso27001",
      requirementRefs: ["A.8"],
    });
    expect(result.stage).toBe("none");
  });
});

/* ------------------------------------------------------------------ *
 * [ARCTOS-FULL-2026-08-31 · OP-004] F14 — incidents at the step
 * ------------------------------------------------------------------ */

describe("F14 — incidents at the step", () => {
  const data = salesRiskControlData();

  it("counts ongoing and closed separately", () => {
    const result = computeIncidents(data.elements["Task_offer"]);
    expect(result.total).toBe(2);
    expect(result.open).toBe(1);
    expect(result.stage).toBe("critical");
  });

  it("does NOT make a closed incident disappear", () => {
    // The step that was cleaned up must not look like the one where there
    // never was anything. It changes its level, not its visibility.
    const result = computeIncidents({
      incidents: [
        {
          id: "i1",
          title: "Datenabfluss",
          severity: "critical",
          isOpen: false,
        },
      ],
    });
    expect(result.stage).toBe("closed");
    expect(result.total).toBe(1);
    expect(result.open).toBe(0);
  });

  it("takes the most severe ONGOING one, not the most severe overall", () => {
    const result = computeIncidents({
      incidents: [
        { id: "alt", title: "alt", severity: "critical", isOpen: false },
        { id: "neu", title: "neu", severity: "medium", isOpen: true },
      ],
    });
    expect(result.worst?.id).toBe("neu");
    expect(result.stage).toBe("open");
  });

  it("raises to `critical` as soon as an ongoing incident is high or critical", () => {
    const result = computeIncidents({
      incidents: [{ id: "i", title: "x", severity: "high", isOpen: true }],
    });
    expect(result.stage).toBe("critical");
  });

  it("also counts reportable data breaches", () => {
    const result = computeIncidents(data.elements["Task_offer"]);
    expect(result.dataBreaches).toBe(1);
  });

  it("reports nothing without incidents", () => {
    expect(computeIncidents(undefined).stage).toBe("none");
    expect(computeIncidents({}).stage).toBe("none");
  });

  it("is deterministic for equal severity", () => {
    // Otherwise the picture would depend on the order of the database rows.
    const items = [
      { id: "b", title: "B", severity: "high" as const, isOpen: true },
      { id: "a", title: "A", severity: "high" as const, isOpen: true },
    ];
    expect(computeIncidents({ incidents: items }).worst?.id).toBe("a");
    expect(
      computeIncidents({ incidents: [...items].reverse() }).worst?.id,
    ).toBe("a");
  });
});

/* ------------------------------------------------------------------ *
 * [ARCTOS-FULL-2026-08-31 · OP-005] F16 — open measures
 * ------------------------------------------------------------------ */

describe("F16 — open measures with due dates", () => {
  const data = salesRiskControlData();

  it("separates overdue, due soon and without due date", () => {
    const result = computeWorkItems(data.elements["Task_offer"], asOf);
    expect(result.open).toBe(3);
    expect(result.overdue).toBe(1);
    expect(result.dueSoon).toBe(1);
    expect(result.withoutDueDate).toBe(1);
    expect(result.stage).toBe("overdue");
  });

  it("names the oldest overdue item in days", () => {
    const result = computeWorkItems(data.elements["Task_offer"], asOf);
    expect(Math.round(result.daysUntilDue ?? 0)).toBe(-12);
  });

  it("counts a measure without a due date instead of hiding it", () => {
    // It shows up in no due-date list and would look green in every traffic
    // light. That is exactly why it is counted.
    const result = computeWorkItems(
      { workItems: [{ id: "w", title: "ohne Frist" }] },
      asOf,
    );
    expect(result.withoutDueDate).toBe(1);
    expect(result.stage).toBe("open");
    expect(result.daysUntilDue).toBeUndefined();
  });

  it("treats an unreadable date as a missing due date, not as due today", () => {
    const result = computeWorkItems(
      { workItems: [{ id: "w", title: "x", dueAt: "irgendwann" }] },
      asOf,
    );
    expect(result.withoutDueDate).toBe(1);
    expect(result.overdue).toBe(0);
    expect(result.dueSoon).toBe(0);
  });

  it("reports nothing without measures", () => {
    expect(computeWorkItems(undefined, asOf).stage).toBe("none");
    expect(computeWorkItems({}, asOf).stage).toBe("none");
  });
});

/* ------------------------------------------------------------------ *
 * [ARCTOS-FULL-2026-08-31 · OP-010] F17 — breakdown per role
 * ------------------------------------------------------------------ */

describe("F17 — breakdown per role", () => {
  it("names only the roles with a gap, largest first", () => {
    const gaps = describeQualificationGaps([
      {
        role: { id: "a", name: "Sachbearbeitung" },
        memberCount: 25,
        trainedCount: 23,
        acknowledgedCount: 25,
        isLaneRole: true,
      },
      {
        role: { id: "b", name: "Buchhaltung" },
        memberCount: 8,
        trainedCount: 3,
        acknowledgedCount: 8,
        isLaneRole: false,
      },
    ]);
    expect(gaps).toEqual([
      "Buchhaltung — 5 of 8 without mandatory training",
      "Sachbearbeitung — 2 of 25 without mandatory training",
    ]);
  });

  it("stays silent about a fully trained role", () => {
    // A list in which every line says "12 of 12" hides the one that does not.
    expect(
      describeQualificationGaps([
        {
          role: { id: "a", name: "A" },
          memberCount: 12,
          trainedCount: 12,
          acknowledgedCount: 12,
          isLaneRole: true,
        },
      ]),
    ).toEqual([]);
  });

  it("does not turn a missing obligation into a gap", () => {
    // Without mandatory training `trainedCount` is missing entirely. Turning
    // that into "12 of 12 without training" would be a finding the data does
    // not support.
    expect(
      describeQualificationGaps([
        {
          role: { id: "a", name: "A" },
          memberCount: 12,
          isLaneRole: true,
        },
      ]),
    ).toEqual([]);
  });

  it("names both gaps of a role in one clause", () => {
    expect(
      describeQualificationGaps([
        {
          role: { id: "a", name: "A" },
          memberCount: 10,
          trainedCount: 7,
          acknowledgedCount: 2,
          isLaneRole: true,
        },
      ]),
    ).toEqual([
      "A — 3 of 10 without mandatory training, 8 of 10 without acknowledgement",
    ]);
  });

  it("is independent of the input order", () => {
    const entries = [
      {
        role: { id: "a", name: "A" },
        memberCount: 10,
        trainedCount: 5,
        isLaneRole: true,
      },
      {
        role: { id: "b", name: "B" },
        memberCount: 10,
        trainedCount: 5,
        isLaneRole: false,
      },
    ];
    expect(describeQualificationGaps(entries)).toEqual(
      describeQualificationGaps([...entries].reverse()),
    );
  });

  it("ends up in the lane's description — the panel of this layer", async () => {
    const { model } = await corpusModel(
      "synth-collaboration-pools-lanes",
      bankPrivacyData(),
      "privacy",
    );
    const text = model.elements
      .get("Lane_Sachbearbeitung")
      ?.descriptions.join(" ");
    expect(text).toContain("Buchhaltung — 5 of 8 without mandatory training");
    expect(text).toContain(
      "Sachbearbeitung — 2 of 25 without mandatory training",
    );
  });
});

/* ------------------------------------------------------------------ *
 * [ARCTOS-FULL-2026-08-31 · OP-008] F15 — KRI threshold traffic light
 * ------------------------------------------------------------------ */

describe("F15 — KRI threshold traffic light", () => {
  const kri = (over: Record<string, unknown> = {}) => ({
    id: "k1",
    title: "Ausfallquote",
    direction: "asc" as const,
    ...over,
  });

  it("shows red when an indicator is above the red threshold", () => {
    const result = computeKri({ kris: [kri({ alert: "red" })] }, asOf);
    expect(result.stage).toBe("critical");
    expect(result.red).toBe(1);
  });

  it("does not turn an indicator WITHOUT thresholds into green", () => {
    // Measured on the running schema: `current_alert_status` is `green`
    // although not a single threshold is configured (NOT NULL DEFAULT). A
    // green dot here would be an all-clear derived from missing data.
    // Freshly measured — the gap is exclusively the missing threshold.
    const result = computeKri(
      {
        kris: [
          kri({ alert: undefined, frequency: "monthly", measuredAt: iso(-3) }),
        ],
      },
      asOf,
    );
    expect(result.stage).toBe("unset");
    expect(result.withoutThresholds).toBe(1);
  });

  it("does not turn a stale measurement into green", () => {
    // Also measured: an indicator with a monthly cadence and a 240-day-old
    // measurement is `green` in the database.
    const result = computeKri(
      {
        kris: [
          kri({ alert: "green", frequency: "monthly", measuredAt: iso(-240) }),
        ],
      },
      asOf,
    );
    expect(result.stage).toBe("stale");
    expect(result.stale).toBe(1);
  });

  it("lets one missed cadence pass, two not", () => {
    // One missed cadence is operational noise, two are a gap.
    const fresh = kri({
      alert: "green",
      frequency: "monthly",
      measuredAt: iso(-45),
    });
    const old = kri({
      alert: "green",
      frequency: "monthly",
      measuredAt: iso(-30 * KRI_STALE_FACTOR - 1),
    });
    expect(isKriStale(fresh, asOf)).toBe(false);
    expect(isKriStale(old, asOf)).toBe(true);
  });

  it("names a never-measured indicator explicitly", () => {
    const result = computeKri({ kris: [kri({ alert: "green" })] }, asOf);
    expect(result.neverMeasured).toBe(1);
    expect(result.stage).toBe("stale");
  });

  it("does NOT say “stale” without a known cadence", () => {
    // Choosing an expectation nobody agreed on would be an invented deadline.
    expect(isKriStale(kri({ measuredAt: iso(-5000) }), asOf)).toBe(false);
  });

  it("lets red win over unset and unset over yellow", () => {
    expect(
      computeKri(
        {
          kris: [
            kri({
              id: "a",
              alert: "yellow",
              frequency: "monthly",
              measuredAt: iso(-3),
            }),
            kri({ id: "b", frequency: "monthly", measuredAt: iso(-3) }),
          ],
        },
        asOf,
      ).stage,
    ).toBe("unset");
    expect(
      computeKri(
        {
          kris: [
            kri({ id: "a", alert: "yellow" }),
            kri({ id: "b", alert: "red" }),
          ],
        },
        asOf,
      ).stage,
    ).toBe("critical");
  });

  it("reports green only when everything is measured AND has thresholds", () => {
    const result = computeKri(
      {
        kris: [
          kri({ alert: "green", frequency: "monthly", measuredAt: iso(-3) }),
        ],
      },
      asOf,
    );
    expect(result.stage).toBe("ok");
  });

  it("reports nothing without indicators", () => {
    expect(computeKri(undefined, asOf).stage).toBe("none");
  });
});
