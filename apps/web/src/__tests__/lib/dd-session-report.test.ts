// [OP-475] Structure of the DD results PDF (internal) and the supplier copy.

import { describe, it, expect, vi } from "vitest";

vi.mock("@grc/db", () => ({ db: {} }));

import {
  buildDdReport,
  ddReportFileStem,
  formatAnswer,
  formatReportDate,
  type DdReportData,
} from "@/lib/tprm/dd-session-report";

type Q = DdReportData["sections"][number]["questions"][number];

function question(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    sectionId: "s-1",
    questionType: "single_choice",
    questionDe: `Frage ${id}`,
    questionEn: `Question ${id}`,
    options: [{ value: "full", labelDe: "Vollständig", labelEn: "Fully" }],
    maxScore: 10,
    ...overrides,
  } as unknown as Q["question"];
}

function response(questionId: string, overrides: Record<string, unknown>) {
  return {
    questionId,
    answerText: null,
    answerChoice: null,
    answerNumber: null,
    answerDate: null,
    answerBoolean: null,
    score: null,
    ...overrides,
  } as unknown as NonNullable<Q["response"]>;
}

const DATA: DdReportData = {
  session: {
    id: "sess-1",
    status: "submitted",
    submittedAt: new Date("2026-10-01T00:00:00Z"),
    acceptedAt: new Date("2026-10-05T00:00:00Z"),
    acceptanceComment: "Fine",
  } as unknown as DdReportData["session"],
  templateName: "Security",
  vendorName: "Acme Hosting",
  orgName: "Example Org",
  sections: [
    {
      id: "s-1",
      titleDe: "Zugang",
      titleEn: "Access",
      questions: [
        {
          question: question("a"),
          response: response("a", { answerChoice: ["full"], score: 10 }),
        },
        { question: question("b"), response: undefined },
      ],
    },
  ],
  evidence: [
    {
      id: "e-1",
      questionId: "a",
      fileName: "cert.pdf",
      fileSize: 2048,
      virusScanStatus: "clean",
      uploadedAt: new Date("2026-10-01T00:00:00Z"),
    } as unknown as DdReportData["evidence"][number],
  ],
};

describe("buildDdReport", () => {
  it("internal: scores, gaps, review decision", () => {
    const r = buildDdReport(DATA, "en", "internal");
    expect(r.title).toBe("Due diligence results");
    const summary = r.sections[0]!;
    expect(summary.kpis?.[0]).toMatchObject({ value: "50%" });
    expect(summary.kpis?.[2]).toMatchObject({ value: 1 });
    const rows = summary.table!.rows.map((row) => row.join("|"));
    expect(
      rows.some((row) =>
        row.startsWith("Review decision|Accepted on 10/05/2026"),
      ),
    ).toBe(true);
    const questions = r.sections.find((s) => s.heading === "Access")!;
    expect(questions.table!.rows[0]).toEqual(["Question a", "Fully", 10, 10]);
    expect(questions.table!.rows[1]![1]).toBe("No answer given");
    const evidence = r.sections.at(-1)!;
    expect(evidence.table!.headers).toContain("Malware scan");
  });

  it("supplier: answers only, no scores", () => {
    const r = buildDdReport(DATA, "de", "supplier");
    const json = JSON.stringify(r);
    expect(json).not.toContain("Gesamtbewertung");
    expect(json).not.toContain("Virenprüfung");
    const questions = r.sections.find((s) => s.heading === "Zugang")!;
    expect(questions.table!.headers).toEqual(["Frage", "Antwort"]);
    expect(questions.table!.rows[0]).toEqual(["Frage a", "Vollständig"]);
  });
});

describe("formatting", () => {
  it("formats dates per language", () => {
    expect(formatReportDate("2026-03-04T00:00:00Z", "de")).toBe("04.03.2026");
    expect(formatReportDate("2026-03-04T00:00:00Z", "en")).toBe("03/04/2026");
    expect(formatReportDate(null, "en")).toBe("-");
  });

  it("renders yes/no and numbers", () => {
    const q = question("x", { questionType: "yes_no", options: [] });
    expect(formatAnswer(q, response("x", { answerBoolean: false }), "en")).toBe(
      "No",
    );
    expect(
      formatAnswer(q, response("x", { answerNumber: "12.5000" }), "en"),
    ).toBe("12.5");
  });

  it("builds a safe file stem", () => {
    expect(ddReportFileStem(DATA, "internal")).toBe("DD-Results-Acme_Hosting");
  });
});
