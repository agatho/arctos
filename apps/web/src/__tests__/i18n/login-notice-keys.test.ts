// [OP-285/286/287] The login page's post-flow notices.
//
// Two things need guarding and the first version of this file guarded
// neither properly.
//
// The page renders `t(`notice.${notice}`)` — a COMPUTED key, which
// `scripts/audit-i18n-usage.mjs` cannot see, because it matches literal
// `t("...")` calls. The whole group could vanish from a locale and the i18n
// gate would stay green while someone who had just set a password saw a raw
// key path.
//
// And the selection ORDER is behaviour: `find` returns the first match, so a
// link carrying two markers resolves to whichever comes first, and that must
// be the conservative one.
//
// The first version copied the page's `NOTICES` array into the test and
// asserted things about the copy. That is a tautology: a reviewer reversed the
// order in the PAGE and all six tests stayed green, and added a fifth
// untranslated marker to the page with the same result. The list and the
// selection now live in `@/lib/login-notices`, which the page imports, so
// these assertions are about the code that runs.
import { describe, it, expect } from "vitest";
import { LOGIN_NOTICES, selectLoginNotice } from "../../lib/login-notices";
import de from "../../../messages/de/identity.json";
import en from "../../../messages/en/identity.json";

const params = (...present: string[]) => {
  const set = new Set(present);
  return (key: string) => (set.has(key) ? "1" : null);
};

describe("login notice selection", () => {
  it("returns nothing when no marker is present", () => {
    expect(selectLoginNotice(params())).toBeUndefined();
  });

  it("ignores a marker whose value is not exactly 1", () => {
    // The result indexes an i18n key. Only the exact value counts.
    expect(selectLoginNotice(() => "yes")).toBeUndefined();
    expect(selectLoginNotice(() => "")).toBeUndefined();
    expect(selectLoginNotice(() => "true")).toBeUndefined();
  });

  it("ignores names outside the allowlist", () => {
    // `?notice=anything` must not reach `t()`.
    expect(selectLoginNotice(params("notice", "evil", "__proto__"))).toBe(
      undefined,
    );
  });

  it("returns each marker on its own", () => {
    for (const name of LOGIN_NOTICES) {
      expect(selectLoginNotice(params(name)), name).toBe(name);
    }
  });

  it("prefers `joined` when `set` is also present", () => {
    // This is the assertion the page's order has to satisfy. Reversing
    // LOGIN_NOTICES reddens it, which the copied-array version did not.
    expect(selectLoginNotice(params("set", "joined"))).toBe("joined");
    expect(selectLoginNotice(params("joined", "set"))).toBe("joined");
  });

  it("prefers `joined` over every other marker", () => {
    for (const other of LOGIN_NOTICES.filter((n) => n !== "joined")) {
      expect(selectLoginNotice(params(other, "joined")), other).toBe("joined");
    }
  });
});

describe("login notice translations", () => {
  const groups = [
    ["de", de.notice as Record<string, string>],
    ["en", en.notice as Record<string, string>],
  ] as const;

  it("covers exactly the markers the selector can return", () => {
    // Driven off LOGIN_NOTICES, so adding a marker without translating it
    // fails here rather than rendering a key path.
    for (const [name, group] of groups) {
      expect(Object.keys(group).sort(), name).toEqual(
        [...LOGIN_NOTICES].sort(),
      );
    }
  });

  it("has a real sentence for every marker in both locales", () => {
    for (const [name, group] of groups) {
      for (const key of LOGIN_NOTICES) {
        expect(group[key]?.length, `${name}.${key}`).toBeGreaterThan(10);
      }
    }
  });

  it("says in both locales that the entered password was NOT stored", () => {
    // `joined` is the one that has to carry real information. A translation
    // that merely said "welcome" would pass every other check here.
    expect(de.notice.joined).toMatch(/nicht übernommen/);
    expect(en.notice.joined).toMatch(/not stored/);
  });

  it("uses real umlauts rather than transliterations in the German copy", () => {
    // The first version of these strings was written "koennen",
    // "hinzugefuegt", "uebernommen" beside neighbouring keys using "gültig"
    // and "ändern". Checked as a property rather than a word blocklist: German
    // copy of this length that contains no umlaut at all has been
    // transliterated.
    for (const key of LOGIN_NOTICES) {
      const text = de.notice[key] ?? "";
      expect(text, `de.${key}`).toMatch(/[äöüßÄÖÜ]/);
    }
  });
});
