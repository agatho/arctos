import { hostname } from "node:os";
import {
  isEmailTemplateKey,
  renderMessage,
  selectProvider,
  isTerminal,
} from "@grc/email";
import type {
  EmailProvider,
  EmailTemplateKey,
  OutboundAttachment,
} from "@grc/email";
import {
  getFileStorage,
  orgScopedStorage,
  FileNotFoundInStorageError,
  CrossTenantStorageKeyError,
} from "@grc/shared/lib/file-storage";
import { claimBatch, reclaimExpiredLeases } from "./claim";
import type { ClaimedRow } from "./claim";
import { TokenBucket } from "./throttle";
import { undeliverableReason } from "./undeliverable";
import {
  settleSent,
  settleSkipped,
  settleRateLimited,
  settleFailure,
} from "./settle";

export interface DispatchOptions {
  workerId?: string;
  batchSize?: number;
  /**
   * Rows sent in parallel per slice. `TokenBucket` is a strict rate spacer,
   * not a bucket with burst capacity: `take()` reserves its slot synchronously,
   * so a slice of N at `ratePerSecond` R still spends roughly N/R seconds
   * sleeping. Actual throughput is bounded by `ratePerSecond` regardless of
   * this value — raising `concurrency` only lets more rows sit claimed
   * (`sending`) at once while they wait their turn on the bucket; it does
   * not raise throughput.
   */
  concurrency?: number;
  budgetMs?: number;
  leaseTimeoutSeconds?: number;
  ratePerSecond?: number;
  provider?: EmailProvider;
  /**
   * Narrow the claim to this single row (Task 11). Without it, `claimBatch`
   * hands out whatever is at the head of the queue by priority — for the
   * inline "send this one now" path that head may not be the row the caller
   * just enqueued, so `enqueueAndDispatch` passes its own row's id here.
   */
  onlyId?: string;
}

export interface DispatchReport {
  /**
   * Rows returned by `claimBatch` across this run. Counts claims, not
   * distinct rows: a `rate_limited` row requeued within this run's own
   * wall-clock budget can be claimed — and counted here — a second time
   * before the run ends.
   */
  claimed: number;
  sent: number;
  skipped: number;
  failedPermanent: number;
  rescheduled: number;
  rateLimitedWaits: number;
  /**
   * Rows left claimed (`sending`) because the wall-clock budget ran out
   * before their turn. Not lost: `reclaimExpiredLeases` returns them to the
   * queue once their lease expires, and a later run picks them up.
   */
  abandoned: number;
  reclaimed: number;
  durationMs: number;
}

