/**
 * [OP-341] The platform's locale set, and the rules for picking one.
 *
 * WHY THIS MODULE EXISTS. Until now the answer to "which languages does
 * ARCTOS speak?" was written down in nine places — `apps/web/messages/`,
 * `src/lib/request-locale.ts`, `components/layout/locale-switcher.tsx`,
 * `lib/format-date.ts`, `scripts/build-messages.ts`, two audit scripts,
 * `packages/mail/src/{enqueue,claim,dispatch}.ts` and
 * `packages/email/src/messages/index.ts` — each as its own `"de" | "en"`.
 * Nine copies of one fact is nine chances to disagree, and they did: a mail
 * row with a locale of anything but exactly `"en"` was rendered in German
 * (`dispatch.ts`), and `formatDate("fr", …)` produced German date order.
 * Adding a tenth language meant finding all nine.
 *
 * The one array below is now the whole answer. Everything else derives from
 * it, so adding a language is a catalogue directory plus one entry here —
 * see `docs/i18n-add-a-language.md`.
 *
 * WHY THE LIST CANNOT BE READ FROM DISK. `apps/web/messages/<code>/` is the
 * natural place to look, and the build-time script does exactly that. The
 * browser bundle cannot: the locale set reaches the client (the switcher
 * renders it), and a bundler needs static `import()` specifiers. One
 * hand-maintained array is the irreducible minimum, and
 * `scripts/audit-i18n-usage.mjs` is what stops it drifting from the
 * directories.
 *
 * WHY THE DEFAULT IS ENGLISH. Decided 2026-10-15 by the owner, closing the
 * product question OP-326 left open: the audience is European and not
 * German-speaking, so the language to fall back on when nothing is known
 * about the reader is English. German is not demoted — a German browser
 * still gets German, now by negotiation rather than by accident of being the
 * default. What changed is the answer for everybody else: a French visitor
 * used to be served German.
 */

/**
 * Locales the platform ships a message catalogue for, in the order a locale
 * picker shows them. The default comes first.
 *
 * A code here is a BCP-47 base language (`de`, not `de-DE`). Region variants
 * are resolved onto their base by `matchLocale`, so a visitor sending
 * `de-AT` is served the `de` catalogue rather than being pushed to the
 * default.
 */
export const SUPPORTED_LOCALES = ["en", "de"] as const;

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

/**
 * The locale to serve when the reader's own is unknown or unsupported.
 *
 * Read by the page (`apps/web/src/i18n/request.ts`, as the catalogue the
 * requested locale is merged over) and by the mail path
 * (`packages/mail/src/enqueue.ts`) alike. That those two agree is not a
 * detail: OP-326 was the defect of them disagreeing, and a single constant
 * is what makes disagreeing impossible rather than merely unlikely.
 */
export const DEFAULT_LOCALE: SupportedLocale = "en";

/**
 * Each locale's name in its own language and spelling.
 *
 * Endonyms, deliberately: whoever cannot read the current interface has to be
 * able to find their own language in it. They live in code rather than in the
 * translation catalogues because they are identical in every catalogue — an
 * endonym is not a translation — and because a locale whose catalogue is only
 * half filled must still be able to name itself in the picker.
 */
export const LOCALE_ENDONYMS: Record<SupportedLocale, string> = {
  en: "English",
  de: "Deutsch",
};

/**
 * The full IETF tag each locale is formatted with by `Intl`.
 *
 * A base language is not enough for dates and numbers: `en` alone leaves the
 * date order to the runtime's default region, and AGENTS.md promises
 * `MM/dd/yyyy` for English and `dd.MM.yyyy` for German. The region is the
 * part that decides that, so it is named here.
 */
export const LOCALE_INTL_TAGS: Record<SupportedLocale, string> = {
  en: "en-US",
  de: "de-DE",
};

export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return (
    typeof value === "string" &&
    (SUPPORTED_LOCALES as readonly string[]).includes(value)
  );
}

/**
 * Resolve one language tag onto a supported locale, or `null` if none fits.
 *
 * Matches the exact code first, then the base language, so `de-AT`, `de_DE`
 * and `DE` all land on `de`. `null` rather than the default locale is the
 * return on no match, because the callers differ in what they then do: the
 * cookie reader moves on to the next source of evidence, while
 * `negotiateLocale` ends the search.
 */
