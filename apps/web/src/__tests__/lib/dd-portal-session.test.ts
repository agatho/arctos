// [OP-475] Mapping between the supplier DD portal page and its API.

import { describe, it, expect } from "vitest";
import {
  SUBMIT_BODY,
  toPortalSession,
  toSavePayload,
  type PortalApiPayload,
} from "@/lib/portal/dd-portal-session";

const Q1 = "11111111-1111-4111-8111-111111111111";
const Q2 = "22222222-2222-4222-8222-222222222222";

const API: PortalApiPayload = {
  session: {
    id: "s-1",
    status: "in_progress",
    language: "en",
    progressPercent: 50,
    deadline: "2026-12-01T00:00:00.000Z",
  },
  vendor: { name: "Acme Hosting" },
  organization: { name: "Example Org" },
  template: { name: "Security", estimatedMinutes: 20 },
  sections: [
    {
      id: "sec-1",
      titleDe: "Zugang",
      titleEn: "Access",
      descriptionDe: null,
      descriptionEn: null,
      sortOrder: 0,
      questions: [
        {
          id: Q1,
          questionType: "yes_no",
          questionDe: "MFA?",
          questionEn: "MFA?",
          helpTextDe: null,
          helpTextEn: null,
          options: [{ value: "yes", labelDe: "Ja", labelEn: "Yes" }],
          isRequired: true,
          isEvidenceRequired: false,
          conditionalOn: null,
          sortOrder: 0,
        },
        {
          id: Q2,
          questionType: "text",
          questionDe: "Welche?",
          questionEn: "Which?",
          helpTextDe: null,
          helpTextEn: null,
          options: null,
          isRequired: false,
          isEvidenceRequired: true,
          conditionalOn: { questionId: Q1, operator: "neq", value: "false" },
          sortOrder: 1,
        },
      ],
    },
  ],
  responses: [
    {
      questionId: Q1,
      answerText: null,
      answerChoice: null,
      answerNumber: null,
      answerDate: null,
      answerBoolean: true,
    },
  ],
  evidence: [{ id: "e-1", questionId: Q2, fileName: "a.pdf", fileSize: 10 }],
};

describe("toPortalSession", () => {
  it("maps the GET payload onto the page state", () => {
    const { session, evidence } = toPortalSession(API);
    expect(session).toMatchObject({
      vendorName: "Acme Hosting",
      orgName: "Example Org",
      templateName: "Security",
      estimatedMinutes: 20,
      deadline: API.session.deadline,
    });
    expect(session.responses[Q1]).toEqual({ answerBoolean: true });
    expect(session.sections[0]!.questions[0]!.sectionId).toBe("sec-1");
    expect(session.sections[0]!.questions[1]!.options).toEqual([]);
    expect(session.sections[0]!.questions[1]!.conditionalOn).toEqual({
      questionId: Q1,
      operator: "not_equals",
      value: "false",
    });
    expect(evidence).toEqual([
      { id: "e-1", questionId: Q2, fileName: "a.pdf", fileSize: 10 },
    ]);
  });
});

describe("toSavePayload", () => {
  it("sends an array, numbers as numbers, and drops empty answers", () => {
    const payload = toSavePayload({
      [Q1]: { answerBoolean: false },
      [Q2]: { answerNumber: "42.5" },
      empty: { answerText: "   " },
      badDate: { answerDate: "01.02.2026" },
    });
    expect(payload).toEqual({
      responses: [
        { questionId: Q1, answerBoolean: false },
        { questionId: Q2, answerNumber: 42.5 },
      ],
    });
  });

  it("returns null when nothing is answered", () => {
    expect(toSavePayload({})).toBeNull();
    expect(toSavePayload({ [Q1]: { answerChoice: [] } })).toBeNull();
  });

  it("confirms completion on submit", () => {
    expect(SUBMIT_BODY).toEqual({ confirmComplete: true });
  });
});
