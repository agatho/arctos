// [OP-224] Structured, localised mail bodies — see `de.ts` for the defect
// this fixes. `MailBodyKey` and `resolveBody` are the public surface;
// `GenericNotification` and `renderTemplate` consume them (see
// `packages/email/src/render.ts` and
// `packages/email/src/templates/GenericNotification.tsx`).

import {
  DEFAULT_LOCALE,
  DEFAULT_TIME_ZONE,
  LOCALE_INTL_TAGS,
  formatTimestampIn,
  matchLocale,
} from "@grc/shared/locales";
import { messages as de } from "./de";
import { messages as en } from "./en";
import {
  de as deLabels,
  en as enLabels,
  LABELLED_PARAMS,
} from "./value-labels";

export type MailBodyKey = keyof typeof de;

/** Every known body key, for the migration ratchet (`scripts/audit-mail-body-keys.mjs`). */
export const MAIL_BODY_KEYS = Object.keys(de) as MailBodyKey[];

const catalogues = { de, en } as const;

/**
 * Substitutes `{name}` placeholders from `params`. A placeholder with no
 * matching param is left in the output verbatim (`match`), deliberately —
 * see `resolveBody` below for why this must never throw.
 */
function interpolate(
  template: string,
  params: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/**
 * Resolves a body key + params to `{title, message}` in the requested
 * language. Falls back to the DEFAULT locale's entry if a key is somehow
 * missing from the requested one — the shipped catalogues are kept in
 * lockstep by `messages.test.ts`, so for those this is a defence, not an
 * expected path.
 *
 * [OP-341] `locale` is a language tag, not one of two literals. A tag with a
 * region (`de-AT`) resolves onto its base language, and a tag with no
 * catalogue at all resolves onto the default rather than onto German — which
 * is what `lang` being typed `"de" | "en"` quietly did to every third
 * language.
 *
 * A missing param leaves its `{placeholder}` in the output as literal text
 * rather than throwing — deliberately, and this must not change. A caller
 * that forgets a param (or a cron whose data shape drifts) still gets a
 * mail out with an ugly gap, not a thrown error that drops the send
 * entirely. Some of these bodies are statutory deadline notices (GDPR
 * Art. 33, HinSchG §17); an ugly-but-delivered notice beats a
 * correctly-formatted one that never left the queue.
 */
const valueLabels = { de: deLabels, en: enLabels } as const;

/**
 * [OP-450] Params that carry a calendar date or a timestamp. A value of the
 * form `yyyy-mm-dd` is shown in the reader's format (30.11.2026 /
 * 11/30/2026), in UTC so the day cannot move. [OP-506] An ISO timestamp is
 * shown as date and time in the organisation's time zone, with the zone's
 * name ("29.03.2026, 03:30 MESZ"); without one, in DEFAULT_TIME_ZONE.
 */
const DATE_PARAMS = new Set([
  "assessedDate",
  "deadline",
  "deadline72h",
  "dueDate",
  "expiresAt",
  "expirationDate",
  "lastDate",
  "lastTestedDate",
  "newExpDate",
  "plannedDate",
  "plannedStart",
  "reviewDate",
  "testDate",
  "validUntil",
]);
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
/** [OP-506] An ISO-8601 timestamp (`Date.prototype.toISOString` and the like). */
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;

/**
 * [OP-497] Params that carry an amount in euros, passed as a number and
 * shown in the reader's currency format (1.250.000 € / €1,250,000).
 */
const EUR_PARAMS = new Set(["aleEur", "thresholdEur"]);

/**
 * [OP-450] Replaces coded values of the params in `LABELLED_PARAMS` with
 * their label in `lang` ("in_review" → "In Prüfung"). Case-insensitive, so the
 * upper-case KRI states ("GREEN") resolve too. An unknown value stays as it
 * is: a status added later shows its code rather than an empty gap.
 */
function labelParams(
  params: Record<string, string | number>,
  lang: string,
  timeZone: string,
): Record<string, string | number> {
  const all: Record<string, Record<string, string>> = valueLabels;
  const labels = all[lang] ?? all[DEFAULT_LOCALE] ?? {};
  const tags: Record<string, string> = LOCALE_INTL_TAGS;
  const dateFormat = new Intl.DateTimeFormat(
    tags[lang] ?? tags[DEFAULT_LOCALE],
    { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" },
  );
  let out: Record<string, string | number> | null = null;
  for (const [k, v] of Object.entries(params)) {
    if (typeof v === "number" && EUR_PARAMS.has(k) && Number.isFinite(v)) {
      out ??= { ...params };
      out[k] = new Intl.NumberFormat(tags[lang] ?? tags[DEFAULT_LOCALE], {
        style: "currency",
        currency: "EUR",
        maximumFractionDigits: 0,
      }).format(v);
      continue;
    }
    if (typeof v !== "string") continue;
    let next: string | undefined;
    if (LABELLED_PARAMS.has(k)) {
      next = labels[v.toLowerCase()];
    } else if (DATE_PARAMS.has(k) && DATE_ONLY.test(v)) {
      // A calendar date, formatted in UTC so it cannot move by a day.
      next = dateFormat.format(new Date(`${v}T00:00:00Z`));
    } else if (DATE_PARAMS.has(k) && TIMESTAMP.test(v)) {
      // [OP-506] A point in time, in the organisation's zone.
      const formatted = formatTimestampIn(v, lang, timeZone);
      if (formatted !== v) next = formatted;
    }
    if (next === undefined) continue;
    out ??= { ...params };
    out[k] = next;
  }
  return out ?? params;
}

/**
 * [OP-533] A param `x` may travel with a German variant `xDe` — the name of a
 * programme step copied from a bilingual template, whose English text is in
 * `x`. A German reader gets the variant, everyone else `x`; an empty variant
 * falls back to `x`. The variant itself is never interpolated.
 */
function pickParamLanguage(
  params: Record<string, string | number>,
  lang: string,
): Record<string, string | number> {
  let out: Record<string, string | number> | null = null;
  for (const [k, v] of Object.entries(params)) {
    if (k.length <= 2 || !k.endsWith("De")) continue;
    const base = k.slice(0, -2);
    if (!(base in params)) continue;
    out ??= { ...params };
    delete out[k];
    if (lang === "de" && typeof v === "string" && v.trim() !== "") {
      out[base] = v;
    }
  }
  return out ?? params;
}

export function resolveBody(
  key: MailBodyKey,
  params: Record<string, string | number>,
  locale: string,
  /** [OP-506] The organisation's time zone, for timestamp params. */
  timeZone: string = DEFAULT_TIME_ZONE,
): { title: string; message: string } {
  const lang = matchLocale(locale) ?? DEFAULT_LOCALE;
  const catalogue = catalogues[lang];
  const entry = catalogue[key] ?? catalogues[DEFAULT_LOCALE][key];
  const labelled = labelParams(pickParamLanguage(params, lang), lang, timeZone);
  return {
    title: interpolate(entry.title, labelled),
    message: interpolate(entry.message, labelled),
  };
}

const KNOWN_BODY_KEYS = new Set<string>(MAIL_BODY_KEYS);

interface StoredNotificationText {
  title: string;
  message: string | null;
  templateData: unknown;
}

/**
 * [OP-428 · OP-444] A stored notification in the reader's language. A row
 * whose `templateData` carries a known `bodyKey` is rendered from this
 * catalogue with its `bodyParams`; any other row keeps its stored strings.
 * Used by the in-app list (apps/web) and the digest mail (apps/worker), so
 * both show the same text.
 */
export function localiseNotification<T extends StoredNotificationText>(
  row: T,
  locale: string,
  /** [OP-506] The organisation's time zone, for timestamp params. */
  timeZone: string = DEFAULT_TIME_ZONE,
): T {
  const data = row.templateData as Record<string, unknown> | null;
  const key = data?.bodyKey;
  if (typeof key !== "string" || !KNOWN_BODY_KEYS.has(key)) return row;
  const raw = data?.bodyParams;
  const params: Record<string, string | number> = {};
  if (raw && typeof raw === "object") {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === "string" || typeof v === "number") params[k] = v;
    }
  }
  const body = resolveBody(key as MailBodyKey, params, locale, timeZone);
  return { ...row, title: body.title, message: body.message };
}
