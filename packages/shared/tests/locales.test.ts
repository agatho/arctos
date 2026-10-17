import { describe, it, expect } from "vitest";
import {
  DEFAULT_LOCALE,
  LOCALE_ENDONYMS,
  LOCALE_INTL_TAGS,
  SUPPORTED_LOCALES,
  isSupportedLocale,
  matchLocale,
  negotiateLocale,
  parseAcceptLanguage,
} from "../src/locales";
import {
  LANGUAGE_LABELS,
  SUPPORTED_LANGUAGES,
} from "../src/utils/language-resolver";

describe("the locale set itself", () => {
  it("names the default among the locales it supports", () => {
    // Not a tautology: `DEFAULT_LOCALE` is the catalogue every other locale is
    // merged over and the language every mail falls back to. A value outside
    // the set would make both of those unresolvable at runtime, in a place
    // with no reader -- a template on a cron path, say.
    expect(SUPPORTED_LOCALES).toContain(DEFAULT_LOCALE);
  });

  it("carries an endonym and an Intl tag for every locale", () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(LOCALE_ENDONYMS[locale]).toBeTruthy();
      expect(LOCALE_INTL_TAGS[locale]).toMatch(/^[a-z]{2}(-[A-Z]{2})?$/);
    }
  });

  it("uses Intl tags a runtime actually accepts", () => {
    // The tags decide date and number order. A typo would not throw where it
    // is written -- it would throw inside whichever page first formatted a
    // date in that language.
    for (const locale of SUPPORTED_LOCALES) {
      expect(() =>
        new Intl.DateTimeFormat(LOCALE_INTL_TAGS[locale]).format(new Date()),
      ).not.toThrow();
    }
  });
});

describe("isSupportedLocale", () => {
  it("accepts the exact codes and nothing else", () => {
    expect(isSupportedLocale("de")).toBe(true);
    expect(isSupportedLocale("en")).toBe(true);
    // A region variant is a tag to be resolved, not a supported locale: it
    // has no catalogue of its own. `matchLocale` is the function for that.
    expect(isSupportedLocale("de-AT")).toBe(false);
    expect(isSupportedLocale("fr")).toBe(false);
    expect(isSupportedLocale(undefined)).toBe(false);
    expect(isSupportedLocale(42)).toBe(false);
  });
});

describe("matchLocale", () => {
  it("resolves a region variant onto its base language", () => {
    expect(matchLocale("de-AT")).toBe("de");
    expect(matchLocale("de_DE")).toBe("de");
    expect(matchLocale("en-GB")).toBe("en");
    expect(matchLocale("DE")).toBe("de");
    expect(matchLocale("  de-ch  ")).toBe("de");
  });

  it("returns null for anything it cannot serve", () => {
    // Null and not the default: the caller decides what no evidence means.
    // `readRequestLocale` moves on to the next source; `negotiateLocale`
    // stops.
    expect(matchLocale("fr")).toBeNull();
    expect(matchLocale("")).toBeNull();
    expect(matchLocale("   ")).toBeNull();
    expect(matchLocale(null)).toBeNull();
    expect(matchLocale(undefined)).toBeNull();
  });

  it("does not match a prefix that is not a whole subtag", () => {
    // "den" starts with "de". Serving German to somebody who asked for a
    // different language because its name begins the same way is the kind of
    // matching that looks clever until it is wrong.
    expect(matchLocale("den")).toBeNull();
    expect(matchLocale("enm")).toBeNull();
  });
});

describe("parseAcceptLanguage", () => {
  it("returns the tags in descending order of weight", () => {
    expect(parseAcceptLanguage("de-AT,de;q=0.9,en;q=0.8")).toEqual([
      "de-AT",
      "de",
      "en",
    ]);
    expect(parseAcceptLanguage("en;q=0.2,fr;q=0.9,de;q=0.5")).toEqual([
      "fr",
      "de",
      "en",
    ]);
  });

  it("keeps header order among tags of equal weight", () => {
    expect(parseAcceptLanguage("fr,de,en")).toEqual(["fr", "de", "en"]);
  });

  it("drops the wildcard and q=0", () => {
    // `*` means "anything", which the default locale already answers, and
    // `q=0` means "not this one" (RFC 9110). Honouring either would turn a
    // refusal into a preference.
    expect(parseAcceptLanguage("de;q=0,en;q=0.5,*;q=0.1")).toEqual(["en"]);
  });

  it("treats a malformed weight as no preference", () => {
    // This header is attacker-controllable. A browser that cannot write a
    // weight has not expressed a preference worth honouring, so the tag is
    // dropped rather than promoted to q=1.
    expect(parseAcceptLanguage("de;q=abc,en")).toEqual(["en"]);
  });

  it("survives whitespace, empty parts and no header at all", () => {
    expect(parseAcceptLanguage(" de , en ")).toEqual(["de", "en"]);
    expect(parseAcceptLanguage(",,")).toEqual([]);
    expect(parseAcceptLanguage("")).toEqual([]);
    expect(parseAcceptLanguage(null)).toEqual([]);
    expect(parseAcceptLanguage(undefined)).toEqual([]);
  });
});

describe("negotiateLocale", () => {
  it("takes the first preference it can serve", () => {
    expect(negotiateLocale("fr", "de", "en")).toBe("de");
    expect(negotiateLocale("de-AT")).toBe("de");
  });

  it("skips missing sources without the caller having to branch", () => {
    expect(negotiateLocale(null, undefined, "en-GB")).toBe("en");
  });

  it("falls back to the default when nothing fits", () => {
    expect(negotiateLocale("fr", "it")).toBe(DEFAULT_LOCALE);
    expect(negotiateLocale()).toBe(DEFAULT_LOCALE);
  });

  it("composes with parseAcceptLanguage the way the request path uses it", () => {
    // The whole of what a visitor with no cookie gets: a French browser that
    // will also take English is served English, not the platform default by
    // accident of German being first in the array.
    expect(
      negotiateLocale(...parseAcceptLanguage("fr-FR,fr;q=0.9,en;q=0.7")),
    ).toBe("en");
    expect(negotiateLocale(...parseAcceptLanguage("de-AT,de;q=0.9"))).toBe(
      "de",
    );
    expect(negotiateLocale(...parseAcceptLanguage("ja,ko;q=0.8"))).toBe(
      DEFAULT_LOCALE,
    );
  });
});

describe("interface locales against content languages", () => {
  // [OP-341] Two lists exist and both are right. An interface locale needs 81
  // translated namespace files; a content language needs somebody to type a
  // risk title. So the content list is the wider one -- and the invariant
  // between them runs ONE way only.
  it("offers no interface locale that content cannot be written in", () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(SUPPORTED_LANGUAGES as readonly string[]).toContain(locale);
    }
  });

  it("does not require every content language to have an interface", () => {
    // Stated as a test so that nobody "fixes" the asymmetry by widening
    // `SUPPORTED_LOCALES` to match: that would offer a language in the
    // picker whose every string comes from the fallback.
    expect(SUPPORTED_LANGUAGES.length).toBeGreaterThan(
      SUPPORTED_LOCALES.length,
    );
  });

  it("can name every content language", () => {
    for (const language of SUPPORTED_LANGUAGES) {
      expect(LANGUAGE_LABELS[language]).toBeTruthy();
    }
  });
});
