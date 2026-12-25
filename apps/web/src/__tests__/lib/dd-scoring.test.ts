// [OP-491] Scoring, rating and run comparison of due-diligence sessions
// (lib/tprm/dd-scoring.ts) — the functions behind GET /dd-sessions/:id/results.

import { describe, it, expect } from "vitest";
import {
  DD_RATING_THRESHOLDS,
  compareDdRuns,
  rateDdAssessment,
  scoreDdSession,
  type DdSectionScore,
} from "@/lib/tprm/dd-scoring";

const SECTIONS = [
  { id: "s-b", titleDe: "Betrieb", titleEn: "Operations", sortOrder: 1 },
  { id: "s-a", titleDe: "Zugang", titleEn: "Access", sortOrder: 0 },
];

function question(
  id: string,
  sectionId: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    sectionId,
    questionType: "yes_no",
    questionDe: `Frage ${id}`,
    questionEn: `Question ${id}`,
    options: [
      { value: "yes", labelDe: "Ja", labelEn: "Yes", score: 10 },
      { value: "no", labelDe: "Nein", labelEn: "No", score: 0 },
    ],
    maxScore: 10,
    isEvidenceRequired: false,
    ...overrides,
  };
}

function response(questionId: string, score: number | null, answer = {}) {
  return {
    questionId,
    answerText: null,
    answerChoice: null,
    answerNumber: null,
    answerDate: null,
    answerBoolean: null,
    score,
    ...answer,
  };
}

describe("scoreDdSession", () => {
  const questions = [
    question("q1", "s-a"),
    question("q2", "s-a", { isEvidenceRequired: true }),
    question("q3", "s-b", { questionType: "text", maxScore: 0 }),
    question("q4", "s-b", { maxScore: 5 }),
  ];

  it("lists every question, not only the gaps, in section order", () => {
    const r = scoreDdSession({
      sections: SECTIONS,
      questions,
      responses: [
        response("q1", 10, { answerBoolean: true }),
        response("q2", 10, { answerBoolean: true }),
        response("q3", null, { answerText: "We rotate keys yearly." }),
        response("q4", 5, { answerBoolean: true }),
      ],
      evidence: [{ questionId: "q2" }],
    });
    expect(r.sections.map((s) => s.sectionId)).toEqual(["s-a", "s-b"]);
    expect(r.sections.flatMap((s) => s.questions.map((q) => q.id))).toEqual([
      "q1",
      "q2",
      "q3",
      "q4",
    ]);
    expect(r.totalScore).toBe(25);
    expect(r.totalMaxScore).toBe(25);
    expect(r.percent).toBe(100);
    expect(r.gapCount).toBe(0);
    expect(r.missingEvidenceCount).toBe(0);
    const q3 = r.sections[1]!.questions[0]!;
    expect(q3.answer).toEqual({ answerText: "We rotate keys yearly." });
    expect(q3.isGap).toBe(false);
    // Option scores stay internal; labels are kept for the answer display.
    expect(r.sections[0]!.questions[0]!.options[0]).toEqual({
      value: "yes",
      labelDe: "Ja",
      labelEn: "Yes",
    });
  });

  it("marks a gap as score below max and an unanswered question as a gap", () => {
    const r = scoreDdSession({
      sections: SECTIONS,
      questions,
      responses: [response("q1", 0, { answerBoolean: false })],
      evidence: [],
    });
    const byId = new Map(
      r.sections.flatMap((s) => s.questions).map((q) => [q.id, q]),
    );
    expect(byId.get("q1")!.isGap).toBe(true);
    expect(byId.get("q2")!.isGap).toBe(true);
    expect(byId.get("q2")!.answer).toBeNull();
    // A question without points is never a gap.
    expect(byId.get("q3")!.isGap).toBe(false);
    expect(r.gapCount).toBe(3);
    expect(r.sections[0]).toMatchObject({ score: 0, maxScore: 20, percent: 0 });
  });

  it("counts evidence as missing only where the answer calls for it", () => {
    const base = { sections: SECTIONS, questions, evidence: [] };
    const yes = scoreDdSession({
      ...base,
      responses: [response("q2", 10, { answerBoolean: true })],
    });
    const no = scoreDdSession({
      ...base,
      responses: [response("q2", 0, { answerBoolean: false })],
    });
    expect(yes.missingEvidenceCount).toBe(1);
    expect(yes.sections[0]!.questions[1]!.missingEvidence).toBe(true);
    expect(no.missingEvidenceCount).toBe(0);
  });

  it("answers 0 % for a questionnaire without points", () => {
    const r = scoreDdSession({
      sections: SECTIONS,
      questions: [question("q3", "s-b", { questionType: "text", maxScore: 0 })],
      responses: [],
      evidence: [],
    });
    expect(r.totalMaxScore).toBe(0);
    expect(r.percent).toBe(0);
  });
});

