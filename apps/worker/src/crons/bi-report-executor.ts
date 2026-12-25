// [OP-357] BI report executor — renders queued BI report runs.
//
// bi-report-scheduler and POST /api/v1/bi-reports/executions create runs
// (`bi_report_execution`) as `queued`. Nothing picked them up: no job set
// `running`, `completed` or `failed`, no file was written, and the
// recipients of a scheduled report got nothing. This job does:
//
//   1. claim the oldest queued run with FOR UPDATE SKIP LOCKED and set it
//      `running` in the same transaction, so two workers never take the
//      same run;
//   2. render the report with @grc/reporting (PDF, XLSX or CSV). The saved
//      queries run demoted to grc_app, in the run's organisation, read-only
//      — RLS applies although the worker's own role bypasses it;
//   3. store the file through the storage abstraction the DMS uses
//      (STORAGE_BACKEND local or s3) under "{orgId}/bi-reports/{runId}.{ext}";
//   4. set `completed` with file path, size and duration — or `failed` with
//      the reason (a broken query, a format without a renderer);
//   5. tell people: the recipients of a schedule get a mail with the file
//      attached — they need no account. A file above the outbox's limit
//      per mail (MAIL_ATTACHMENT_MAX_BYTES, 10 MB) is not attached; the
//      mail carries a share link valid for seven days instead. The user
//      who started a run on demand gets an in-app notification; when a run
//      fails, its owner (who started it, or who created the schedule) is
//      told why, in the app and by mail.
//
// Every write to a run happens in a transaction that carries the run's
// organisation (withOrgContext), so the audit trigger books it there.
//
// A run left `running` can only come from a run of this job that died
// mid-way: the scheduler holds the job's advisory lock (withJobLock) for the
// whole run, so no other instance is working at the same time. Such runs
// are failed at the start of the next run instead of hanging forever; they
// are not retried, because a report that crashes the worker would do so
// again.

import { db, biReportExecution, biSharedDashboard, user } from "@grc/db";
import { randomBytes } from "crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  BiReportRenderError,
  loadBiReportContent,
  renderBiReport,
} from "@grc/reporting";
import {
  getFileStorage,
  orgScopedStorage,
  storageKeyOrgPrefix,
} from "@grc/shared/lib/file-storage";
import { negotiateLocale } from "@grc/shared/locales";
import {
  enqueueEmail,
  MAIL_ATTACHMENT_MAX_BYTES,
  MAIL_PRIORITY,
} from "@grc/mail";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { createRunReport, withOrgContext } from "../lib/job-runtime";
import { catalogueNotification, insertNotification } from "../lib/notify";

const JOB = "bi-report-executor";
/** Runs per invocation; the job runs every five minutes. */
const BATCH = 10;
/** The stored reason is for people, not a stack trace. */
const MAX_ERROR_LENGTH = 2000;
/** Validity of the share link sent instead of a file that is too large. */
const DELIVERY_LINK_DAYS = 7;

interface StoredFile {
  key: string;
  size: number;
  contentType: string;
  extension: string;
}

interface ClaimedRun {
  id: string;
  org_id: string;
  report_id: string;
  report_name: string;
  output_format: string;
  triggered_by: string | null;
  scheduled_report_id: string | null;
  schedule_name: string | null;
  schedule_created_by: string | null;
  recipient_emails: unknown;
}

async function claimNext(): Promise<ClaimedRun | null> {
  return db.transaction(async (tx) => {
    const [run] = (await tx.execute(sql`
      SELECT e.id, e.org_id, e.report_id, r.name AS report_name,
             e.output_format::text AS output_format, e.triggered_by,
             e.scheduled_report_id, s.name AS schedule_name,
             s.created_by AS schedule_created_by, s.recipient_emails
        FROM bi_report_execution e
        JOIN bi_report r ON r.id = e.report_id
        LEFT JOIN bi_scheduled_report s ON s.id = e.scheduled_report_id
       WHERE e.status = 'queued'
       ORDER BY e.created_at, e.id
       LIMIT 1
         FOR UPDATE OF e SKIP LOCKED
    `)) as unknown as ClaimedRun[];
    if (!run) return null;
    await tx.execute(
      sql`SELECT set_config('app.current_org_id', ${run.org_id}, true)`,
    );
    await tx
      .update(biReportExecution)
      .set({ status: "running", error: null })
      .where(eq(biReportExecution.id, run.id));
    return run;
  });
}