export function matchLocale(
  tag: string | null | undefined,
): SupportedLocale | null {
  if (!tag) return null;
  const normalised = tag.trim().toLowerCase();
  if (!normalised) return null;
  const exact = SUPPORTED_LOCALES.find((locale) => locale === normalised);
  if (exact) return exact;
  const base = normalised.split(/[-_]/)[0];
  return SUPPORTED_LOCALES.find((locale) => locale === base) ?? null;
}

/**
 * The language tags of an `Accept-Language` header, best first.
 *
 * `"de-AT,de;q=0.9,en;q=0.8,*;q=0.5"` becomes `["de-AT", "de", "en"]`.
 * The wildcard is dropped — it means "anything", which is what the default
 * locale already answers — and so is `q=0`, which per RFC 9110 means "not
 * this one". Tags of equal weight keep the order the header gave them, which
 * `Array.prototype.sort` guarantees by being stable.
 *
 * A malformed `q` is treated as 0 and the tag dropped, rather than as 1:
 * this header is attacker-controllable, and a browser that cannot write a
 * weight has not expressed a preference worth honouring.
 */
export function parseAcceptLanguage(
  header: string | null | undefined,
): string[] {
  if (!header) return [];
  return header
    .split(",")
    .map((part) => {
      const [tag, ...parameters] = part.split(";");
      const q = parameters
        .map((parameter) => parameter.trim())
        .find((parameter) => parameter.startsWith("q="));
      const weight = q === undefined ? 1 : Number.parseFloat(q.slice(2));
      return {
        tag: (tag ?? "").trim(),
        weight: Number.isFinite(weight) ? weight : 0,
      };
    })
    .filter(
      (entry) => entry.tag !== "" && entry.tag !== "*" && entry.weight > 0,
    )
    .sort((a, b) => b.weight - a.weight)
    .map((entry) => entry.tag);
}

/**
 * The first of the given preferences that the platform can serve, else
 * `DEFAULT_LOCALE`.
 *
 * Callers pass their evidence in descending order of authority — a stored
 * choice before a browser hint — and may pass `null`/`undefined` freely, so
 * that a missing source needs no branch at the call site.
 */
export function negotiateLocale(
  ...preferences: Array<string | null | undefined>
): SupportedLocale {
  for (const preference of preferences) {
    const matched = matchLocale(preference);
    if (matched) return matched;
  }
  return DEFAULT_LOCALE;
}

// ─── [OP-506] Time zone of output (OP-450) ───────────────────────────────
//
// A timestamp in a notification, a mail or a PDF ("72-hour deadline",
// "expires at", "generated at") was shown in the server's zone — UTC in
// every deployment — or not formatted at all. Each organisation now has a
// time zone (`organization.time_zone`, migration 0522), and server output
// shows timestamps in it, with the zone's short name so a reader elsewhere
// is not misled. Calendar days (`YYYY-MM-DD`) are not timestamps and stay
// zone-free.

/** The zone of an organisation that has not chosen one. */
export const DEFAULT_TIME_ZONE = "Europe/Berlin";

/** True for an IANA zone name the runtime knows (`Europe/Berlin`, `UTC`). */
export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 64) {
    return false;
  }
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** `value` if it is a valid zone, else the default. */
export function resolveTimeZone(value: unknown): string {
  return isValidTimeZone(value) ? value : DEFAULT_TIME_ZONE;
}

/**
 * A timestamp as date and time in `timeZone`, in the format of `locale`,
 * with the zone's short name: "29.03.2026, 03:30 MESZ" /
 * "03/29/2026, 3:30 AM GMT+2". Unparseable input is returned unchanged.
 */
export function formatTimestampIn(
  value: Date | string,
  locale: string,
  timeZone: string,
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const lang = matchLocale(locale) ?? DEFAULT_LOCALE;
  const en = lang === "en";
  return new Intl.DateTimeFormat(LOCALE_INTL_TAGS[lang], {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: en ? "numeric" : "2-digit",
    minute: "2-digit",
    hour12: en,
    timeZone: resolveTimeZone(timeZone),
    timeZoneName: "short",
  }).format(date);
}

/**
 * The calendar day of a timestamp in `timeZone`, as `YYYY-MM-DD` — a machine
 * value, not a display format: "today" for a due-date comparison, or the day
 * an Excel date cell stores. 23:30 UTC on 31 March is 2026-04-01 in Berlin
 * and 2026-03-31 in New York.
 */
export function calendarDayIn(value: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: resolveTimeZone(timeZone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}
