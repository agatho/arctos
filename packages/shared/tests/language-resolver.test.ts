// Sprint 21: Language Resolver Unit Tests
import { describe, it, expect } from "vitest";
import {
  resolveField,
  resolveEntity,
  resolveEntities,
  resolveContentLanguage,
  wrapTranslatableField,
  mergeTranslation,
  getAvailableLanguages,
  computeSourceHash,
  sanitizeTranslation,
  sanitizeCsvValue,
  TRANSLATABLE_FIELDS,
  SUPPORTED_LANGUAGES,
} from "../src/utils/language-resolver";

// [OP-065] `arr[i]` is `T | undefined` under `noUncheckedIndexedAccess`.
// In a test a missing element is not an edge case to be pushed away with `!`,
// but a failure with a name — `at` makes it one.
function at<T>(arr: readonly T[], i: number): T {
  const value = arr[i];
  if (value === undefined) {
    throw new Error(`expected element ${i} is missing (length ${arr.length})`);
  }
  return value;
}

describe("resolveField", () => {
  it("should return empty string for null/undefined", () => {
    expect(resolveField(null, "en", "de")).toBe("");
    expect(resolveField(undefined, "en", "de")).toBe("");
  });

  it("should return string as-is for backwards compatibility", () => {
    expect(resolveField("plain text", "en", "de")).toBe("plain text");
  });

  it("should resolve user language first", () => {
    const field = { de: "Risiko", en: "Risk", fr: "Risque" };
    expect(resolveField(field, "en", "de")).toBe("Risk");
  });

  it("should fall back to org default language", () => {
    const field = { de: "Risiko", fr: "Risque" };
    expect(resolveField(field, "en", "de")).toBe("Risiko");
  });

  it("should fall back to first available language", () => {
    const field = { fr: "Risque" };
    expect(resolveField(field, "en", "de")).toBe("Risque");
  });

  it("should return empty string for empty object", () => {
    expect(resolveField({}, "en", "de")).toBe("");
  });

  it("should handle non-object non-string values", () => {
    expect(resolveField(42 as any, "en", "de")).toBe("");
  });
});

describe("resolveEntity", () => {
  it("should resolve translatable fields and preserve translations", () => {
    const entity = {
      id: "abc",
      title: { de: "Titel", en: "Title" },
      description: { de: "Beschreibung" },
      status: "identified",
    };

    const resolved = resolveEntity(
      entity,
      ["title", "description"],
      "en",
      "de",
    );

    expect(resolved.title).toBe("Title");
    expect(resolved.description).toBe("Beschreibung"); // fallback to de
    expect(resolved.title_translations).toEqual({ de: "Titel", en: "Title" });
    expect(resolved.description_translations).toEqual({ de: "Beschreibung" });
    expect(resolved.status).toBe("identified"); // not touched
  });

  it("should track fallback fields", () => {
    const entity = {
      title: { de: "Titel" },
      description: { de: "Beschreibung", en: "Description" },
    };

    const resolved = resolveEntity(
      entity,
      ["title", "description"],
      "en",
      "de",
    );

    expect(resolved._fallback).toEqual(["title"]);
    expect(resolved._resolvedLanguage).toBe("en");
  });

  it("should handle null fields gracefully", () => {
    const entity = { title: null, description: undefined };
    const resolved = resolveEntity(
      entity,
      ["title", "description"],
      "en",
      "de",
    );
    expect(resolved.title).toBeNull();
    expect(resolved.description).toBeUndefined();
  });

  it("should not modify non-translatable fields", () => {
    const entity = { title: { de: "Titel" }, status: "active" };
    const resolved = resolveEntity(entity, ["title"], "en", "de");
    expect(resolved.status).toBe("active");
  });
});

describe("resolveEntities", () => {
  it("should resolve an array of entities", () => {
    const entities = [
      { id: "1", title: { de: "A", en: "B" } },
      { id: "2", title: { de: "C" } },
    ];

    const resolved = resolveEntities(entities, ["title"], "en", "de");

    expect(resolved).toHaveLength(2);
    expect(at(resolved, 0).title).toBe("B");
    expect(at(resolved, 1).title).toBe("C"); // fallback
    expect(at(resolved, 1)._fallback).toEqual(["title"]);
  });
});

