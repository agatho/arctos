// [ARCTOS-FULL-2026-08-31 / WP6 - S05-09]
//
// Output validation. The audit counted: 18 of 23 routes passed
// `JSON.parse(cleaned)` through to the client unchanged. The examples from
// the finding are reproduced here as test cases.

import { describe, expect, it } from "vitest";
import {
  diagramHintsSchema,
  vendorClassificationSchema,
  regulatoryRelevanceSchema,
  icsControlSuggestionsSchema,
  rcmGapsSchema,
  soaGapArraySchema,
  maturityRoadmapArraySchema,
  copilotAnswerSchema,
  parseJsonArray,
} from "../src/output-schemas";

describe("optimize-diagram (the example from S05-09)", () => {
  it("rejects severity 'kritisch!!!'", () => {
    const r = diagramHintsSchema.safeParse({
      hints: [
        { severity: "kritisch!!!", kind: "gateway", message: "zusammenlegen" },
      ],
    });
    expect(r.success).toBe(false);
  });

  it("accepts the three permitted levels", () => {
    for (const severity of ["info", "warning", "error"]) {
      const r = diagramHintsSchema.safeParse({
        hints: [{ severity, kind: "k", message: "m" }],
      });
      expect(r.success).toBe(true);
    }
  });
});

describe("tprm/classify — DORA criticality against the enum", () => {
  it("rejects an invented level", () => {
    const r = vendorClassificationSchema.safeParse({
      category: "cloud_provider",
      tier: "systemkritisch",
      doraCriticalIctCandidate: true,
      lksgTier1Candidate: false,
      rationale: "x",
    });
    expect(r.success).toBe(false);
  });

  it("rejects an invented category", () => {
    const r = vendorClassificationSchema.safeParse({
      category: "quantum_provider",
      tier: "critical",
      doraCriticalIctCandidate: true,
      lksgTier1Candidate: false,
      rationale: "x",
    });
    expect(r.success).toBe(false);
  });

  it("accepts a correct classification", () => {
    const r = vendorClassificationSchema.safeParse({
      category: "cloud_provider",
      tier: "critical",
      doraCriticalIctCandidate: true,
      lksgTier1Candidate: false,
      rationale: "Betreibt die Kernbankplattform.",
    });
    expect(r.success).toBe(true);
  });
});

describe("regulatory-relevance-scorer — no placeholder any more", () => {
  it("rejects a reply without relevanceScore", () => {
    expect(
      regulatoryRelevanceSchema.safeParse({
        reasoning: "irgendwas",
        affectedModules: [],
      }).success,
    ).toBe(false);
  });

  it("rejects NaN (the old clamping let NaN through)", () => {
    // Math.max(0, Math.min(100, NaN)) === NaN — the value went into the column.
    expect(
      regulatoryRelevanceSchema.safeParse({
        relevanceScore: Number.NaN,
        reasoning: "x",
        affectedModules: [],
      }).success,
    ).toBe(false);
  });

  it("rejects values outside 0..100", () => {
    for (const relevanceScore of [-1, 101, 1000]) {
      expect(
        regulatoryRelevanceSchema.safeParse({
          relevanceScore,
          reasoning: "x",
          affectedModules: [],
        }).success,
      ).toBe(false);
    }
  });

  it("rejects an empty rationale", () => {
    expect(
      regulatoryRelevanceSchema.safeParse({
        relevanceScore: 50,
        reasoning: "",
        affectedModules: [],
      }).success,
    ).toBe(false);
  });

  it("rejects unknown modules", () => {
    expect(
      regulatoryRelevanceSchema.safeParse({
        relevanceScore: 50,
        reasoning: "x",
        affectedModules: ["ERM", "QUANTUM"],
      }).success,
    ).toBe(false);
  });

  it("has NO default for relevanceScore", () => {
    // That was exactly the defect: on a parse error, 50 was written.
    const r = regulatoryRelevanceSchema.safeParse({
      reasoning: "Unable to parse AI response",
      affectedModules: [],
    });
    expect(r.success).toBe(false);
  });

  it("accepts a usable score", () => {
    const r = regulatoryRelevanceSchema.safeParse({
      relevanceScore: 82,
      reasoning: "NIS2 betrifft die Betreiberpflichten dieser Organisation.",
      affectedModules: ["ISMS", "ERM"],
    });
    expect(r.success).toBe(true);
    expect(r.data?.relevanceScore).toBe(82);
  });
});

