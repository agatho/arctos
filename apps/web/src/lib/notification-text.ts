// [OP-428] In-app notifications in the reader's language.
//
// A cron stores `title` and `message` in one language at write time; the
// reader's language is only known when the list is read. A row whose
// `templateData` carries a catalogue `bodyKey` is rendered from the mail
// body catalogue (packages/email/src/messages) in the locale of the request,
// the same text the recipient gets by mail. Rows without one, or with a key
// the catalogue does not know, keep their stored strings.
//
// [OP-444] The implementation moved into the catalogue module, so the digest
// mail in the worker resolves exactly the same text.

import { resolveBody, type MailBodyKey } from "@grc/email/src/messages";
import { OUTPUT_FALLBACK_LOCALE } from "@/lib/output-locale";

export { localiseNotification } from "@grc/email/src/messages";

/**
 * [OP-497] Title, message and catalogue reference of a notification a route
 * writes, in one piece. The reader sees the `bodyKey` resolved in their own
 * language (in the app via `localiseNotification`, in the mail via the
 * worker's recipient language); the stored title and message are only the
 * fallback for a key a later release no longer ships. They are rendered from
 * the same catalogue entry in the documented fallback language
 * (`OUTPUT_FALLBACK_LOCALE`), so a calendar-date param appears formatted
 * rather than as "2026-11-30" inside an English sentence.
 */
export function catalogueNotification(
  bodyKey: MailBodyKey,
  bodyParams: Record<string, string | number>,
): {
  title: string;
  message: string;
  bodyKey: MailBodyKey;
  bodyParams: Record<string, string | number>;
} {
  const text = resolveBody(bodyKey, bodyParams, OUTPUT_FALLBACK_LOCALE);
  return { ...text, bodyKey, bodyParams };
}
