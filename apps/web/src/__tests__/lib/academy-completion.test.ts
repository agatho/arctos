import { describe, it, expect } from "vitest";
import {
  certificateFor,
  courseProgress,
  quizScorePct,
  withoutQuizSolutions,
} from "@/lib/academy-completion";

const text = (id: string, isActive = true) => ({
  id,
  isActive,
  quizQuestionsJson: [],
});
const quiz = (id: string) => ({
  id,
  isActive: true,
  quizQuestionsJson: [{ question: "?", options: ["a", "b"], correctIndex: 1 }],
});

describe("courseProgress", () => {
  it("is complete only when every active lesson is done", () => {
    const lessons = [text("a"), text("b")];
    expect(courseProgress(lessons, ["a"], [])).toEqual({
      progressPct: 50,
      completed: false,
    });
    expect(courseProgress(lessons, ["a", "b"], [])).toEqual({
      progressPct: 100,
      completed: true,
    });
  });

  it("does not count a quiz lesson that is only marked, not passed", () => {
    const lessons = [text("a"), quiz("q")];
    expect(courseProgress(lessons, ["a", "q"], [])).toEqual({
      progressPct: 50,
      completed: false,
    });
    expect(courseProgress(lessons, ["a", "q"], ["q"]).completed).toBe(true);
  });

  it("ignores inactive lessons and lessons that are not in the course", () => {
    const lessons = [text("a"), text("retired", false)];
    expect(courseProgress(lessons, ["a", "elsewhere"], []).completed).toBe(
      true,
    );
  });

  it("never completes a course without an active lesson", () => {
    expect(courseProgress([], ["a"], [])).toEqual({
      progressPct: 0,
      completed: false,
    });
    expect(courseProgress([text("x", false)], ["x"], []).completed).toBe(false);
  });

  it("rounds down, so 100 % means complete and nothing else does", () => {
    const lessons = [text("a"), text("b"), text("c")];
    expect(courseProgress(lessons, ["a", "b"], []).progressPct).toBe(66);
  });
});

describe("quizScorePct", () => {
  const questions = [{ correctIndex: 1 }, { correctIndex: 0 }];

  it("scores the share of correctly answered questions", () => {
    expect(
      quizScorePct(questions, [
        { questionIndex: 0, selectedIndex: 1 },
        { questionIndex: 1, selectedIndex: 2 },
      ]),
    ).toBe(50);
  });

  it("counts a question once, however often it is answered", () => {
    expect(
      quizScorePct(questions, [
        { questionIndex: 0, selectedIndex: 1 },
        { questionIndex: 0, selectedIndex: 1 },
        { questionIndex: 0, selectedIndex: 1 },
      ]),
    ).toBe(50);
  });

  it("is 0 for a lesson without questions", () => {
    expect(quizScorePct([], [{ questionIndex: 0, selectedIndex: 0 }])).toBe(0);
  });
});

describe("withoutQuizSolutions", () => {
  it("keeps question and options, drops solution and explanation", () => {
    expect(
      withoutQuizSolutions([
        {
          question: "?",
          options: ["a", "b"],
          correctIndex: 1,
          explanation: "",
        },
      ]),
    ).toEqual([{ question: "?", options: ["a", "b"] }]);
  });
});

describe("certificateFor", () => {
  const input = {
    enrollmentId: "33333333-3333-4333-8333-0000000010ab",
    userId: "11111111-1111-4111-8111-111111111111",
    courseId: "22222222-2222-4222-8222-222222222222",
    validityDays: 365,
    issuedAt: new Date("2026-12-27T10:00:00Z"),
  };

  it("derives number, hash and expiry from the completed enrolment", () => {
    const c = certificateFor(input);
    expect(c.certificateNumber).toBe("CERT-2026-0000000010AB");
    expect(c.verificationHash).toMatch(/^[0-9a-f]{64}$/);
    expect(c.expiresAt?.toISOString()).toBe("2027-12-27T10:00:00.000Z");
  });

  it("gives another person or course another hash", () => {
    const base = certificateFor(input).verificationHash;
    expect(
      certificateFor({ ...input, userId: input.courseId }).verificationHash,
    ).not.toBe(base);
  });

  it("does not expire without a validity period", () => {
    expect(
      certificateFor({ ...input, validityDays: null }).expiresAt,
    ).toBeNull();
  });
});