describe("resolveContentLanguage", () => {
  it("should prefer query locale parameter", () => {
    expect(
      resolveContentLanguage({
        queryLocale: "fr",
        userContentLanguage: "en",
        orgDefaultLanguage: "de",
      }),
    ).toBe("fr");
  });

  it("should skip 'all' as a locale value", () => {
    expect(
      resolveContentLanguage({
        queryLocale: "all",
        userContentLanguage: "en",
        orgDefaultLanguage: "de",
      }),
    ).toBe("en");
  });

  it("should fall back to user content language", () => {
    expect(
      resolveContentLanguage({
        queryLocale: null,
        userContentLanguage: "en",
        orgDefaultLanguage: "de",
      }),
    ).toBe("en");
  });

  it("should fall back to org default language", () => {
    expect(
      resolveContentLanguage({
        queryLocale: null,
        userContentLanguage: null,
        orgDefaultLanguage: "de",
      }),
    ).toBe("de");
  });

  it("should use 'de' as ultimate fallback", () => {
    expect(resolveContentLanguage({})).toBe("de");
  });
});

describe("wrapTranslatableField", () => {
  it("should wrap a string into a JSONB object", () => {
    expect(wrapTranslatableField("test", "de")).toEqual({ de: "test" });
  });

  it("should pass through an object", () => {
    const obj = { de: "A", en: "B" };
    expect(wrapTranslatableField(obj, "de")).toEqual(obj);
  });

  it("should return null for null/undefined", () => {
    expect(wrapTranslatableField(null, "de")).toBeNull();
    expect(wrapTranslatableField(undefined, "de")).toBeNull();
  });
});

describe("mergeTranslation", () => {
  it("should merge a new language into existing translations", () => {
    const existing = { de: "Risiko" };
    expect(mergeTranslation(existing, "en", "Risk")).toEqual({
      de: "Risiko",
      en: "Risk",
    });
  });

  it("should overwrite existing translation for same language", () => {
    const existing = { de: "Risiko", en: "Old" };
    expect(mergeTranslation(existing, "en", "New")).toEqual({
      de: "Risiko",
      en: "New",
    });
  });

  it("should handle null existing value", () => {
    expect(mergeTranslation(null, "en", "Risk")).toEqual({ en: "Risk" });
  });

  it("should handle string existing value", () => {
    expect(mergeTranslation("old string", "en", "New")).toEqual({ en: "New" });
  });
});

describe("getAvailableLanguages", () => {
  it("should return keys with non-empty values", () => {
    expect(getAvailableLanguages({ de: "A", en: "B", fr: "" })).toEqual([
      "de",
      "en",
    ]);
  });

  it("should return empty array for null", () => {
    expect(getAvailableLanguages(null)).toEqual([]);
  });

  it("should return empty array for string", () => {
    expect(getAvailableLanguages("text")).toEqual([]);
  });
});

describe("computeSourceHash", () => {
  it("should return a 16-char hex string", () => {
    const hash = computeSourceHash("test");
    expect(hash).toHaveLength(16);
    expect(/^[0-9a-f]+$/.test(hash)).toBe(true);
  });

  it("should return different hashes for different inputs", () => {
    expect(computeSourceHash("a")).not.toBe(computeSourceHash("b"));
  });

  it("should return same hash for same input", () => {
    expect(computeSourceHash("test")).toBe(computeSourceHash("test"));
  });
});

describe("sanitizeTranslation", () => {
  // [ARCTOS-FULL-2026-08-31 / WP6 · S05-18]
  // `sanitizeTranslation` escaped HTML entities INTO THE STORED DATA. A
  // control "four-eyes principle for amounts > 10.000 EUR" was stored as
  // "... &gt; 10.000 EUR" and appeared that way in CSV, XLSX and PDF
  // exports as well as in downstream prompts. Escaping belongs at the
  // output (React does it by itself), not in the database — all the more
  // so as there is no XSS path at this point at all (S05-21).
  it("no longer escapes — stored data stays raw text", () => {
    expect(sanitizeTranslation('<script>alert("xss")</script>')).toBe(
      '<script>alert("xss")</script>',
    );
    expect(sanitizeTranslation("Betraege > 10.000 EUR")).toBe(
      "Betraege > 10.000 EUR",
    );
  });

  it("leaves the ampersand unchanged", () => {
    expect(sanitizeTranslation("A & B")).toBe("A & B");
  });

  it("removes control characters and invisible characters", () => {
    const rlo = String.fromCharCode(0x202e);
    const bell = String.fromCharCode(0x07);
    expect(sanitizeTranslation("a" + rlo + "b")).toBe("ab");
    expect(sanitizeTranslation("a" + bell + "b")).toBe("a b");
  });

  it("should leave plain text unchanged (except &)", () => {
    expect(sanitizeTranslation("Normal text")).toBe("Normal text");
  });
});