describe("Further persisting paths", () => {
  it("rcm-gap: requires a UUID as riskId", () => {
    expect(
      rcmGapsSchema.safeParse({
        gaps: [
          {
            riskId: "risiko-42",
            gapType: "unmitigated",
            severity: "high",
            recommendation: "x",
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("soa-gap: rejects an unknown gapType", () => {
    expect(
      soaGapArraySchema.safeParse([
        {
          controlRef: "A.5.1",
          gapType: "teilweise",
          confidence: 80,
          priority: "high",
        },
      ]).success,
    ).toBe(false);
  });

  it("maturity-roadmap: rejects levels outside 1..5", () => {
    expect(
      maturityRoadmapArraySchema.safeParse([
        {
          domain: "A.5",
          currentLevel: 0,
          targetLevel: 9,
          title: "t",
          effort: "M",
          effortFteMonths: 1,
          priority: 5,
          quarter: "Q1",
          isQuickWin: false,
        },
      ]).success,
    ).toBe(false);
  });

  it("ics-controls: rejects an unknown frequency", () => {
    expect(
      icsControlSuggestionsSchema.safeParse({
        suggestions: [
          {
            title: "t",
            controlType: "preventive",
            frequency: "immer",
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("copilot: requires a non-empty answer", () => {
    expect(copilotAnswerSchema.safeParse({ answer: "" }).success).toBe(false);
    expect(copilotAnswerSchema.safeParse({ answer: "ok" }).success).toBe(true);
  });
});

describe("parseJsonArray", () => {
  it("reads a bare array", () => {
    expect(parseJsonArray('[{"a":1}]')).toEqual([{ a: 1 }]);
  });
  it("reads an array from a Markdown fence", () => {
    expect(parseJsonArray('```json\n[{"a":1}]\n```')).toEqual([{ a: 1 }]);
  });
  it("returns null for garbage", () => {
    expect(parseJsonArray("Entschuldigung, ich kann das nicht.")).toBeNull();
  });

  // [CodeQL js/polynomial-redos] The three cases above never reach the
  // extraction line: the bare and the fenced array already parse in the
  // `try`, and the garbage case has no bracket. Only an array IN THE MIDDLE
  // of running text falls into the `catch` branch and runs through the
  // changed line.
  it("reads an array from surrounding prose", () => {
    expect(parseJsonArray('Here you go: [{"a":1}] hope that helps')).toEqual([
      { a: 1 },
    ]);
  });

  it("reads up to the last closing bracket when there are several", () => {
    // The old greedy regex likewise stretched to the LAST `]`.
    // This case pins that equivalence down instead of merely asserting it.
    expect(parseJsonArray("Text [1, [2, 3]] Ende")).toEqual([1, [2, 3]]);
  });

  it("returns null for an opening bracket without a closing one", () => {
    expect(parseJsonArray("Ich beginne mit [ und hoere dann auf")).toBeNull();
  });

  it("returns null when the closing bracket comes before the opening one", () => {
    expect(parseJsonArray("] kommt vor [")).toBeNull();
  });

  // Time bound, not a behaviour test. The old regex needed ~1.1 s on this
  // input (measured: 20k -> 186 ms, 40k -> 734 ms, 50k -> 1124 ms — cleanly
  // quadratic), the linear version ~4 ms. The budget is set so that the old
  // version reliably breaks it and the new one has ~50x headroom.
  // The input is four times the measured 50k and the budget 5 s: the old,
  // quadratic version needs about 18 s for it, the linear one milliseconds.
  // A budget of 250 ms at 50k failed on a loaded CI runner (2 s measured)
  // although nothing had changed.
  it("stays within the time budget for 200,000 opening brackets", () => {
    const pathological = "[".repeat(200_000);
    const started = performance.now();
    expect(parseJsonArray(pathological)).toBeNull();
    expect(performance.now() - started).toBeLessThan(5000);
  });
});
