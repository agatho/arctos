// [OP-497] Server-side labels and formats follow the output language.
import { describe, it, expect } from "vitest";
import {
  outputEnumLabel,
  outputFormatter,
  outputLabel,
  outputTranslator,
  translatorFromTrees,
} from "@/lib/output-i18n";
import { pdfChrome } from "@/lib/pdf";

describe("outputTranslator", () => {
  it("reads serverOutput keys in the requested language with params", () => {
    expect(
      outputTranslator("de", "serverOutput.pdf")("page", { page: 1, pages: 2 }),
    ).toBe("Seite 1 von 2");
    expect(
      outputTranslator("en", "serverOutput.pdf")("page", { page: 1, pages: 2 }),
    ).toBe("Page 1 of 2");
  });

  it("falls back to German, then to the key path", () => {
    const t = translatorFromTrees(
      { a: { onlyEn: "only English" } },
      { a: { onlyDe: "nur Deutsch" } },
      "a",
    );
    expect(t("onlyDe")).toBe("nur Deutsch");
    expect(t("missing")).toBe("a.missing");
    expect(t.has("missing")).toBe(false);
    expect(t.has("onlyEn")).toBe(true);
  });
});

describe("enum labels", () => {
  it("labels shared vocabularies per language", () => {
    expect(outputEnumLabel("de", "severity", "high")).not.toBe("high");
    expect(outputEnumLabel("en", "severity", "high")).toBe("High");
    expect(outputEnumLabel("en", "status", "in_progress")).toBe("In progress");
  });

  it("keeps an unknown value as stored and an empty value as the fallback", () => {
    expect(outputEnumLabel("de", "severity", "brand_new_value")).toBe(
      "brand_new_value",
    );
    expect(outputEnumLabel("de", "severity", null, "—")).toBe("—");
    expect(outputLabel("en", "enums.yesNo", "true")).toBe("Yes");
  });
});

describe("outputFormatter", () => {
  it("formats calendar days without shifting them", () => {
    expect(outputFormatter("de").day("2027-02-08")).toBe("08.02.2027");
    expect(outputFormatter("en").day("2027-02-08")).toBe("02/08/2027");
    expect(outputFormatter("en").day(null)).toBe("");
  });

  it("formats numbers, yes/no and timestamps per language", () => {
    expect(outputFormatter("de").number(1234.5)).toBe("1.234,5");
    expect(outputFormatter("en").number(1234.5)).toBe("1,234.5");
    expect(outputFormatter("de").yesNo(true)).toBe("Ja");
    expect(outputFormatter("en").yesNo(false)).toBe("No");
    expect(outputFormatter("de").date("2027-02-08T10:00:00Z")).toBe(
      "08.02.2027",
    );
    expect(outputFormatter("en").date("not a date")).toBe("");
  });
});

describe("pdfChrome", () => {
  const generatedAt = new Date("2027-02-08T10:30:00Z");

  it("writes the cover meta and footer in German", () => {
    const c = pdfChrome({ locale: "de", orgName: "Example Org", generatedAt });
    expect(c.meta).toContain("Organisation: Example Org");
    expect(c.meta).toContain("Erstellt: 08.02.2027");
    expect(c.page(1, 3)).toBe("Seite 1 von 3");
  });

  it("writes the cover meta and footer in English", () => {
    const c = pdfChrome({ locale: "en", generatedAt });
    expect(c.meta).toContain("Generated: 02/08/2027");
    expect(c.meta).not.toContain("Organisation");
    expect(c.page(2, 3)).toBe("Page 2 of 3");
  });
});
