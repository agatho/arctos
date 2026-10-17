# Adding a language

ARCTOS ships `en` (the default) and `de`. Nothing in the platform is built for
exactly two languages any more — this document is the whole procedure for a
third, and the list is short on purpose.

Written for OP-341. If a step here turns out to be wrong, the step is the bug:
the point of the exercise was that adding a language should not require reading
the code.

## The three steps

### 1. Declare the locale

`packages/shared/src/locales.ts`:

```ts
export const SUPPORTED_LOCALES = ["en", "de", "fr"] as const;

export const LOCALE_ENDONYMS: Record<SupportedLocale, string> = {
  en: "English",
  de: "Deutsch",
  fr: "Français",
};

export const LOCALE_INTL_TAGS: Record<SupportedLocale, string> = {
  en: "en-US",
  de: "de-DE",
  fr: "fr-FR",
};
```

Three literal edits, and TypeScript names the two records if you forget one.
The code is a BCP-47 **base** language (`fr`, not `fr-FR`); region variants are
resolved onto their base at request time, so a visitor arriving as `fr-CA` is
served `fr` rather than being pushed to English. The `Intl` tag is where the
region belongs, because that is what decides date and number order.

The array order is the order the locale picker shows.

**Why this file and not a directory scan.** The locale set reaches the browser
— the picker renders it — and a bundler needs static `import()` specifiers. One
hand-maintained array is the irreducible minimum. It is the only one: step 3
checks that it agrees with what is on disk.

If the language is not already one of the eight **content** languages in
`packages/shared/src/utils/language-resolver.ts` (`SUPPORTED_LANGUAGES`), add
it there too. Those are two different lists for a good reason — a content
language only needs somebody to type a risk title in it, an interface locale
needs 81 translated files — but the invariant runs one way: every interface
locale must also be a content language, or a user reading the interface in it
cannot read entity titles in it. `packages/shared/tests/locales.test.ts` holds
that way round.

### 2. Create the catalogue

```
apps/web/messages/fr/
```

Copy from `apps/web/messages/en/` and translate. **A partial catalogue is a
usable catalogue**: `apps/web/src/i18n/request.ts` deep-merges the default
locale's messages _under_ the requested one, so every key you have not
translated yet renders in English rather than as a raw key path. Translating
`common.json` first and nothing else is a legitimate first commit.

Two rules the catalogue has to follow, both already enforced:

- **No dotted keys.** next-intl reads a dot as nesting, so `"a.b": "x"` and
  `{"a": {"b": "x"}}` are not the same thing to it.
- **Namespace file names match `en/`.** A namespace file with no counterpart in
  the default locale will be reported as `extra` by the coverage audit, because
  nothing fills it in for anybody else.

You do **not** need to touch the namespace list in `src/i18n/request.ts`. That
list is namespaces, not languages, and a file missing from a locale's directory
resolves to `{}` and falls back.

### 3. Run the audits

```sh
npx tsx apps/web/scripts/build-messages.ts     # one bundle per locale directory
node scripts/audit-i18n-usage.mjs              # declared set vs. directories
node scripts/audit-i18n-coverage.mjs --check   # key parity against the default
node scripts/i18n-key-inventory.mjs --check    # no key silently disappeared
```

`audit-i18n-usage.mjs` is the one that catches a half-finished job in either
direction: a declared locale with no directory (the picker offers a language
whose every string comes from the fallback) and a directory nobody declared
(bundled by `prebuild`, then never served). Both are fatal there.

`audit-i18n-coverage.mjs --check` is stricter than you may want on day one —
any missing key fails it. That is deliberate for the two shipped languages. A
new language that is being filled in over several commits should be added to
`SUPPORTED_LOCALES` **last**, once its catalogue is complete; until then the
directory alone lets you work and the audit tells you how far along you are
(run it without `--check` to get the report).

## What this does and does not buy

| Surface                        | Works for a new language?                     |
| ------------------------------ | --------------------------------------------- |
| Every page and component       | yes, with English for untranslated keys       |
| Locale picker                  | yes, labelled with the endonym                |
| Dates and numbers              | yes, via `LOCALE_INTL_TAGS`                   |
| `Accept-Language` matching     | yes, including region variants                |
| Profile language setting       | yes, the route validates the declared set     |
| Mail: generic notifications    | needs `packages/email/src/messages/<code>.ts` |
| Mail: the 27 bespoke templates | **no — see below**                            |

### The mail templates are the one real limit

The 27 components under `packages/email/src/templates/` carry their text
inline, as 150 occurrences of `lang === "de" ? "…" : "…"`. There are two
branches and no way to add a third from the outside.

`renderMessage()` therefore narrows a locale to `"de" | "en"`
(`templateLang()`), and anything that is not German takes the English branch —
the documented fallback, not an accident. So a French recipient gets an English
notification mail while reading a French interface. That is a known gap with a
measured size, not a surprise waiting in production.

Closing it means moving those 150 strings into the catalogue under
`packages/email/src/messages/`, which already works the way it needs to:
`resolveBody()` takes a language tag, resolves region variants, and falls back
to the default locale's catalogue per key. The generic notification body — the
one most mail goes out as — is already translatable by dropping in a
`messages/<code>.ts` and adding it to the `catalogues` map there.

## What to leave alone

Several feature-level routes still validate `z.enum(["de", "en"])` — the AI
prompt locales (`packages/ai/src/prompts/*`), the three report languages, the
whistleblowing intake language. Those are **not** oversights of this work:
each one has hand-written per-language content behind it (a prompt, a report
heading, a legal notice). Widening the enum without that content would make the
API accept a language it then silently renders in another. They widen when
their content does, one feature at a time.
