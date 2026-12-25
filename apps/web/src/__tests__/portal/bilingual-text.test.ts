import { describe, expect, it } from "vitest";
import { pickBilingual, portalLanguage } from "@/lib/portal/bilingual-text";

describe("portalLanguage", () => {
  it("maps German locales to de and everything else to en", () => {
    expect(portalLanguage("de")).toBe("de");
    expect(portalLanguage("de-AT")).toBe("de");
    expect(portalLanguage("en")).toBe("en");
    expect(portalLanguage("fr")).toBe("en");
  });
});

describe("pickBilingual", () => {
  it("returns the variant of the active language", () => {
    expect(pickBilingual("de", "Frage", "Question")).toBe("Frage");
    expect(pickBilingual("en", "Frage", "Question")).toBe("Question");
  });

  it("falls back to the other variant when the preferred one is empty", () => {
    expect(pickBilingual("en", "Nur deutsch", null)).toBe("Nur deutsch");
    expect(pickBilingual("en", "Nur deutsch", "  ")).toBe("Nur deutsch");
    expect(pickBilingual("de", undefined, "English only")).toBe("English only");
  });

  it("returns undefined when neither variant has text", () => {
    expect(pickBilingual("de", null, "")).toBeUndefined();
  });
});
