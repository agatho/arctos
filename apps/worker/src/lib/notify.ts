// notify.ts — the single write path for notifications created by cron jobs.
//
// [ARCTOS-FULL-2026-08-31 / WP9 · S10-10, S10-03]
//
// Before: 44 cron files called `db.insert(notification).values({…})`
// directly. 40 of them had no dedup signal whatsoever, so a reminder whose
// condition stays true for 15 days produced 15 identical rows (and, once the
// e-mail path works again, 15 identical e-mails) — the audit's "alert
// fatigue" finding. Four files had a hand-rolled existence check; each one
// looked different.
//
// After: every cron notification goes through `insertNotification()`, which
//   (a) derives a stable `dedupe_key` and lets the partial UNIQUE index from
//       migration 0435 reject the duplicate in the database — the guard is
//       enforced once, centrally, instead of being correct 44 times;
//   (b) validates `templateKey` against the e-mail template registry, so a
//       key that no template can render never reaches the delivery job as a
//       silent dead letter (S10-03).
//
// Dedup window: escalations default to one calendar day, everything else to
// one calendar week — see `NotifyOptions.dedupeWindow` for why the two
// differ. Jobs with their own cadence pass `dedupeWindow` or an explicit
// `dedupeKey`; jobs that must always insert pass `dedupeWindow: "none"`.

import { db, notification, user } from "@grc/db";
import { eq, sql } from "drizzle-orm";
import { createHash } from "crypto";
import { isEmailTemplateKey, resolveBody } from "@grc/email";
import type { EmailTemplateKey, MailBodyKey } from "@grc/email";
import { enqueueEmail, MAIL_PRIORITY } from "@grc/mail";
import { reportJobError } from "./job-runtime";

type NotificationInsert = typeof notification.$inferInsert;

/**
 * [OP-497] The language of the title and message STORED with a catalogue
 * notification. The reader never sees them while the `bodyKey` is known:
 * the app and the mail resolve the key in the recipient's own language
 * (`localiseNotification`, `renderMessage`). They are the fallback for a
 * key a later release no longer ships, and they are written from the same
 * catalogue — German, the platform's documented fallback language
 * (apps/web/src/lib/output-locale.ts), with dates and amounts formatted —
 * instead of an English sentence with a date in a fixed German format.
 */
const STORED_TEXT_LOCALE = "de";

/** Title, message and catalogue reference of a notification, in one piece. */
export function catalogueNotification(
  bodyKey: MailBodyKey,
  bodyParams: Record<string, string | number>,
): {
  title: string;
  message: string;
  bodyKey: MailBodyKey;
  bodyParams: Record<string, string | number>;
} {
  const text = resolveBody(bodyKey, bodyParams, STORED_TEXT_LOCALE);
  return { ...text, bodyKey, bodyParams };
}

export type DedupeWindow = "day" | "week" | "month" | "forever" | "none";

export interface NotifyOptions {
  /** Job name for error attribution. */
  job: string;
  /**
   * How long the same logical notification is suppressed.
   *
   * Default depends on the notification TYPE, because "how often should this
   * repeat" is a different question for a reminder than for an escalation:
   *
   *   * `escalation` → "day". A missed statutory deadline (GDPR Art. 33,
   *     HinSchG §17) should keep surfacing until it is handled; suppressing
   *     it for a week would be worse than the duplication it prevents.
   *   * everything else → "week". The audit's example was
   *     `risk-review-reminder`: a review date 14 days out sits inside the
   *     window for 15 consecutive days and produced 15 identical rows per
   *     risk — 4.500 for a 300-risk portfolio. A weekly cadence keeps the
   *     reminder useful without destroying the signal.
   *
   * Jobs with their own cadence (a two-stage escalation, a per-week digest)
   * pass `dedupeWindow` or `dedupeKey` explicitly.
   */
  dedupeWindow?: DedupeWindow;
  /**
   * Overrides the derived key entirely. Use when the natural identity is
   * something other than (type, entity, title) — e.g. a deadline stage.
   */
  dedupeKey?: string;
  /** Optional transaction to insert on (S10-13). */
  tx?: Pick<typeof db, "insert" | "select">;
}

