"use client";

import { useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { SUPPORTED_LOCALES, LOCALE_ENDONYMS } from "@grc/shared/locales";

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

/**
 * [ARCTOS-FULL-2026-08-31 · OP-070] Language choice for visitors who never
 * log in.
 *
 * Why this component has to exist, and why translating the portal pages
 * without it would have been a step backwards:
 *
 * `src/i18n/request.ts` derives the locale from the request, and until
 * OP-341 the only thing it looked at was the `NEXT_LOCALE` cookie -- which
 * was written in exactly one place, `api/v1/users/[id]/profile`, i.e. only
 * AFTER a login. A supplier in the due-diligence portal, a whistleblower in
 * the reporting channel and a visitor to the trust centre never log in. For
 * them the locale was the default, whatever they wanted.
 *
 * The two pages `dd/expired` and `dd/[token]/complete` were hard-wired to
 * ENGLISH. Binding them to the catalogue alone would have shown the
 * English-speaking supplier German from then on -- the opposite of the goal.
 * Only the choice makes the change an improvement for both groups.
 *
 * The cookie is set here in the browser on purpose and not through a route:
 * the portal paths are unauthenticated (`middleware.ts`), and a writing route
 * would be a new exposed surface. `SameSite=Lax` and no `Secure` in
 * plaintext development match what `profile/route.ts` already sets; the
 * cookie carries no personal detail, only a language code.
 *
 * [OP-341] Two things changed. The buttons are no longer a pair written out
 * here -- they are `SUPPORTED_LOCALES`, so a third language appears in the
 * picker by being added to the platform's locale set and nowhere else. And
 * this switcher is no longer the ONLY way a portal visitor can be served
 * their own language: `readRequestLocale()` now reads `Accept-Language` too,
 * so most of them arrive correctly served and use these buttons to
 * contradict their browser rather than to be understood at all.
 */

/**
 * [Welle 7a · OP-080] Writing the cookie sits at module level, not in the
 * component body.
 *
 * `react-hooks/immutability` flagged the assignment to `document.cookie`
 * inside the component body ("Modifying a variable defined outside a
 * component or hook is not allowed"). The rule cannot see that `choose` only
 * ever runs from an event handler -- it sees an assignment to an outside
 * value in a component body, and that is the shape that turns into an
 * uncommitted side effect when a render is discarded. Measured: the same
 * assignment in a module-level function is NOT flagged -- and that is where
 * it belongs anyway, because the cookie's name and attributes are a matter of
 * their own and not of a row of buttons.
 */
function writeLocaleCookie(locale: string): void {
  document.cookie = `NEXT_LOCALE=${locale}; path=/; max-age=${ONE_YEAR_SECONDS}; SameSite=Lax`;
}

export function LocaleSwitcher() {
  const active = useLocale();
  // `localeSwitch.de` / `.en` are ENDONYMS -- "Deutsch" and "English" read
  // the same in both catalogues. That is not a translation slip but the rule
  // for a language picker: whoever cannot read the current interface has to
  // find their own language in their own spelling.
  //
  // [OP-341] The catalogue is still asked first, so a translator keeps the
  // last word, but a locale it has no key for falls back to the endonym from
  // the platform's locale set instead of rendering the key path. Adding a
  // language therefore needs no catalogue entry here to be usable -- see
  // `docs/i18n-add-a-language.md`.
  const t = useTranslations("localeSwitch");
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function choose(locale: string) {
    writeLocaleCookie(locale);
    // `refresh()` re-renders the server tree; the new cookie value is already
    // present on that round trip, so `getRequestConfig` picks it up.
    startTransition(() => router.refresh());
  }

  return (
    <div
      className="flex items-center gap-1 rounded-lg border border-gray-200 p-0.5"
      role="group"
      aria-label={t("label")}
    >
      {SUPPORTED_LOCALES.map((locale) => (
        <button
          key={locale}
          type="button"
          onClick={() => choose(locale)}
          disabled={pending}
          aria-current={locale === active ? "true" : undefined}
          className={
            locale === active
              ? "rounded-md bg-blue-100 px-2.5 py-1 text-xs font-medium text-blue-900"
              : "rounded-md px-2.5 py-1 text-xs text-gray-500 hover:bg-gray-100 disabled:opacity-50"
          }
        >
          {t.has(locale) ? t(locale) : LOCALE_ENDONYMS[locale]}
        </button>
      ))}
    </div>
  );
}
