// [CodeQL js/polynomial-redos] Both functions tested here extract JSON from
// the raw text returned by an external AI provider, and both were previously
// unanchored greedy regexes with quadratic backtracking.
//
// Before this file NEITHER of them had a unit test: `safeJsonParse` appeared
// in the entire repository only as a mock, `parseBatchTranslateResponse` not
// at all. The cases below are therefore not only time bounds but first of
// all the missing behavioural coverage.

import { describe, it, expect } from "vitest";
import { safeJsonParse } from "../src/prompts/bpm";
import { parseBatchTranslateResponse } from "../src/prompts/translate";

describe("safeJsonParse", () => {
  it("reads a bare object", () => {
    expect(safeJsonParse('{"a":1,"b":"x"}')).toEqual({ a: 1, b: "x" });
  });

  it("reads an object from a Markdown fence", () => {
    expect(safeJsonParse('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });

  it("reads an object from surrounding prose", () => {
    // This case — and only this one — reaches the changed extraction line:
    // bare and fenced objects already parse in the `try`.
    expect(
      safeJsonParse('Gerne! {"hints":["a"]} Ich hoffe, das hilft.'),
    ).toEqual({ hints: ["a"] });
  });

  it("extends to the last brace, like the old greedy regex", () => {
    expect(safeJsonParse('Antwort: {"a":{"b":2}} Ende')).toEqual({
      a: { b: 2 },
    });
  });

  it("returns null for broken JSON between the braces", () => {
    expect(safeJsonParse('Hier: {"a": } Ende')).toBeNull();
  });

  it("returns null when there is no brace at all", () => {
    expect(
      safeJsonParse("Ich kann diese Anfrage nicht beantworten."),
    ).toBeNull();
  });

  it("returns null for an opening brace without a closing one", () => {
    expect(safeJsonParse("Beginn { und dann nichts mehr")).toBeNull();
  });

  it("returns null for empty input", () => {
    expect(safeJsonParse("")).toBeNull();
  });

  // Time bound, not a behaviour test. Measured curve of the old regex
  // `/\{[\s\S]*\}/`: 20k -> 183 ms, 40k -> 740 ms, 50k -> 1129 ms. The linear
  // version needs a few milliseconds; the budget lies in between.
  // The input is four times the measured 50k and the budget 5 s: the old,
  // quadratic version needs about 18 s for it, the linear one milliseconds.
  // A budget of 250 ms at 50k failed on a loaded CI runner (2 s measured)
  // although nothing had changed.
  it("stays within the time budget for 200,000 opening braces", () => {
    const pathological = "{".repeat(200_000);
    const started = performance.now();
    expect(safeJsonParse(pathological)).toBeNull();
    expect(performance.now() - started).toBeLessThan(5000);
  });
});

describe("parseBatchTranslateResponse", () => {
  it("reads a bare JSON object", () => {
    expect(
      parseBatchTranslateResponse('{"title":"Titel","body":"Text"}', [
        "title",
        "body",
      ]),
    ).toEqual({ title: "Titel", body: "Text" });
  });

  it("reads an object from a json fence", () => {
    expect(
      parseBatchTranslateResponse('```json\n{"title":"Titel"}\n```', ["title"]),
    ).toEqual({ title: "Titel" });
  });

  it("reads an object from a fence without a language tag", () => {
    expect(
      parseBatchTranslateResponse('```\n{"title":"Titel"}\n```', ["title"]),
    ).toEqual({ title: "Titel" });
  });

  it("reads a fence embedded in prose", () => {
    expect(
      parseBatchTranslateResponse(
        'Hier die Uebersetzung:\n```json\n{"title":"Titel"}\n```\nViel Erfolg!',
        ["title"],
      ),
    ).toEqual({ title: "Titel" });
  });

  it("takes only the expected fields", () => {
    expect(
      parseBatchTranslateResponse('{"title":"Titel","extra":"weg"}', ["title"]),
    ).toEqual({ title: "Titel" });
  });

  it("throws for a reply without a fence and without JSON", () => {
    expect(() =>
      parseBatchTranslateResponse("Das kann ich nicht uebersetzen.", ["title"]),
    ).toThrow("Failed to parse AI translation response as JSON");
  });

  it("throws for a fence with broken JSON", () => {
    expect(() =>
      parseBatchTranslateResponse('```json\n{"title":\n```', ["title"]),
    ).toThrow("Failed to parse AI translation response as JSON");
  });

  it("returns the raw text without a fence when the caller allows it", () => {
    expect(
      parseBatchTranslateResponse("  Nur ein Satz.  ", ["title"], {
        allowRawFallback: true,
      }),
    ).toEqual({ title: "Nur ein Satz." });
  });

  // Time bound. The old pattern had `\s*` directly before `([\s\S]*?)` — both
  // match whitespace, which is the polynomial pair. Measured on
  // "```" + n spaces without a closing fence: 50k -> 192 ms,
  // 120k -> 1138 ms. Without `\s*` the same input takes under 1 ms.
  // 480,000 spaces and a budget of 5 s, for the same reason as above: the
  // old pattern needs about 18 s there, and 250 ms is not safe on a loaded
  // runner.
  it("stays within the time budget for an unterminated fence with 480,000 spaces", () => {
    const pathological = "```" + " ".repeat(480_000);
    const started = performance.now();
    expect(() => parseBatchTranslateResponse(pathological, ["title"])).toThrow(
      "Failed to parse AI translation response as JSON",
    );
    expect(performance.now() - started).toBeLessThan(5000);
  });
});