describe("sanitizeCsvValue", () => {
  it("should prefix dangerous CSV characters with quote", () => {
    expect(sanitizeCsvValue("=cmd")).toBe("'=cmd");
    expect(sanitizeCsvValue("+cmd")).toBe("'+cmd");
    expect(sanitizeCsvValue("-cmd")).toBe("'-cmd");
    expect(sanitizeCsvValue("@cmd")).toBe("'@cmd");
  });

  it("should not modify safe values", () => {
    expect(sanitizeCsvValue("normal text")).toBe("normal text");
  });
});

describe("TRANSLATABLE_FIELDS", () => {
  it("should include all expected entity types", () => {
    expect(TRANSLATABLE_FIELDS).toHaveProperty("risk");
    expect(TRANSLATABLE_FIELDS).toHaveProperty("control");
    expect(TRANSLATABLE_FIELDS).toHaveProperty("process");
    expect(TRANSLATABLE_FIELDS).toHaveProperty("document");
    expect(TRANSLATABLE_FIELDS).toHaveProperty("finding");
    expect(TRANSLATABLE_FIELDS).toHaveProperty("incident");
  });

  it("should list title and description for risk", () => {
    expect(TRANSLATABLE_FIELDS.risk).toContain("title");
    expect(TRANSLATABLE_FIELDS.risk).toContain("description");
  });

  it("should list name and description for process", () => {
    expect(TRANSLATABLE_FIELDS.process).toContain("name");
    expect(TRANSLATABLE_FIELDS.process).toContain("description");
  });
});

describe("SUPPORTED_LANGUAGES", () => {
  it("should include de and en as minimum", () => {
    expect(SUPPORTED_LANGUAGES).toContain("de");
    expect(SUPPORTED_LANGUAGES).toContain("en");
  });

  it("should have 8 supported languages", () => {
    expect(SUPPORTED_LANGUAGES).toHaveLength(8);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// [Wave 4b, Strand 6 · OP-065] `resolveField` and the prototype chain.
//
// `noUncheckedIndexedAccess` reported a type error at
// `field[Object.keys(field)[0]]`; behind it lay the same class of defect as
// in F-4 (`isValidWpTransition`). `field[userLang]` accessed an object read
// from JSONB without asking for own keys.
//
// Measured on 2026-09-03 against 01d0e4cc with `field = { de: "Titel",
// en: "Title" }`:
//
//   userLang="constructor" → typeof "function"  (function Object() …)
//   userLang="toString"    → typeof "function"
//   userLang="valueOf"     → typeof "function"
//   userLang="__proto__"   → typeof "object"
//
// The signature says `string`. Via today's routes this is not reachable
// (`translationExportQuerySchema` narrows the language code to a `z.enum`)
// — but that left the guarantee with the caller, not with this function.
// ─────────────────────────────────────────────────────────────────────────
describe("resolveField — keys from the prototype chain", () => {
  const field = { de: "Titel", en: "Title" };

  it.each([
    "constructor",
    "toString",
    "valueOf",
    "hasOwnProperty",
    "__proto__",
    "isPrototypeOf",
  ])("returns no inherited property for userLang=%s", (lang) => {
    const r = resolveField(field, lang, "de");
    expect(typeof r).toBe("string");
    // Falls back to the organisation language, as for any unknown language
    // code.
    expect(r).toBe("Titel");
  });

  it("returns no inherited property as the organisation language either", () => {
    const r = resolveField(field, "fr", "constructor");
    expect(typeof r).toBe("string");
    // Fallback to the first existing key.
    expect(r).toBe("Titel");
  });

  it("returns no non-string when the JSONB holds no string", () => {
    // A JSONB field can carry anything. Until now a number ran unchecked
    // through `??` and was returned as `string` — measured against
    // 01d0e4cc: `resolveField({de: 42, …}, "de", "en")` returned the NUMBER
    // 42.
    //
    // The fallback chain itself stays unchanged (user language →
    // organisation language → FIRST key, not: first usable one); the only
    // new thing is that a non-string counts as "not present" and thus ""
    // comes out instead of a wrongly typed value.
    const mixed = { de: 42, en: { a: 1 }, fr: "Titre" } as unknown as Record<
      string,
      string
    >;
    expect(typeof resolveField(mixed, "de", "en")).toBe("string");
    expect(resolveField(mixed, "de", "en")).toBe("");
    // If there is a string at the user language, it applies as before.
    expect(resolveField(mixed, "fr", "en")).toBe("Titre");
  });

  it("behaves unchanged for ordinary language codes", () => {
    expect(resolveField(field, "de", "en")).toBe("Titel");
    expect(resolveField(field, "en", "de")).toBe("Title");
    expect(resolveField(field, "fr", "en")).toBe("Title");
    expect(resolveField(field, "fr", "es")).toBe("Titel");
    expect(resolveField({}, "de", "en")).toBe("");
  });
});