function num(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * One dispatcher run.
 *
 * Runs until the queue is empty or the wall-clock budget is spent, so a run
 * always terminates inside its tick instead of growing the 21-minute tail that
 * turned every following tick into a 409 (OP-275).
 */
export async function dispatchOnce(
  options: DispatchOptions = {},
): Promise<DispatchReport> {
  const startedAt = Date.now();
  const workerId = options.workerId ?? `${hostname()}:${process.pid}`;
  const batchSize =
    options.batchSize ?? num(process.env.MAIL_DISPATCH_BATCH, 100);
  const concurrency =
    options.concurrency ?? num(process.env.MAIL_DISPATCH_CONCURRENCY, 8);
  const budgetMs =
    options.budgetMs ?? num(process.env.MAIL_RUN_BUDGET_SECONDS, 240) * 1000;
  const leaseTimeout =
    options.leaseTimeoutSeconds ??
    num(process.env.MAIL_LEASE_TIMEOUT_SECONDS, 300);
  const bucket = new TokenBucket(
    options.ratePerSecond ?? num(process.env.RESEND_MAX_REQUESTS_PER_SECOND, 2),
  );
  const provider = options.provider ?? selectProvider();

  const report: DispatchReport = {
    claimed: 0,
    sent: 0,
    skipped: 0,
    failedPermanent: 0,
    rescheduled: 0,
    rateLimitedWaits: 0,
    abandoned: 0,
    reclaimed: await reclaimExpiredLeases(leaseTimeout),
    durationMs: 0,
  };

  const sendOne = async (row: ClaimedRow): Promise<void> => {
    // Checked before any work on this row — including rendering and the
    // throttle wait — so a run whose budget is already spent does not add
    // to the overshoot by starting more sends. The row stays exactly as
    // `claimBatch` left it (status 'sending', leased); lease recovery
    // returns it to the queue on a later run.
    if (Date.now() - startedAt >= budgetMs) {
      report.abandoned += 1;
      return;
    }

    try {
      if (!isEmailTemplateKey(row.templateKey)) {
        // A typo'd template key must not share the "skipped" counter with
        // "delivery disabled" (OP-283). "skipped" means "we chose not to
        // send this"; this key was never going to render, so it must fail
        // — and land in `failedPermanent`, which is what the cron alerts
        // on — rather than disappear into a counter nobody watches.
        await settleFailure(
          row.id,
          row.attemptCount,
          "unknown_template_key",
          true,
          `unknown template key: ${row.templateKey}`,
          undefined,
        );
        report.failedPermanent += 1;
        return;
      }

      // [OP-437] Demo and reserved domains never reach the provider: "we
      // chose not to send this", so it is a skip, not a failure.
      const refused = undeliverableReason(row.toAddress);
      if (refused) {
        await settleSkipped(row.id, "guard", refused);
        report.skipped += 1;
        return;
      }

      let rendered;
      try {
        // [OP-341] The row's tag goes through as it stands. This used to
        // read `row.locale === "en" ? "en" : "de"`, which sent every tag that
        // was not exactly "en" in German -- `de-AT` correctly, `fr` and
        // `en-GB` not. `renderMessage` resolves the tag and says in one place
        // what it does with one it has no template for.
        rendered = await renderMessage(
          row.templateKey as EmailTemplateKey,
          // [OP-506] Timestamps in the mail follow the organisation's zone.
          row.timeZone
            ? { ...(row.templateData ?? {}), __timeZone: row.timeZone }
            : (row.templateData ?? {}),
          row.locale,
        );
      } catch (err) {
        // A template that cannot render will not render on the next attempt
        // either. Close it with a reason rather than burning five attempts.
        await settleFailure(
          row.id,
          row.attemptCount,
          "rejected",
          true,
          err instanceof Error ? err.message : String(err),
          "render_failed",
        );
        report.failedPermanent += 1;
        return;
      }

      // [OP-357] Attachments are stored as keys; the bytes are read here,
      // inside the row's organisation. A file that is gone or lies outside
      // the organisation will not appear on a retry: the row fails for good.
      // Any other storage error (S3 unreachable) is retried with backoff.
      let attachments: OutboundAttachment[] | undefined;
      if (row.attachments && row.attachments.length > 0) {
        try {
          if (!row.orgId) {
            throw new CrossTenantStorageKeyError(
              row.attachments[0]!.storageKey,
              "",
            );
          }
          const storage = orgScopedStorage(getFileStorage(), row.orgId);
          attachments = [];
          for (const a of row.attachments) {
            attachments.push({
              filename: a.filename,
              content: await storage.get(a.storageKey),
              contentType: a.contentType,
            });
          }
        } catch (err) {
          const permanent =
            err instanceof FileNotFoundInStorageError ||
            err instanceof CrossTenantStorageKeyError;
          const outcome = await settleFailure(
            row.id,
            row.attemptCount,
            permanent ? "rejected" : "transient",
            permanent,
            err instanceof Error ? err.message : String(err),
            "attachment_unavailable",
          );
          if (outcome === "failed") report.failedPermanent += 1;
          else report.rescheduled += 1;
          return;
        }
      }

      const fromName =
        row.fromName ?? process.env.RESEND_FROM_NAME ?? "ARCTOS GRC Platform";
      const fromAddress =
        row.fromAddress ??
        process.env.RESEND_FROM_EMAIL ??
        "noreply@arctos.example.com";

      await bucket.take();
      const result = await provider.send({
        to: row.toAddress,
        from: `${fromName} <${fromAddress}>`,
        ...(row.replyTo ? { replyTo: row.replyTo } : {}),
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        idempotencyKey: row.idempotencyKey,
        ...(attachments ? { attachments } : {}),
      });

      if (result.ok) {
        if (provider.name === "log") {
          await settleSkipped(row.id, provider.name, "delivery_disabled");
          report.skipped += 1;
        } else {
          await settleSent(row.id, provider.name, result.messageId);
          report.sent += 1;
        }
        return;
      }

      if (result.classification === "rate_limited") {
        const wait = result.retryAfterMs ?? 30_000;
        bucket.penalise(wait);
        await settleRateLimited(row.id, wait);
        report.rateLimitedWaits += 1;
        return;
      }

      const outcome = await settleFailure(
        row.id,
        row.attemptCount,
        result.classification,
        isTerminal(result.classification),
        result.message,
        result.code,
      );
      if (outcome === "failed") report.failedPermanent += 1;
      else report.rescheduled += 1;
    } catch (err) {
      // One bad row must not abort the run. The provider is total (it
      // returns a `ProviderResult`, it never throws), but every settle
      // helper above issues SQL, and a connection blip there must not
      // reject this row's slot in `Promise.all` — that would propagate out
      // of `dispatchOnce` and discard a report that already reflects sends
      // committed earlier in the same run. Leave the row leased; lease
      // recovery reclaims it, and the idempotency key makes a duplicate
      // send a no-op at the provider.
      console.error(`[mail] dispatch: row ${row.id} threw during send`, err);
    }
  };

  while (Date.now() - startedAt < budgetMs) {
    const batch = await claimBatch(workerId, batchSize, options.onlyId);
    if (batch.length === 0) break;
    report.claimed += batch.length;

    for (let i = 0; i < batch.length; i += concurrency) {
      await Promise.all(batch.slice(i, i + concurrency).map(sendOne));
    }
  }

  report.durationMs = Date.now() - startedAt;
  return report;
}
