// Retention Monitoring — deadline monitoring AND deadline enforcement
//
// ── ARCTOS-FULL-2026-08-31 · WP8 · S07-07 (High) ─────────────────────
//
// The job was the ONLY retention job over personal data and had two
// defects which together ensured that nothing was deleted:
//
//  1. It created `deletion_request` tickets. `deletion_request` is a
//     pure workflow table (`deletion_started_at`, `verified_by`,
//     `evidence_description` — fields a human fills in), and there
//     was no consumer that would have derived a deletion from a
//     ticket. `grep -rn "deletionRequest"` found four
//     hits: two counts for the annual report, one CRUD and
//     this job.
//
//  2. It calculated the period against `schedule.createdAt` — the creation
//     date of the RULE, not the age of the DATA. A rule created today
//     with a six-month period reports "overdue" in six months,
//     regardless of how old the data is; a years-old rule
//     reports "overdue" every day, although the data is from yesterday.
//
// Meanwhile the product documentation claimed "automated deletion ✅"
// and "~95 % GDPR readiness".
//
// What the job does now: it resolves the data category of a
// `retention_schedule` via `retention_binding` (migration 0429) into
// concrete tables and period columns and carries out the deletion via
// `retention_purge_table()` — period-based, per tenant, with evidence
// in `retention_run_log`. Categories without a binding still create a
// ticket, because a human really has to decide there; that is then
// the justified exception and not the normal state.
//
// SCHEDULER: `apps/worker/src/index.ts` belongs to WP9; the
// registration need is recorded in /work/audit/remediation/WP8.md under
// "requirements for other packages". Recommendation: daily 03:30 UTC.

import { db, retentionSchedule, deletionRequest, notification } from "@grc/db";
import { eq, and, sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";

interface MonitoringResult {
  schedulesProcessed: number;
  bindingsExecuted: number;
  rowsDeleted: number;
  ticketsCreated: number;
  categoriesWithoutBinding: string[];
}

interface BindingRow {
  id: string;
  table_name: string;
  default_retention_days: number;
}

function unwrap<T>(rows: unknown): T[] {
  return (
    Array.isArray(rows) ? rows : ((rows as { rows?: T[] }).rows ?? [])
  ) as T[];
}

export const processRetentionMonitoring = withCronInstrumentation(
  "retention-monitoring",
  async (opts?: { dryRun?: boolean }): Promise<MonitoringResult> => {
    const dryRun = opts?.dryRun === true;
    let bindingsExecuted = 0;
    let rowsDeleted = 0;
    let ticketsCreated = 0;
    const categoriesWithoutBinding = new Set<string>();
    const errors: string[] = [];

    const schedules = await db
      .select()
      .from(retentionSchedule)
      .where(eq(retentionSchedule.isActive, true));

    for (const schedule of schedules) {
      // The rule's period in days. `retention_period_months` is the
      // business specification; 30 days per month is the approximation the
      // product also uses in the other places.
      const retentionDays = Math.max(
        1,
        Math.round(schedule.retentionPeriodMonths * 30),
      );

      let bindings: BindingRow[] = [];
      try {
        const rows = await db.execute(sql`
          SELECT id::text AS id, table_name, default_retention_days
            FROM retention_binding
           WHERE is_active
             AND data_category = ${schedule.dataCategory}
             AND (org_id IS NULL OR org_id = ${schedule.orgId}::uuid)
           ORDER BY (org_id IS NOT NULL) DESC, table_name
        `);
        bindings = unwrap<BindingRow>(rows);
      } catch (err) {
        errors.push(
          `binding lookup for ${schedule.dataCategory}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
        continue;
      }

      if (bindings.length === 0) {
        // No technical binding — here a ticket is the honest
        // answer, because the platform does not know where this data lives.
        categoriesWithoutBinding.add(schedule.dataCategory);

        const [existing] = await db
          .select()
          .from(deletionRequest)
          .where(
            and(
              eq(deletionRequest.scheduleId, schedule.id),
              eq(deletionRequest.orgId, schedule.orgId),
              sql`${deletionRequest.status} NOT IN ('closed', 'rejected')`,
            ),
          );

        if (!existing) {
          await db.insert(deletionRequest).values({
            orgId: schedule.orgId,
            scheduleId: schedule.id,
            title: `Manual deletion required: ${schedule.name}`,
            dataCategory: schedule.dataCategory,
            status: "identified",
          });
          ticketsCreated++;

          if (schedule.responsibleId) {
            await db.insert(notification).values({
              orgId: schedule.orgId,
              userId: schedule.responsibleId,
              type: "escalation",
              title: `Retention schedule without technical binding: ${schedule.name}`,
              message:
                `Data category "${schedule.dataCategory}" has a retention period of ` +
                `${schedule.retentionPeriodMonths} months but no retention_binding, so ARCTOS ` +
                `cannot enforce it automatically. Deletion has to be carried out and evidenced manually.`,
              entityType: "retention_schedule",
              entityId: schedule.id,
              templateData: {
                module: "dpms",
                priority: "high",
                subtype: "retention_no_binding",
              },
            });
          }
        }
        continue;
      }

      for (const binding of bindings) {
        try {
          const rows = await db.execute(sql`
            SELECT public.retention_purge_table(
              ${binding.id}::bigint,
              ${schedule.orgId}::uuid,
              ${retentionDays}::int,
              ${dryRun}
            ) AS n
          `);
          const n = Number(unwrap<{ n: number }>(rows)[0]?.n ?? 0);
          bindingsExecuted++;
          rowsDeleted += n;
        } catch (err) {
          // An error in one table must not hold up the other periods
          // — but it is reported, not swallowed
          // (S10-11: 39 empty catch blocks in the worker).
          errors.push(
            `${schedule.dataCategory}/${binding.table_name}: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        }
      }
    }

    if (errors.length > 0) {
      // A retention job that reports green on errors is
      // tomorrow's documentation drift.
      throw new Error(
        `retention-monitoring: ${errors.length} binding(s) failed — ${errors.join("; ")}`,
      );
    }

    return {
      schedulesProcessed: schedules.length,
      bindingsExecuted,
      rowsDeleted,
      ticketsCreated,
      categoriesWithoutBinding: [...categoriesWithoutBinding],
    };
  },
);
