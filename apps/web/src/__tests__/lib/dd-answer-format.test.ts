// [OP-491] Answers as the reviewer reads them: option labels in the viewer's
// language, yes/no from the catalogue, numbers and dates localised, long text
// unchanged (the page wraps it instead of cutting it off).

import { describe, it, expect } from "vitest";
import { formatDdAnswer } from "@/lib/tprm/dd-answer-format";

const CHOICE = {
  questionType: "multi_choice",
  options: [
    { value: "iso_27001", labelDe: "ISO 27001", labelEn: "ISO 27001" },
    { value: "soc2", labelDe: "SOC-2-Bericht", labelEn: "SOC 2 report" },
    { value: "none", labelDe: "Keine", labelEn: "" },
  ],
};
const PLAIN = { questionType: "text", options: [] };

const de = {
  lang: "de" as const,
  yes: "Ja",
  no: "Nein",
  formatDate: (v: string) => `D(${v})`,
};
const en = { ...de, lang: "en" as const, yes: "Yes", no: "No" };

describe("formatDdAnswer", () => {
  it("maps choice values to their labels in the viewer's language", () => {
    const answer = { answerChoice: ["soc2", "iso_27001"] };
    expect(formatDdAnswer(CHOICE, answer, de)).toBe("SOC-2-Bericht, ISO 27001");
    expect(formatDdAnswer(CHOICE, answer, en)).toBe("SOC 2 report, ISO 27001");
  });

  it("falls back to the other language, then to the stored value", () => {
    expect(formatDdAnswer(CHOICE, { answerChoice: ["none"] }, en)).toBe(
      "Keine",
    );
    expect(formatDdAnswer(CHOICE, { answerChoice: ["retired"] }, de)).toBe(
      "retired",
    );
  });

  it("renders yes/no with the catalogue texts", () => {
    const yesNo = { questionType: "yes_no", options: [] };
    expect(formatDdAnswer(yesNo, { answerBoolean: true }, de)).toBe("Ja");
    expect(formatDdAnswer(yesNo, { answerBoolean: false }, de)).toBe("Nein");
    expect(formatDdAnswer(yesNo, { answerBoolean: false }, en)).toBe("No");
  });

  it("localises numbers and dates", () => {
    expect(formatDdAnswer(PLAIN, { answerNumber: "1234.5" }, de)).toBe(
      "1.234,5",
    );
    expect(formatDdAnswer(PLAIN, { answerNumber: "1234.5" }, en)).toBe(
      "1,234.5",
    );
    expect(formatDdAnswer(PLAIN, { answerDate: "2026-10-01" }, de)).toBe(
      "D(2026-10-01)",
    );
  });

  it("returns long text unchanged and null when nothing was answered", () => {
    const long = "Line one.\n" + "x".repeat(2000);
    expect(formatDdAnswer(PLAIN, { answerText: long }, de)).toBe(long);
    expect(formatDdAnswer(PLAIN, null, de)).toBeNull();
    expect(formatDdAnswer(PLAIN, {}, de)).toBeNull();
    expect(formatDdAnswer(PLAIN, { answerText: "   " }, de)).toBeNull();
  });
});
