// [OP-224] Structured, localised mail bodies — see `de.ts` for the defect
// this fixes. `MailBodyKey` and `resolveBody` are the public surface;
// `GenericNotification` and `renderTemplate` consume them (see
// `packages/email/src/render.ts` and
// `packages/email/src/templates/GenericNotification.tsx`).

import { DEFAULT_LOCALE, matchLocale } from "@grc/shared/locales";
import { messages as de } from "./de";
import { messages as en } from "./en";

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
export function resolveBody(
  key: MailBodyKey,
  params: Record<string, string | number>,
  locale: string,
): { title: string; message: string } {
  const catalogue = catalogues[matchLocale(locale) ?? DEFAULT_LOCALE];
  const entry = catalogue[key] ?? catalogues[DEFAULT_LOCALE][key];
  return {
    title: interpolate(entry.title, params),
    message: interpolate(entry.message, params),
  };
}