/** Fail the runs an earlier, interrupted run of this job left `running`. */
async function failInterrupted(): Promise<number> {
  const stale = await db
    .select({ id: biReportExecution.id, orgId: biReportExecution.orgId })
    .from(biReportExecution)
    .where(eq(biReportExecution.status, "running"));
  for (const run of stale) {
    await withOrgContext(run.orgId, (tx) =>
      tx
        .update(biReportExecution)
        .set({
          status: "failed",
          error:
            "The run was interrupted before it finished (worker restart); start it again.",
          completedAt: new Date(),
        })
        .where(
          and(
            eq(biReportExecution.id, run.id),
            eq(biReportExecution.status, "running"),
          ),
        ),
    );
  }
  return stale.length;
}

function appBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.AUTH_URL ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");
}

function recipientList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .filter((v): v is string => typeof v === "string")
        .map((v) => v.trim())
        .filter((v) => v.includes("@")),
    ),
  ];
}

function attachmentName(run: ClaimedRun, file: StoredFile): string {
  const base =
    run.report_name
      .normalize("NFKD")
      .replace(/[^\w.-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 80) || "report";
  return `${base}_${new Date().toISOString().slice(0, 10)}.${file.extension}`;
}

/**
 * A view-only share link for a file too large to attach, valid for
 * DELIVERY_LINK_DAYS, without password: it goes only to the schedule's
 * recipients, and the opaque token is the credential. One link per run.
 */
async function deliveryShareUrl(run: ClaimedRun): Promise<string> {
  const token = randomBytes(48).toString("hex");
  await withOrgContext(run.org_id, (tx) =>
    tx.insert(biSharedDashboard).values({
      orgId: run.org_id,
      reportId: run.report_id,
      shareToken: token,
      accessLevel: "view",
      expiresAt: new Date(Date.now() + DELIVERY_LINK_DAYS * 86_400_000),
      createdBy: run.schedule_created_by,
    }),
  );
  return `${appBaseUrl()}/portal/bi-share/${token}`;
}

/**
 * Mail to the recipients of a schedule, each in their language if known,
 * with the file attached — or, above the limit, a share link.
 */
async function mailRecipients(
  run: ClaimedRun,
  format: string,
  file: StoredFile,
): Promise<{ queued: number; attached: boolean }> {
  const recipients = recipientList(run.recipient_emails);
  if (recipients.length === 0) return { queued: 0, attached: true };
  const attached = file.size <= MAIL_ATTACHMENT_MAX_BYTES;
  const shareUrl = attached ? null : await deliveryShareUrl(run);
  const attachments = attached
    ? [
        {
          storageKey: file.key,
          filename: attachmentName(run, file),
          contentType: file.contentType,
          size: file.size,
        },
      ]
    : undefined;
  const known = await db
    .select({ email: user.email, language: user.language })
    .from(user)
    .where(
      inArray(
        sql`lower(${user.email})`,
        recipients.map((r) => r.toLowerCase()),
      ),
    );
  const languageOf = new Map(
    known.map((u) => [u.email.toLowerCase(), negotiateLocale(u.language)]),
  );
  const actionUrl =
    shareUrl ?? `${appBaseUrl()}/bi-reports?execution=${run.id}`;
  const bodyKey = attached ? "bi_report_delivered" : "bi_report_delivered_link";
  let queued = 0;
  for (const to of recipients) {
    const result = await enqueueEmail({
      to,
      templateKey: "bi_report_delivered",
      priority: MAIL_PRIORITY.operational,
      locale: languageOf.get(to.toLowerCase()),
      orgId: run.org_id,
      idempotencyKey: `bi-report-execution:${run.id}:${to.toLowerCase()}`,
      attachments,
      data: {
        title: run.report_name,
        bodyKey,
        bodyParams: {
          reportName: run.report_name,
          scheduleName: run.schedule_name ?? run.report_name,
          format,
          days: DELIVERY_LINK_DAYS,
        },
        actionUrl,
      },
    });
    if (result.enqueued) queued++;
  }
  return { queued, attached };
}

async function notifyReady(run: ClaimedRun, format: string): Promise<void> {
  if (!run.triggered_by) return;
  const text = catalogueNotification("bi_report_ready", {
    reportName: run.report_name,
    format,
  });
  await insertNotification(
    {
      userId: run.triggered_by,
      orgId: run.org_id,
      type: "status_change",
      entityType: "bi_report_execution",
      entityId: run.id,
      title: text.title,
      message: text.message,
      channel: "in_app",
      templateData: {
        link: `/bi-reports?execution=${run.id}`,
        bodyKey: text.bodyKey,
        bodyParams: text.bodyParams,
      },
    },
    { job: JOB, dedupeKey: `bi-report-execution:${run.id}:ready` },
  );
}

async function notifyFailed(
  run: ClaimedRun,
  format: string,
  reason: string,
): Promise<void> {
  const owner = run.triggered_by ?? run.schedule_created_by;
  if (!owner) return;
  const text = catalogueNotification("bi_report_failed", {
    reportName: run.report_name,
    format,
    error: reason,
  });
  await insertNotification(
    {
      userId: owner,
      orgId: run.org_id,
      type: "status_change",
      entityType: "bi_report_execution",
      entityId: run.id,
      title: text.title,
      message: text.message,
      channel: "both",
      templateKey: "bi_report_failed",
      templateData: {
        link: `/bi-reports?execution=${run.id}`,
        actionUrl: `${appBaseUrl()}/bi-reports?execution=${run.id}`,
        bodyKey: text.bodyKey,
        bodyParams: text.bodyParams,
      },
    },
    { job: JOB, dedupeKey: `bi-report-execution:${run.id}:failed` },
  );
}

interface BiReportExecutorResult {
  interrupted: number;
  claimed: number;
  /** Named apart from RunReport's own `failed` (job errors), which
   * `toResult` would otherwise overwrite. */
  runsCompleted: number;
  runsFailed: number;
  mailsQueued: number;
  /** Scheduled runs whose file was too large and went out as a link. */
  sentAsLink: number;
}

export const processBiReportExecutor = withCronInstrumentation(
  JOB,
  async () => {
    const report = createRunReport(JOB);
    const result: BiReportExecutorResult = {
      interrupted: 0,
      claimed: 0,
      runsCompleted: 0,
      runsFailed: 0,
      mailsQueued: 0,
      sentAsLink: 0,
    };

    try {
      result.interrupted = await failInterrupted();
    } catch (err) {
      report.fail("fail interrupted runs", err);
    }

    for (let i = 0; i < BATCH; i++) {
      let run: ClaimedRun | null;
      try {
        run = await claimNext();
      } catch (err) {
        report.fail("claim", err);
        break;
      }
      if (!run) break;
      result.claimed++;

      const format = run.output_format.toUpperCase();
      const started = Date.now();
      let outcome: "completed" | "failed";
      let reason = "";
      let stored: StoredFile | null = null;
      try {
        const content = await loadBiReportContent(run.org_id, run.report_id);
        const file = await renderBiReport(content, run.output_format);
        const key = `${storageKeyOrgPrefix(run.org_id)}bi-reports/${run.id}.${file.extension}`;
        await orgScopedStorage(getFileStorage(), run.org_id).put(
          key,
          file.buffer,
          { contentType: file.contentType },
        );
        await withOrgContext(run.org_id, (tx) =>
          tx
            .update(biReportExecution)
            .set({
              status: "completed",
              filePath: key,
              fileSize: file.buffer.length,
              executionTimeMs: Date.now() - started,
              completedAt: new Date(),
              error: null,
            })
            .where(eq(biReportExecution.id, run!.id)),
        );
        stored = {
          key,
          size: file.buffer.length,
          contentType: file.contentType,
          extension: file.extension,
        };
        outcome = "completed";
      } catch (err) {
        // A report that cannot be rendered is the report owner's problem and
        // is recorded on the run. Anything else (storage down, database
        // error) is also this job's failure and is reported as such.
        if (!(err instanceof BiReportRenderError)) {
          report.fail(`run ${run.id}`, err);
        }
        const message = err instanceof Error ? err.message : String(err);
        reason = message.slice(0, MAX_ERROR_LENGTH);
        try {
          await withOrgContext(run.org_id, (tx) =>
            tx
              .update(biReportExecution)
              .set({
                status: "failed",
                error: reason,
                executionTimeMs: Date.now() - started,
                completedAt: new Date(),
              })
              .where(eq(biReportExecution.id, run!.id)),
          );
        } catch (writeErr) {
          report.fail(`record failure of run ${run.id}`, writeErr);
        }
        outcome = "failed";
      }

      // Delivery problems do not change the run's outcome: the file exists.
      try {
        if (outcome === "completed") {
          result.runsCompleted++;
          if (run.scheduled_report_id) {
            const sent = await mailRecipients(run, format, stored!);
            result.mailsQueued += sent.queued;
            if (!sent.attached) result.sentAsLink++;
          } else {
            await notifyReady(run, format);
          }
        } else {
          result.runsFailed++;
          await notifyFailed(run, format, reason);
        }
      } catch (err) {
        report.fail(`notify run ${run.id}`, err);
      }
    }

    return report.toResult(result);
  },
);
