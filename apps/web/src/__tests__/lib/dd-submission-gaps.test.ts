// [OP-485] One rule set for the supplier portal page and the submit route.

import { describe, it, expect } from "vitest";
import {
  ddSubmissionGaps,
  isDdEvidenceDue,
  isDdQuestionVisible,
  toDdAnswer,
  toDdCondition,
  type DdGapQuestion,
} from "@/lib/portal/dd-submission-gaps";

const CERT: DdGapQuestion = {
  id: "cert",
  questionType: "yes_no",
  isRequired: true,
  isEvidenceRequired: true,
};
const TRAINING: DdGapQuestion = {
  id: "training",
  questionType: "yes_no",
  isRequired: true,
  isEvidenceRequired: false,
};
const MODELS: DdGapQuestion = {
  id: "models",
  questionType: "text",
  isRequired: true,
  isEvidenceRequired: false,
  conditionalOn: { questionId: "training", operator: "equals", value: "true" },
};
const DPA: DdGapQuestion = {
  id: "dpa",
  questionType: "text",
  isRequired: false,
  isEvidenceRequired: true,
};
const UPLOAD: DdGapQuestion = {
  id: "upload",
  questionType: "file_upload",
  isRequired: true,
  isEvidenceRequired: false,
};

describe("isDdEvidenceDue", () => {
  it("asks a yes/no question for evidence only after a yes", () => {
    expect(isDdEvidenceDue(CERT, { answerBoolean: true })).toBe(true);
    expect(isDdEvidenceDue(CERT, { answerBoolean: false })).toBe(false);
    expect(isDdEvidenceDue(CERT, undefined)).toBe(false);
  });

  it("asks other evidence-flagged questions regardless of the answer", () => {
    expect(isDdEvidenceDue(DPA, undefined)).toBe(true);
  });

  it("never asks an upload question for extra evidence", () => {
    expect(
      isDdEvidenceDue({ ...UPLOAD, isEvidenceRequired: true }, undefined),
    ).toBe(false);
  });
});

describe("isDdQuestionVisible", () => {
  it("shows a conditional question only when its condition holds", () => {
    expect(isDdQuestionVisible(MODELS, {})).toBe(false);
    expect(
      isDdQuestionVisible(MODELS, { training: { answerBoolean: false } }),
    ).toBe(false);
    expect(
      isDdQuestionVisible(MODELS, { training: { answerBoolean: true } }),
    ).toBe(true);
  });
});

describe("ddSubmissionGaps", () => {
  const all = [CERT, TRAINING, MODELS, DPA, UPLOAD];

  it("names unanswered questions and missing evidence", () => {
    expect(
      ddSubmissionGaps(all, { cert: { answerBoolean: true } }, []),
    ).toEqual({
      unanswered: ["training", "upload"],
      missingEvidence: ["cert", "dpa"],
    });
  });

  it("ignores a required question hidden by its condition", () => {
    const gaps = ddSubmissionGaps(
      all,
      {
        cert: { answerBoolean: false },
        training: { answerBoolean: false },
      },
      ["dpa", "upload"],
    );
    expect(gaps).toEqual({ unanswered: [], missingEvidence: [] });
  });

  it("counts a visible conditional question once its condition holds", () => {
    const gaps = ddSubmissionGaps(
      all,
      {
        cert: { answerBoolean: true },
        training: { answerBoolean: true },
        models: { answerText: "   " },
      },
      ["cert", "dpa", "upload"],
    );
    expect(gaps).toEqual({ unanswered: ["models"], missingEvidence: [] });
  });

  it("ignores evidence that belongs to no question", () => {
    expect(
      ddSubmissionGaps([CERT], { cert: { answerBoolean: true } }, [null])
        .missingEvidence,
    ).toEqual(["cert"]);
  });
});

describe("toDdCondition / toDdAnswer", () => {
  it("maps the designer's operators", () => {
    expect(
      toDdCondition({ questionId: "q", operator: "neq", value: "x" }),
    ).toEqual({ questionId: "q", operator: "not_equals", value: "x" });
    expect(
      toDdCondition({ questionId: "q", operator: "in", value: ["a", "b"] }),
    ).toEqual({ questionId: "q", operator: "equals", value: "a" });
    expect(toDdCondition(null)).toBeUndefined();
  });

  it("maps a stored row and leaves nulls out", () => {
    expect(
      toDdAnswer({
        answerText: null,
        answerChoice: null,
        answerNumber: "3.5000",
        answerDate: null,
        answerBoolean: false,
      }),
    ).toEqual({ answerNumber: "3.5", answerBoolean: false });
  });
});
