import { db, soxScoping } from "@grc/db";
import {
  concludeIcfr,
  concludeIcfrControl,
  controlAssertionValues,
  type DeficiencyClass,
  type IcfrControlInput,
  type TestOutcome,
} from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq, sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-407] The SOX page was a "Coming Soon" stub, and the older /sox page
// read /api/v1/sox/scoping, which never existed. This route concludes ICFR
// for one fiscal year (calendar year) from the data the ICS module keeps:
// controls with a financial statement assertion, their walkthrough or design
// test, their operating test and the deficiencies open on them at year end.

interface Row {
  id: string;
  title: string;
  assertions: string[] | null;
  status: string;
  ownerName: string | null;
  walkthroughEffective: boolean | null;
  walkthroughAt: string | null;
  designResult: TestOutcome | null;
  designTestDate: string | null;
  operatingResult: TestOutcome | null;
  operatingTestDate: string | null;
  deficiencies: Array<{ id: string; title: string; classification: string }>;
}

const CLASSES: DeficiencyClass[] = [
  "deficiency",
  "significant_deficiency",
  "material_weakness",
];

// GET /api/v1/ics/sox/overview?year=2026
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const raw = new URL(req.url).searchParams.get("year");
  const year = raw ? Number(raw) : new Date().getUTCFullYear();
  if (!Number.isInteger(year) || year < 2020 || year > 2099) {
    return Response.json({ error: "year must be 2020-2099" }, { status: 422 });
  }

  const rows = (await db.execute(sql`
    WITH ctl AS (
      SELECT c.id, c.title, c.assertions, c.status::text AS status,
             u.name AS owner_name
        FROM control c
        LEFT JOIN "user" u ON u.id = c.owner_id
       WHERE c.org_id = ${ctx.orgId} AND c.deleted_at IS NULL
         AND cardinality(c.assertions) > 0
    ), wt AS (
      SELECT DISTINCT ON (w.control_id) w.control_id,
             w.control_design_effective,
             coalesce(w.performed_at, w.created_at) AS at
        FROM sox_walkthrough w
       WHERE w.org_id = ${ctx.orgId} AND w.fiscal_year = ${year}
         AND w.control_design_effective IS NOT NULL
       ORDER BY w.control_id, coalesce(w.performed_at, w.created_at) DESC
    ), dt AS (
      SELECT DISTINCT ON (t.control_id) t.control_id, t.tod_result::text AS result,
             t.test_date
        FROM control_test t
       WHERE t.org_id = ${ctx.orgId} AND t.deleted_at IS NULL
         AND t.status = 'completed'
         AND t.tod_result IS NOT NULL AND t.tod_result <> 'not_tested'
         AND t.test_date >= make_date(${year}, 1, 1)
         AND t.test_date < make_date(${year} + 1, 1, 1)
       ORDER BY t.control_id, t.test_date DESC, t.created_at DESC
    ), ot AS (
      SELECT DISTINCT ON (t.control_id) t.control_id, t.toe_result::text AS result,
             t.test_date
        FROM control_test t
       WHERE t.org_id = ${ctx.orgId} AND t.deleted_at IS NULL
         AND t.status = 'completed'
         AND t.toe_result IS NOT NULL AND t.toe_result <> 'not_tested'
         AND t.test_date >= make_date(${year}, 1, 1)
         AND t.test_date < make_date(${year} + 1, 1, 1)
       ORDER BY t.control_id, t.test_date DESC, t.created_at DESC
    )
    SELECT ctl.id, ctl.title, ctl.assertions, ctl.status,
           ctl.owner_name AS "ownerName",
           wt.control_design_effective AS "walkthroughEffective",
           wt.at AS "walkthroughAt",
           dt.result AS "designResult", dt.test_date::text AS "designTestDate",
           ot.result AS "operatingResult",
           ot.test_date::text AS "operatingTestDate",
           coalesce((
             SELECT json_agg(json_build_object(
                      'id', d.id, 'title', d.title,
                      'classification', d.classification)
                    ORDER BY d.created_at)
               FROM control_deficiency d
              WHERE d.org_id = ${ctx.orgId} AND d.control_id = ctl.id
                AND d.created_at < make_date(${year} + 1, 1, 1)
                AND (d.remediation_status <> 'closed'
                     OR d.closed_at >= make_date(${year} + 1, 1, 1))
           ), '[]'::json) AS deficiencies
      FROM ctl
      LEFT JOIN wt ON wt.control_id = ctl.id
      LEFT JOIN dt ON dt.control_id = ctl.id
      LEFT JOIN ot ON ot.control_id = ctl.id
     ORDER BY ctl.title
  `)) as unknown as Row[];

  const inputs: IcfrControlInput[] = [];
  const controls = rows.map((r) => {
    // The walkthrough is the SOX design evaluation; without one, the design
    // test of the year stands in.
    const design: TestOutcome | null =
      r.walkthroughEffective === null
        ? r.designResult
        : r.walkthroughEffective
          ? "effective"
          : "ineffective";
    const openDeficiencies = r.deficiencies.map((d) =>
      CLASSES.includes(d.classification as DeficiencyClass)
        ? (d.classification as DeficiencyClass)
        : "deficiency",
    );
    const input: IcfrControlInput = {
      assertions: r.assertions ?? [],
      design,
      operating: r.operatingResult,
      openDeficiencies,
    };
    inputs.push(input);
    return {
      id: r.id,
      title: r.title,
      status: r.status,
      ownerName: r.ownerName,
      assertions: input.assertions,
      design,
      designSource:
        r.walkthroughEffective !== null
          ? "walkthrough"
          : r.designResult
            ? "test"
            : null,
      designDate:
        r.walkthroughEffective !== null ? r.walkthroughAt : r.designTestDate,
      operating: r.operatingResult,
      operatingDate: r.operatingTestDate,
      deficiencies: r.deficiencies,
      conclusion: concludeIcfrControl(input),
    };
  });

  const [scope] = await db
    .select()
    .from(soxScoping)
    .where(
      and(eq(soxScoping.orgId, ctx.orgId), eq(soxScoping.fiscalYear, year)),
    );

  const summary = concludeIcfr(
    inputs,
    scope?.scopedAssertions &&
      Array.isArray(scope.scopedAssertions) &&
      scope.scopedAssertions.length > 0
      ? (scope.scopedAssertions as string[])
      : controlAssertionValues,
  );

  return Response.json({
    data: {
      year,
      scope: scope ?? null,
      summary,
      controls,
    },
  });
});