describe("rateDdAssessment", () => {
  const rate = (
    percent: number,
    missingEvidenceCount = 0,
    totalMaxScore = 100,
  ) => rateDdAssessment({ percent, missingEvidenceCount, totalMaxScore });

  it("uses the documented thresholds", () => {
    expect(DD_RATING_THRESHOLDS).toEqual({
      satisfactory: 80,
      needsImprovement: 50,
    });
    expect(rate(100)).toBe("satisfactory");
    expect(rate(80)).toBe("satisfactory");
    expect(rate(79)).toBe("needs_improvement");
    expect(rate(50)).toBe("needs_improvement");
    expect(rate(49)).toBe("insufficient");
    expect(rate(0)).toBe("insufficient");
  });

  it("does not call a run with missing evidence satisfactory", () => {
    expect(rate(95, 1)).toBe("needs_improvement");
    expect(rate(30, 2)).toBe("insufficient");
  });

  it("does not rate a questionnaire that carries no points", () => {
    expect(rate(0, 0, 0)).toBe("not_scored");
  });
});

function section(
  sectionId: string,
  percent: number,
  overrides: Partial<DdSectionScore> = {},
): DdSectionScore {
  return {
    sectionId,
    titleDe: `Abschnitt ${sectionId}`,
    titleEn: `Section ${sectionId}`,
    sortOrder: 0,
    score: percent,
    maxScore: 100,
    percent,
    questions: [],
    ...overrides,
  };
}

describe("compareDdRuns", () => {
  it("pairs sections by id and names the trend", () => {
    const out = compareDdRuns(
      [section("a", 80), section("b", 40), section("c", 60)],
      [section("a", 60), section("b", 70), section("c", 60)],
    );
    expect(out.map((c) => [c.sectionId, c.previousPercent, c.trend])).toEqual([
      ["a", 60, "improved"],
      ["b", 70, "declined"],
      ["c", 60, "unchanged"],
    ]);
  });

  it("falls back to the title, then the position, across template versions", () => {
    const out = compareDdRuns(
      [
        section("new-1", 90, {
          titleDe: "Zugang",
          titleEn: "Access",
          sortOrder: 0,
        }),
        section("new-2", 50, { titleDe: "Neu", titleEn: "New", sortOrder: 1 }),
      ],
      [
        section("old-2", 30, { titleDe: "Alt", titleEn: "Old", sortOrder: 1 }),
        section("old-1", 70, {
          titleDe: " zugang ",
          titleEn: "Access control",
          sortOrder: 5,
        }),
      ],
    );
    expect(out).toEqual([
      expect.objectContaining({ sectionId: "new-1", previousPercent: 70 }),
      expect.objectContaining({ sectionId: "new-2", previousPercent: 30 }),
    ]);
  });

  it("does not let a title match steal a later section's id match", () => {
    const out = compareDdRuns(
      [
        section("x", 10, { titleDe: "Gleich", titleEn: "Same" }),
        section("y", 20, { titleDe: "Gleich", titleEn: "Same" }),
      ],
      [section("y", 50, { titleDe: "Gleich", titleEn: "Same" })],
    );
    expect(out).toEqual([
      expect.objectContaining({ sectionId: "y", previousPercent: 50 }),
    ]);
  });

  it("leaves out a section without a counterpart", () => {
    const out = compareDdRuns(
      [section("a", 80, { sortOrder: 3 })],
      [section("z", 10, { titleDe: "Anders", titleEn: "Other", sortOrder: 9 })],
    );
    expect(out).toEqual([]);
  });

  it("scores both runs with the same function", () => {
    const input = {
      sections: [{ id: "s", titleDe: "A", titleEn: "A", sortOrder: 0 }],
      questions: [question("q", "s")],
      evidence: [],
    };
    const current = scoreDdSession({
      ...input,
      responses: [response("q", 10, { answerBoolean: true })],
    });
    const previous = scoreDdSession({
      ...input,
      responses: [response("q", 0, { answerBoolean: false })],
    });
    expect(compareDdRuns(current.sections, previous.sections)).toEqual([
      expect.objectContaining({
        currentPercent: 100,
        previousPercent: 0,
        trend: "improved",
      }),
    ]);
  });
});
