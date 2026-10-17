// [OP-285/286/287] Which post-flow notice the login page shows.
//
// This lives outside the page because the page is a client component with
// next-auth, next-intl, motion and lucide imports, so a test cannot reach it.
// The first version of `login-notice-keys.test.ts` worked around that by
// copying the page's `NOTICES` array into the test — which guarded nothing:
// reversing the array in the page left all six tests green. A duplicated
// constant is not a contract, it is two constants.
//
// The order is behaviour, not style. `find` returns the first match, so a link
// carrying two markers resolves to whichever comes first, and that must be the
// conservative one: `joined` means "the password you just entered was NOT
// stored", and claiming success instead sends someone to a login they cannot
// complete.
export const LOGIN_NOTICES = ["joined", "set", "reset", "changed"] as const;

type LoginNotice = (typeof LOGIN_NOTICES)[number];

/**
 * The notice for a request, or undefined when none applies.
 *
 * Takes a getter rather than `URLSearchParams` so the caller can pass
 * `useSearchParams()` and a test can pass a plain object. Only the allowlisted
 * names are ever read, and only the exact value `"1"` counts — the result
 * indexes an i18n key, so a page must not render a message chosen by whoever
 * crafted the link.
 */
export function selectLoginNotice(
  get: (key: string) => string | null,
): LoginNotice | undefined {
  return LOGIN_NOTICES.find((name) => get(name) === "1");
}