/** What `insertNotification` needs to write the row and, on the same
 * connection, enqueue its mail. */
type WriteTarget = Pick<typeof db, "insert" | "select">;

function windowBucket(window: DedupeWindow, now: Date): string {
  const iso = now.toISOString();
  switch (window) {
    case "day":
      return iso.slice(0, 10);
    case "week": {
      // ISO week number — stable across a month boundary, unlike slice().
      const d = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
      );
      const day = d.getUTCDay() || 7;
      d.setUTCDate(d.getUTCDate() + 4 - day);
      const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
      const week = Math.ceil(
        ((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7,
      );
      return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
    }
    case "month":
      return iso.slice(0, 7);
    case "forever":
      return "*";
    case "none":
      return "";
  }
}

export function deriveDedupeKey(
  values: NotificationInsert,
  window: DedupeWindow,
  now: Date = new Date(),
): string | null {
  if (window === "none") return null;
  // [ARCTOS-FULL-2026-08-31 · OP-105] This used to be `sha256(title)`. The
  // title is the rendered form of a notification, not its identity — and at
  // 45 of the 55 call sites it contains exactly what changes between two
  // runs: `DD reminder: … — ${daysUntilDeadline} days remaining`,
  // `ESG Report 2026: Completeness at ${pct}%`, `[${urgencyLevel}] ISMS NC …`.
  // A title that counts down produces a new key every day; the weekly-window
  // guard from S10-10 ran into nothing for these notifications — exactly the
  // alert fatigue it was built to prevent.
  //
  // `templateKey` names the same notification stably: it decides which
  // renderer produces it, i.e. what KIND of notification it is. Two
  // notifications with different meanings have different templateKeys —
  // measured across all 55 call sites, the only duplicate is
  // `isms_cap_overdue`, and those two differ in `entityType`, which is
  // already part of the key.
  //
  // Why the title hash does not disappear without replacement: 18 call sites
  // set no templateKey. There, the title remains the only distinction
  // available, and the rule stays: one delivery too many beats one
  // suppressed deadline notice.
  const subject =
    values.templateKey ??
    createHash("sha256")
      .update(values.title ?? "")
      .digest("hex")
      .slice(0, 16);
  return [
    values.type,
    values.entityType ?? "-",
    values.entityId ?? "-",
    values.userId,
    subject,
    windowBucket(window, now),
  ].join("|");
}

/**
 * Insert a cron-generated notification, at most once per dedup window.
 *
 * Returns `true` when a row was written, `false` when the identical
 * notification already existed inside the window.
 */
export async function insertNotification(
  values: NotificationInsert,
  opts: NotifyOptions,
): Promise<boolean> {
  const window =
    opts.dedupeWindow ?? (values.type === "escalation" ? "day" : "week");
  const dedupeKey =
    opts.dedupeKey ?? deriveDedupeKey(values, window) ?? undefined;

  // S10-03: a templateKey with no renderer is a notification that will be
  // retried three times and then dropped for good. Keep the in-app
  // notification (the user still sees it), drop the mail channel, and make
  // the defect visible instead of letting it die in the delivery job.
  let payload = { ...values, dedupeKey };
  if (payload.templateKey && !isEmailTemplateKey(payload.templateKey)) {
    reportJobError(
      { job: opts.job, scope: `templateKey ${payload.templateKey}` },
      new Error(
        `unknown e-mail template key "${payload.templateKey}" — notification ` +
          `stored as in-app only`,
      ),
    );
    payload = {
      ...payload,
      templateKey: null,
      channel: payload.channel === "email" ? "in_app" : payload.channel,
    };
  }

  // The arbiter is the plain UNIQUE index (org_id, dedupe_key) from
  // migration 0435. It is deliberately NOT partial: a partial index is only
  // inferred when the statement repeats its predicate, which would make the
  // dedup guarantee depend on an ORM detail. A NULL `dedupe_key` never
  // conflicts, so `dedupeWindow: "none"` inserts unconditionally.
  const write = async (target: WriteTarget) =>
    (await target
      .insert(notification)
      .values(payload)
      .onConflictDoNothing({
        target: [notification.orgId, notification.dedupeKey],
      })
      .returning({ id: notification.id })) ?? [];

  // Enqueue the row's e-mail on the SAME connection `write()` just used — the
  // caller's transaction, or the org-context transaction opened below — so
  // the inbox row and its mail commit atomically. A `dedupeKey` conflict
  // means no row was written, and a channel of `in_app` or a missing
  // `templateKey` means no mail was ever wanted.
  const enqueueMail = async (
    target: WriteTarget,
    insertedId: string | undefined,
  ) => {
    if (
      !insertedId ||
      !(payload.channel === "email" || payload.channel === "both") ||
      !payload.templateKey
    ) {
      return;
    }
    const recipient = await target
      .select({ email: user.email, language: user.language })
      .from(user)
      .where(eq(user.id, payload.userId))
      .limit(1);
    if (!recipient[0]?.email) return;
    await enqueueEmail({
      to: recipient[0].email,
      templateKey: payload.templateKey as EmailTemplateKey,
      data: {
        ...(payload.templateData as Record<string, unknown> | null),
        notificationTitle: payload.title,
        notificationMessage: payload.message,
      },
      priority:
        payload.type === "escalation"
          ? MAIL_PRIORITY.statutory
          : MAIL_PRIORITY.operational,
      locale: recipient[0].language === "en" ? "en" : "de",
      orgId: payload.orgId,
      userId: payload.userId,
      notificationId: insertedId,
      tx: target,
    });
  };

  // [OP-169 · 2026-09-03] Without an organization context this INSERT is not
  // permitted under RLS: the `notification_org_isolation` policy requires
  // `org_id = current_setting('app.current_org_id')`. Measured as
  // `new row violates row-level security policy for table "notification"`
  // as soon as the connection runs over the production-like `grc_app` role.
  //
  // This only became visible after OP-168 switched the fixture channel of
  // `job-runtime.db.test.ts` to the privileged connection — before that the
  // suite already died in `beforeAll`.
  //
  // 41 of the 44 cron jobs set no context; they only ever wrote successfully
  // because the worker role carries BYPASSRLS. That made RLS ineffective for
  // the entire notification path, AND a later de-privileging of the worker
  // (OP-090) would have broken 41 jobs at a stroke.
  //
  // The context is therefore set here, centrally and exactly once — the same
  // way the dedup guarantee already lives here centrally instead of 44
  // times over. It applies transaction-locally (`set_config(..., true)`), so
  // it never touches session state on a pooled connection (the same rule as
  // `withOrgContext`, S10-14).
  //
  // If the caller supplies its own transaction, it is left untouched: the
  // caller holds the context there (three jobs do this via
  // `withOrgContext`), and a `SET LOCAL` from here would silently overwrite
  // it for the rest of THEIR transaction — a side effect worse than the
  // problem it would solve.
  if (opts.tx) {
    const rows = await write(opts.tx);
    await enqueueMail(opts.tx, rows[0]?.id);
    return rows.length > 0;
  }

  if (!payload.orgId) {
    // No org_id: nothing to set. The INSERT runs as before and fails
    // visibly under RLS instead of guessing a wrong context.
    const rows = await write(db);
    await enqueueMail(db, rows[0]?.id);
    return rows.length > 0;
  }

  const orgId = payload.orgId;
  const inserted = await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT set_config('app.current_org_id', ${orgId}, true)`,
    );
    const rows = await write(tx);
    await enqueueMail(tx, rows[0]?.id);
    return rows;
  });

  return inserted.length > 0;
}

/** Batch variant; returns the number of rows actually written. */
export async function insertNotifications(
  rows: NotificationInsert[],
  opts: NotifyOptions,
): Promise<number> {
  let written = 0;
  for (const row of rows) {
    if (await insertNotification(row, opts)) written++;
  }
  return written;
}
