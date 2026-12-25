import { db, toRows, type SqlExecuteResult } from "@grc/db";
import { requireModule } from "@grc/auth";
import { sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/processes/governance/quality — completeness checks per process.
//
// [OP-367] The "Quality" tab of /processes/governance was a "coming soon"
// card. These are the checks it now shows, each measured against the
// process data of the organisation:
//
//   owner          a process owner is assigned
//   description    the description is not empty
//   diagram        a version with a BPMN diagram exists
//   stepsNamed     the process has steps, and every step carries a name
//   stepsAssigned  every task step names a responsible role
//   reviewPlanned  a review date is set and not in the past
//   controls       at least one control is linked to the process
//
// The completeness of a process is the share of passed checks.

const QUALITY_CHECKS = [
  "owner",
  "description",
  "diagram",
  "stepsNamed",
  "stepsAssigned",
  "reviewPlanned",
  "controls",
] as const;
type QualityCheck = (typeof QUALITY_CHECKS)[number];

interface QualityRow {
  id: string;
  name: string;
  status: string;
  owner: boolean;
  description: boolean;
  diagram: boolean;
  stepsNamed: boolean;
  stepsAssigned: boolean;
  reviewPlanned: boolean;
  controls: boolean;
}

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "risk_manager", "process_owner");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("bpm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const rows = toRows<QualityRow>(
    (await db.execute(sql`
      SELECT p.id, p.name, p.status::text AS status,
             (p.process_owner_id IS NOT NULL) AS "owner",
             (coalesce(btrim(p.description), '') <> '') AS "description",
             EXISTS (
               SELECT 1 FROM process_version v
                WHERE v.process_id = p.id
                  AND coalesce(btrim(v.bpmn_xml), '') <> ''
             ) AS "diagram",
             (EXISTS (
                SELECT 1 FROM process_step s
                 WHERE s.process_id = p.id AND s.deleted_at IS NULL)
              AND NOT EXISTS (
                SELECT 1 FROM process_step s
                 WHERE s.process_id = p.id AND s.deleted_at IS NULL
                   AND coalesce(btrim(s.name), '') = '')) AS "stepsNamed",
             (EXISTS (
                SELECT 1 FROM process_step s
                 WHERE s.process_id = p.id AND s.deleted_at IS NULL
                   AND s.step_type = 'task')
              AND NOT EXISTS (
                SELECT 1 FROM process_step s
                 WHERE s.process_id = p.id AND s.deleted_at IS NULL
                   AND s.step_type = 'task'
                   AND coalesce(btrim(s.responsible_role), '') = ''
                   AND s.raci_responsible_role_id IS NULL)) AS "stepsAssigned",
             (p.review_date IS NOT NULL AND p.review_date >= now()) AS "reviewPlanned",
             EXISTS (
               SELECT 1 FROM process_control pc WHERE pc.process_id = p.id
             ) AS "controls"
        FROM process p
       WHERE p.org_id = ${ctx.orgId} AND p.deleted_at IS NULL
       ORDER BY p.name
    `)) as unknown as SqlExecuteResult<QualityRow>,
  );

  const passed = (r: QualityRow) => QUALITY_CHECKS.filter((c) => r[c]).length;

  const checks = QUALITY_CHECKS.map((key) => ({
    key,
    passed: rows.filter((r) => r[key]).length,
    total: rows.length,
  }));

  const processes = rows
    .map((r) => ({
      id: r.id,
      name: r.name,
      status: r.status,
      completeness: Math.round((passed(r) / QUALITY_CHECKS.length) * 100),
      missing: QUALITY_CHECKS.filter((c) => !r[c]) as QualityCheck[],
    }))
    .sort((a, b) => a.completeness - b.completeness);

  const completeness =
    rows.length > 0
      ? Math.round(
          (rows.reduce((sum, r) => sum + passed(r), 0) /
            (rows.length * QUALITY_CHECKS.length)) *
            100,
        )
      : null;

  return Response.json({
    data: {
      totalProcesses: rows.length,
      completeProcesses: processes.filter((p) => p.missing.length === 0).length,
      completeness,
      checks,
      // The weakest 50; the tab lists them as a work queue.
      processes: processes.slice(0, 50),
    },
  });
});
