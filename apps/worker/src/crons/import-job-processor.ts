// Sprint 59: Worker — Process pending import jobs
//
// [ARCTOS-FULL-2026-08-31 / WP9 · S10-15, S10-09]
//
// Two defects, both in the audit:
//
// (1) The job reported success without importing anything. Its own comment
//     said so: "Pre-existing stub: actual per-item processing not yet wired
//     up, so we simply count the pack items as 'processed' without
//     iterating." It then wrote `status: "completed"` with
//     `processedItems = items.length`. The user saw a finished import and
//     an empty target.
//
// (2) Read-then-claim race. `SELECT … WHERE status='pending' LIMIT 5`
//     followed by `UPDATE … SET status='running'` with no `AND status =
//     'pending'` in the WHERE and no `RETURNING` check. Two workers, or one
//     external caller retrying after a gateway timeout, both processed the
//     same five jobs. And once a worker died after the claim, the row stayed
//     `running` forever with no lease — the user could never restart it.
//
// Now: rows are claimed atomically, a job that cannot be executed is marked
// `failed` with a reason rather than `completed` with a fictional count,
// and stale `running` rows are returned to `pending` after a lease timeout.

import {
  db,
  control,
  importJob,
  templatePack,
  templatePackEntries,
} from "@grc/db";
import { and, eq, isNull, sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import {
  claimRow,
  createRunReport,
  reclaimStaleRows,
} from "../lib/job-runtime";
import { withOrgContext } from "../lib/org-context";

/** A job still `running` after this long belongs to a dead worker. */
const LEASE_MINUTES = Number(process.env.IMPORT_JOB_LEASE_MINUTES ?? 30);

export const processImportJobs = withCronInstrumentation(
  "import-job-processor",
  async (): Promise<{
    claimed: number;
    reclaimed: number;
    ok: boolean;
    failed: number;
    errors: string[];
  }> => {
    const report = createRunReport("import-job-processor");

    // Lease expiry first, so a crashed run becomes claimable again (S10-09
    // scenario C). Without this, an OOM kill pinned the row to `running`
    // permanently and the UI showed an import that never finished.
    const reclaimed = await reclaimStaleRows({
      table: "import_job",
      runningStatus: "running",
      resetStatus: "pending",
      staleAfterMinutes: LEASE_MINUTES,
    });

    const pendingJobs = await db
      .select({
        id: importJob.id,
        orgId: importJob.orgId,
        createdBy: importJob.createdBy,
        source: importJob.source,
        templatePackId: importJob.templatePackId,
      })
      .from(importJob)
      .where(eq(importJob.status, "pending"))
      .limit(5);

    let claimed = 0;

    for (const job of pendingJobs) {
      try {
        const won = await claimRow({
          table: "import_job",
          id: job.id,
          expectedStatus: "pending",
          nextStatus: "running",
          touchColumns: ["started_at", "updated_at"],
        });
        if (!won) continue;
        claimed++;

        // [OP-404] A template pack is imported as controls: one per
        // requirement of the pack's catalog (lib in @grc/db), linked to the
        // catalog entry. A requirement that already has a control in the
        // organisation is skipped, so applying a pack twice adds nothing.
        // The catalog knows no control type: the controls start as
        // "preventive" and carry the tag "type-to-review".
        const outcome = await importTemplatePack(job);
        await db
          .update(importJob)
          .set({
            status: outcome.error ? "failed" : "completed",
            totalItems: outcome.total,
            processedItems: outcome.created,
            failedItems: 0,
            importedRows: outcome.created,
            errorLog: outcome.error
              ? [{ item: "job", error: outcome.error }]
              : outcome.skipped > 0
                ? [
                    {
                      item: "job",
                      note: `${outcome.skipped} requirement(s) already had a control and were skipped`,
                    },
                  ]
                : [],
            completedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(importJob.id, job.id));
        if (outcome.error) {
          report.fail(`import job ${job.id}`, new Error(outcome.error));
        }
      } catch (err) {
        report.fail(`import job ${job.id}`, err);
        await db
          .update(importJob)
          .set({
            status: "failed",
            errorLog: [
              {
                item: "job",
                error: err instanceof Error ? err.message : "Unknown",
              },
            ],
            updatedAt: new Date(),
          })
          .where(eq(importJob.id, job.id));
      }
    }

    return report.toResult({ claimed, reclaimed });
  },
);

async function importTemplatePack(job: {
  orgId: string;
  createdBy: string | null;
  source: string | null;
  templatePackId: string | null;
}): Promise<{
  total: number;
  created: number;
  skipped: number;
  error?: string;
}> {
  if (job.source !== "template_pack" || !job.templatePackId) {
    return {
      total: 0,
      created: 0,
      skipped: 0,
      error: `Import source "${job.source}" is not processed by this job`,
    };
  }
  const [pack] = await db
    .select({ key: templatePack.key, frameworkKey: templatePack.frameworkKey })
    .from(templatePack)
    .where(eq(templatePack.id, job.templatePackId));
  const entries = pack ? await templatePackEntries(db, pack.frameworkKey) : [];
  if (entries.length === 0) {
    return {
      total: 0,
      created: 0,
      skipped: 0,
      error: "The template pack has no content in this installation",
    };
  }

  return withOrgContext(job.orgId, async (tx) => {
    const existing = await tx
      .select({ catalogEntryId: control.catalogEntryId })
      .from(control)
      .where(
        and(
          eq(control.orgId, job.orgId),
          isNull(control.deletedAt),
          sql`${control.catalogEntryId} IS NOT NULL`,
        ),
      );
    const have = new Set(existing.map((e) => e.catalogEntryId));
    const fresh = entries.filter((e) => !have.has(e.id));
    for (let i = 0; i < fresh.length; i += 200) {
      await tx.insert(control).values(
        fresh.slice(i, i + 200).map((e) => ({
          orgId: job.orgId,
          title: [e.code, e.name].filter(Boolean).join(" ").slice(0, 500),
          description: e.description,
          controlType: "preventive" as const,
          status: "designed" as const,
          catalogEntryId: e.id,
          sourceLibraryRef: e.code?.slice(0, 100) ?? null,
          tags: [`template-pack:${pack!.key}`, "type-to-review"],
          createdBy: job.createdBy,
        })),
      );
    }
    return {
      total: entries.length,
      created: fresh.length,
      skipped: entries.length - fresh.length,
    };
  });
}
