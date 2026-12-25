// [OP-497] The language of output the server generates.
//
// UI pages follow the reader's locale (OP-493/494/496), but files, PDFs,
// notifications and sentences built on the server did not: exports wrote raw
// enum values and ISO dates, PDFs were wired to German, notifications were
// written in whatever language the route's author used. This module is the
// single rule for which language such output is in:
//
//   1. Interactive downloads (CSV, XLSX, PDF, JSON-with-text a page shows)
//      use the language of the person requesting them:
//        the `lang` query parameter the client sends (its UI locale),
//        else the requesting user's stored `user.language`,
//        else the organisation's `default_language`,
//        else German.
//      `resolveOutputLocale(req, ctx)` implements this order.
//
//   2. Scheduled / worker output and notifications use the RECIPIENT's
//      stored language — never the language of the person whose action
//      triggered them. Notifications store a catalogue `bodyKey` plus
//      `bodyParams` (packages/email/src/messages, OP-224/OP-444/OP-448), and
//      the text is resolved per recipient when it is shown or mailed; the
//      worker's mail path reads `user.language` (apps/worker/src/lib/notify.ts).
//      Where a route must render text for a recipient itself (an attachment,
//      a stored document addressed to one person), it calls
//      `recipientLocale(userId, orgId)`, which applies the same order as (1)
//      without the request parameter.
//
//   3. Text stored as organisation data that every member reads — a record
//      the server creates on its own, such as the ERM risk the BCMS sync
//      derives from a crisis scenario — uses the organisation's
//      `default_language`, then German: no single reader exists, and the
//      person who pressed the button is not the audience of the record.
//      `organisationLocale(orgId)` implements this.
//
// Formatting goes through `lib/format` (dates DE dd.MM.yyyy / EN MM/dd/yyyy,
// numbers 1.234,56 / 1,234.56) and labels through `lib/output-i18n`, which
// reads the same message catalogues as the pages. Machine-readable formats
// (`format=json`, BPMN XML, import templates) stay raw: their consumers are
// programs, not readers.
//
// The gate `src/__tests__/i18n/server-output-locale.test.ts` flags new
// hard-coded `"de-DE"` tags and `toLocale*String()` calls without a locale in
// server code.

import { db, user, organization } from "@grc/db";
import { eq } from "drizzle-orm";
import {
  matchLocale,
  resolveTimeZone,
  type SupportedLocale,
} from "@grc/shared/locales";
import { z } from "zod";

/** A language the server renders output in. */
export type OutputLocale = SupportedLocale;

/**
 * The language of last resort. German, as AGENTS.md promises for missing
 * translations, and as the column defaults of `user.language` and
 * `organization.default_language` already are.
 */
export const OUTPUT_FALLBACK_LOCALE: OutputLocale = "de";

/** Zod schema for the optional `lang` query parameter of export routes. */
export const outputLangQueryParam = z.enum(["de", "en"]).optional();

/**
 * The first candidate that names a supported language, in order; German when
 * none does. A region variant (`en-GB`) resolves onto its base language.
 */
export function pickOutputLocale(
  ...candidates: Array<string | null | undefined>
): OutputLocale {
  for (const candidate of candidates) {
    const matched = matchLocale(candidate);
    if (matched) return matched;
  }
  return OUTPUT_FALLBACK_LOCALE;
}

/** The `lang` query parameter of a request or URL, if any. */
export function requestedLang(
  source: Request | URL | URLSearchParams | string | null | undefined,
): string | null {
  if (!source) return null;
  if (typeof source === "string") return source;
  if (source instanceof URLSearchParams) return source.get("lang");
  const url = source instanceof URL ? source : new URL(source.url);
  return url.searchParams.get("lang");
}

/** The stored languages of a user and of an organisation. */
async function storedLanguages(
  userId: string | null | undefined,
  orgId: string | null | undefined,
): Promise<{ userLanguage: string | null; orgLanguage: string | null }> {
  let userLanguage: string | null = null;
  let orgLanguage: string | null = null;
  if (userId) {
    const [row] = await db
      .select({ language: user.language })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    userLanguage = row?.language ?? null;
  }
  if (!matchLocale(userLanguage) && orgId) {
    const [row] = await db
      .select({ language: organization.defaultLanguage })
      .from(organization)
      .where(eq(organization.id, orgId))
      .limit(1);
    orgLanguage = row?.language ?? null;
  }
  return { userLanguage, orgLanguage };
}

/**
 * Rule (1): the language of an interactive download. The `lang` parameter
 * wins and costs no query; otherwise the requesting user's stored language,
 * then the organisation default, then German.
 */
export async function resolveOutputLocale(
  source: Request | URL | URLSearchParams | string | null | undefined,
  ctx: { userId?: string | null; orgId?: string | null },
): Promise<OutputLocale> {
  const requested = matchLocale(requestedLang(source));
  if (requested) return requested;
  const { userLanguage, orgLanguage } = await storedLanguages(
    ctx.userId,
    ctx.orgId,
  );
  return pickOutputLocale(userLanguage, orgLanguage);
}

/**
 * Rule (2): the language of output addressed to one recipient — their
 * stored language, then the organisation default, then German.
 */
export async function recipientLocale(
  userId: string | null | undefined,
  orgId?: string | null,
): Promise<OutputLocale> {
  const { userLanguage, orgLanguage } = await storedLanguages(userId, orgId);
  return pickOutputLocale(userLanguage, orgLanguage);
}

/**
 * Rule (3): the language of records the server stores for the whole
 * organisation — its `default_language`, then German.
 */
export async function organisationLocale(
  orgId: string | null | undefined,
): Promise<OutputLocale> {
  const { orgLanguage } = await storedLanguages(null, orgId);
  return pickOutputLocale(orgLanguage);
}

/**
 * [OP-506 / OP-450] The time zone in which server output for `orgId` shows
 * timestamps: `organization.time_zone` (migration 0522), else
 * DEFAULT_TIME_ZONE. Pass it to `outputFormatter` and `localiseNotification`.
 */
export async function organisationTimeZone(
  orgId: string | null | undefined,
): Promise<string> {
  if (!orgId) return resolveTimeZone(null);
  const [row] = await db
    .select({ timeZone: organization.timeZone })
    .from(organization)
    .where(eq(organization.id, orgId))
    .limit(1);
  return resolveTimeZone(row?.timeZone);
}
