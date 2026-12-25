// Retention: whistleblower documentation (HinSchG § 11(5))
//
// ── ARCTOS-FULL-2026-08-31 · WP8 · S07-12 (Medium) ───────────────────
//
// Finding: § 11(5) HinSchG requires the documentation to be deleted
// three years after the procedure is concluded. The platform offered
// neither a function nor a job nor a period field for it. No
// worker job touched whistleblowing data to delete it
// (`wb-deadline-monitor` only notifies about deadlines).
// `wb_report.token_expires_at` only let the ACCESS TOKEN expire;
// the row with `description`, `contact_email`, `ip_hash` and `category`
// remained indefinitely, as did `wb_case`, `wb_case_message`,
// `wb_case_evidence`, `wb_investigation*`, `wb_interview` and
// `wb_protection_*`.
//
// This job runs both deletion paths from migration 0429/0433:
//   * `whistleblowing_retention_purge()`      — concluded cases
//   * `whistleblowing_orphan_report_purge()`  — reports without a case
//
// The case history in the confidential `whistleblowing_audit_log` is
// deleted along with them. That is the deliberate decision to give the
// statutory deletion obligation precedence over the append-only property
// of the domain log: the chain is kept per `case_id`, so the other
// cases remain untouched and verifiable. The justification is in
// docs/compliance/gdpr-erasure-vs-immutability.md.
//
// The evidence files in object storage go too — otherwise, after the
// database entry was deleted, a file would be left behind that could then
// neither be found nor deleted (the same defect S07-15 describes for
// the document purge).
//
// SCHEDULER: registration in `apps/worker/src/index.ts` (WP9) required.
// Recommendation: daily 04:00 UTC.

import { db } from "@grc/db";
import { sql } from "drizzle-orm";
import { getFileStorage } from "@grc/shared/lib/file-storage";
import { withCronInstrumentation } from "../lib/cron-instrument";

import { log } from "../lib/logger";
/** HinSchG § 11(5): three years after the procedure is concluded. */
const HINSCHG_RETENTION_DAYS = 1095;

interface WbRetentionResult {
  casesPurged: number;
  rowsPurged: number;
  orphanReportsPurged: number;
  filesDeleted: number;
  filesFailed: number;
  retentionDays: number;
  dryRun: boolean;
}

function unwrap<T>(rows: unknown): T[] {
  return (
    Array.isArray(rows) ? rows : ((rows as { rows?: T[] }).rows ?? [])
  ) as T[];
}

export const processRetentionWhistleblowing = withCronInstrumentation(
  "retention-whistleblowing",
  async (opts?: {
    dryRun?: boolean;
    retentionDays?: number;
    orgId?: string | null;
  }): Promise<WbRetentionResult> => {
    const dryRun = opts?.dryRun === true;
    const retentionDays = opts?.retentionDays ?? HINSCHG_RETENTION_DAYS;
    const orgId = opts?.orgId ?? null;

    // 1. COLLECT the file paths of the affected evidence before the
    //    rows disappear.
    const cutoffFiles = unwrap<{ storage_path: string }>(
      await db.execute(sql`
        SELECT e.storage_path
          FROM wb_case_evidence e
          JOIN wb_case c ON c.id = e.case_id
         WHERE (${orgId}::uuid IS NULL OR c.org_id = ${orgId}::uuid)
           AND c.closed_at IS NOT NULL
           AND c.closed_at < now() - make_interval(days => ${retentionDays}::int)
           AND e.storage_path IS NOT NULL
      `),
    );

    // 2. Concluded cases
    const caseResult = unwrap<{ cases_purged: number; rows_purged: number }>(
      await db.execute(sql`
        SELECT * FROM public.whistleblowing_retention_purge(
          ${orgId}::uuid, ${retentionDays}::int, ${dryRun}
        )
      `),
    );

    // 3. Reports without a case
    const orphanResult = unwrap<{ whistleblowing_orphan_report_purge: number }>(
      await db.execute(sql`
        SELECT public.whistleblowing_orphan_report_purge(
          ${orgId}::uuid, ${retentionDays}::int, ${dryRun}
        )
      `),
    );

    // 4. Files — after the commit, best effort, but counted instead of
    //    swallowed.
    let filesDeleted = 0;
    let filesFailed = 0;
    if (!dryRun && cutoffFiles.length > 0) {
      const storage = getFileStorage();
      for (const f of cutoffFiles) {
        try {
          if (await storage.delete(f.storage_path)) filesDeleted++;
        } catch (err) {
          filesFailed++;
          log.error(
            "[retention-whistleblowing] evidence file could not be deleted",
            {
              storagePath: f.storage_path,
              err,
            },
          );
        }
      }
    }

    if (filesFailed > 0) {
      // A file not deleted is a deletion obligation not fulfilled.
      // The run reports this as an error so that it gets noticed.
      throw new Error(
        `retention-whistleblowing: ${filesFailed} evidence file(s) could not be deleted from object storage`,
      );
    }

    return {
      casesPurged: Number(caseResult[0]?.cases_purged ?? 0),
      rowsPurged: Number(caseResult[0]?.rows_purged ?? 0),
      orphanReportsPurged: Number(
        orphanResult[0]?.whistleblowing_orphan_report_purge ?? 0,
      ),
      filesDeleted,
      filesFailed,
      retentionDays,
      dryRun,
    };
  },
);
