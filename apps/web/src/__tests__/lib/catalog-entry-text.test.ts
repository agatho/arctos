import { describe, expect, it } from "vitest";
import {
  catalogEntryDescription,
  catalogEntryTitle,
  catalogDescription,
  catalogLanguage,
  catalogName,
  localizedText,
} from "@/lib/catalog-entry-text";

// [OP-492] Catalog entries carry English in `name`/`description` and German
// in `nameDe`/`descriptionDe`. The German UI showed English because most
// entries had no German; once they have, every surface must pick by locale.

const annexA = {
  name: "Policies for information security",
  nameDe: "Leitlinien für Informationssicherheit",
  description: "Policies are defined and approved.",
  descriptionDe: "Leitlinien werden festgelegt und freigegeben.",
};

describe("catalogLanguage", () => {
  it("maps German locales to de and everything else to en", () => {
    expect(catalogLanguage("de")).toBe("de");
    expect(catalogLanguage("de-DE")).toBe("de");
    expect(catalogLanguage("en")).toBe("en");
    expect(catalogLanguage("en-US")).toBe("en");
    expect(catalogLanguage("fr")).toBe("en");
  });

  it("defaults to German without a locale", () => {
    expect(catalogLanguage(undefined)).toBe("de");
    expect(catalogLanguage(null)).toBe("de");
  });
});

describe("catalogEntryTitle / catalogEntryDescription", () => {
  it("shows German in the German UI and English in the English UI", () => {
    expect(catalogEntryTitle("de", annexA)).toBe(annexA.nameDe);
    expect(catalogEntryTitle("en", annexA)).toBe(annexA.name);
    expect(catalogEntryDescription("de", annexA)).toBe(annexA.descriptionDe);
    expect(catalogEntryDescription("en", annexA)).toBe(annexA.description);
  });

  it("falls back to the other language when one is missing or empty", () => {
    const englishOnly = { name: "Fire", nameDe: null, description: "Burning" };
    expect(catalogEntryTitle("de", englishOnly)).toBe("Fire");
    expect(catalogEntryDescription("de", englishOnly)).toBe("Burning");
    const germanOnly = { name: "", nameDe: "Feuer", descriptionDe: "Brand" };
    expect(catalogEntryTitle("en", germanOnly)).toBe("Feuer");
    expect(catalogEntryDescription("en", germanOnly)).toBe("Brand");
  });

  it("returns an empty title and no description for an entry without text", () => {
    expect(catalogEntryTitle("de", {})).toBe("");
    expect(
      catalogEntryDescription("en", { description: "  " }),
    ).toBeUndefined();
  });
});

describe("localizedText", () => {
  it("picks from a typed-table pair (title_de / title_en)", () => {
    expect(localizedText("de", "Zugangssteuerung", "Access control")).toBe(
      "Zugangssteuerung",
    );
    expect(localizedText("en", "Zugangssteuerung", "Access control")).toBe(
      "Access control",
    );
    expect(localizedText("en", "Zugangssteuerung", null)).toBe(
      "Zugangssteuerung",
    );
  });
});

describe("catalogName / catalogDescription (OP-527)", () => {
  const gdpr = {
    name: "GDPR Legal Bases",
    nameDe: "DSGVO-Rechtsgrundlagen",
    description: "Lawfulness of processing",
    descriptionDe: "Rechtmäßigkeit der Verarbeitung",
  };

  it("picks the German name and description in the German UI", () => {
    expect(catalogName("de", gdpr)).toBe("DSGVO-Rechtsgrundlagen");
    expect(catalogDescription("de", gdpr)).toBe(
      "Rechtmäßigkeit der Verarbeitung",
    );
  });

  it("keeps English in the English UI", () => {
    expect(catalogName("en", gdpr)).toBe("GDPR Legal Bases");
    expect(catalogDescription("en", gdpr)).toBe("Lawfulness of processing");
  });

  it("falls back to the English name when a catalog has no German one", () => {
    expect(catalogName("de", { name: "Custom catalog", nameDe: null })).toBe(
      "Custom catalog",
    );
    expect(catalogName("de", { name: "Custom catalog" })).toBe(
      "Custom catalog",
    );
  });
});
