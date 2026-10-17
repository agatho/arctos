import { cookies, headers } from "next/headers";
import {
  DEFAULT_LOCALE,
  matchLocale,
  negotiateLocale,
  parseAcceptLanguage,
  type SupportedLocale,
} from "@grc/shared/locales";

const LOCALE_COOKIE = "NEXT_LOCALE";

/**
 * The locale the current visitor is being served.
 *
 * Two sources of evidence, in this order:
 *
 *   1. the `NEXT_LOCALE` cookie -- a choice this person actually made, either
 *      in `components/layout/locale-switcher.tsx` or by saving a language in
 *      their profile (`api/v1/users/[id]/profile`), which writes the same
 *      cookie;
 *   2. the `Accept-Language` header -- what their browser is configured for;
 *
 * and `DEFAULT_LOCALE` when neither says anything we can serve.
 *
 * [OP-326] It exists because the page and the mail disagreed. Four call sites
 * passed a hardcoded `locale: "en"`, while the page beside them rendered in
 * German: a German-speaking applicant filled in a German form and received an
 * English message. The resolution used to live inline in `i18n/request.ts`
 * only, so a second caller had no way to agree with it except by copying it,
 * and copies drift. Both now read this one function, which makes the page and
 * the mail structurally unable to disagree.
 *
 * [OP-341] The header is the second source because of what the cookie cannot
 * do: it is only there once somebody has already chosen, and the portals
 * (supplier due diligence, the whistleblowing channel, the trust centre) are
 * used without ever logging in and mostly without ever finding the switcher.
 * For every one of those visitors the answer used to be the default locale
 * flat -- so a French supplier was served German, having said in the request
 * itself that they would rather have English. Honouring the header costs one
 * read and answers them.
 *
 * WHO MAY USE THIS, AND WHO MAY NOT. Both sources belong to whoever is making
 * the request, so this is the right answer exactly when the requester and the
 * recipient are the same person -- registering, and verifying an address.
 * It is the WRONG source when a reviewer acts on someone else's behalf
 * (`registrations/[id]/approve`, `registrations/[id]/resend`): the reviewer's
 * browser is not the applicant's language. Using it there would rebuild
 * OP-224 ("the text is fixed when it is written, the recipient is only known
 * when it is read"). Those two routes need the locale recorded on the request
 * row instead -- see OP-326.
 */
export async function readRequestLocale(): Promise<SupportedLocale> {
  try {
    const stored = (await cookies()).get(LOCALE_COOKIE)?.value;
    // A region variant is honoured rather than discarded: somebody arriving
    // with `de-AT` gets the `de` catalogue, not the default.
    const chosen = matchLocale(stored);
    if (chosen) return chosen;
  } catch {
    // `cookies()` throws outside a request scope -- static generation, for
    // one. There is no visitor to have a preference there, so the default is
    // not a consolation prize but the correct answer.
  }

  try {
    const accepted = (await headers()).get("accept-language");
    return negotiateLocale(...parseAcceptLanguage(accepted));
  } catch {
    // Same as above, kept as its own block rather than wrapping both reads in
    // one `try`: a throwing `headers()` must not be able to discard a cookie
    // that was read successfully.
  }

  return DEFAULT_LOCALE;
}
