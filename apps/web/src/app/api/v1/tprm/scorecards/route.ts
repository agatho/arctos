import { db, vendor, vendorScorecard, vendorScorecardHistory } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, desc, count, sql, type SQL } from "drizzle-orm";
import { DEFAULT_SCORECARD_WEIGHTS, classifyVendorTier } from "@grc/shared";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
} from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-371] Read roles now include the TPRM roles: vendor_manager, whose
// module this is, got a 403 here. The tier filter runs in SQL (it used to
// filter the current page after LIMIT), the total is the real count, and
// each row carries the vendor's name.
const READ_ROLES = [
  "admin",
  "risk_manager",
  "process_owner",
  "vendor_manager",
  "contract_manager",
  "ciso",
] as const;

// GET /api/v1/tprm/scorecards
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth(...READ_ROLES);
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const { page, limit, offset } = paginate(url.searchParams);
  const tier = url.searchParams.get("tier");

  const conditions: SQL[] = [eq(vendorScorecard.orgId, ctx.orgId)];
  if (tier) conditions.push(eq(vendorScorecard.tier, tier));
  const where = and(...conditions);

  const [rows, [{ value: total }]] = await Promise.all([
    db
      .select({
        id: vendorScorecard.id,
        vendorId: vendorScorecard.vendorId,
        vendorName: vendor.name,
        overallScore: vendorScorecard.overallScore,
        tier: vendorScorecard.tier,
        dimensionScores: vendorScorecard.dimensionScores,
        weights: vendorScorecard.weights,
        computedAt: vendorScorecard.computedAt,
        previousScore: vendorScorecard.previousScore,
        previousTier: vendorScorecard.previousTier,
      })
      .from(vendorScorecard)
      .innerJoin(vendor, eq(vendor.id, vendorScorecard.vendorId))
      .where(where)
      .orderBy(desc(vendorScorecard.overallScore))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(vendorScorecard).where(where),
  ]);

  return paginatedResponse(rows, total, page, limit);
});

// POST /api/v1/tprm/scorecards — compute every vendor's scorecard from data
//
// [OP-371] Nothing created a scorecard: no route, no seed, and the nightly
// scorecard-recomputer only re-weights rows that already exist. This
// computes each dimension (0..100, higher is better) from the vendor's own
// records:
//
//   due_diligence        100 - risk score of the latest completed due
//                        diligence
//   sla_compliance       share of SLA measurements met, last 12 months
//   contract_compliance  share of the vendor's contract obligations that
//                        are not overdue
//   security_posture     latest risk assessment, mean of confidentiality,
//                        integrity and availability (1..5 risk, inverted)
//   financial_stability  latest risk assessment, financial score (inverted)
//   esg_rating           latest supplier ESG assessment, overall score
//
// incident_history has no source: incidents are not linked to vendors.
// A dimension without data is left out and the weights of the measured ones
// are renormalised, so a missing record never counts as a good or a bad
// score; a vendor with no measured dimension gets no scorecard. The weights
// stored with the scorecard are the ones actually applied.
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager", "vendor_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const measured = (await db.execute(sql`
    SELECT v.id AS vendor_id,
      (SELECT 100 - dd.risk_score FROM vendor_due_diligence dd
        WHERE dd.vendor_id = v.id AND dd.status = 'completed'
          AND dd.risk_score IS NOT NULL
        ORDER BY coalesce(dd.completed_at, dd.updated_at) DESC LIMIT 1
      ) AS due_diligence,
      (SELECT round(100.0 * count(*) FILTER (WHERE m.is_met) / nullif(count(*), 0))
         FROM vendor_sla_measurement m
         JOIN vendor_sla_definition d ON d.id = m.sla_definition_id
        WHERE d.vendor_id = v.id
          AND m.period_end >= CURRENT_DATE - INTERVAL '12 months'
      ) AS sla_compliance,
      (SELECT round(100.0 * count(*) FILTER (WHERE NOT (o.due_date < CURRENT_DATE
                     AND o.status <> 'completed')) / nullif(count(*), 0))
         FROM contract_obligation o
         JOIN contract c ON c.id = o.contract_id AND c.deleted_at IS NULL
        WHERE c.vendor_id = v.id
      ) AS contract_compliance,
      (SELECT round(100 - ((ra.confidentiality_score + ra.integrity_score
                            + ra.availability_score) / 3.0 - 1) * 25)
         FROM vendor_risk_assessment ra
        WHERE ra.vendor_id = v.id
          AND ra.confidentiality_score IS NOT NULL
          AND ra.integrity_score IS NOT NULL
          AND ra.availability_score IS NOT NULL
        ORDER BY ra.assessment_date DESC LIMIT 1
      ) AS security_posture,
      (SELECT round(100 - (ra.financial_score - 1) * 25)
         FROM vendor_risk_assessment ra
        WHERE ra.vendor_id = v.id AND ra.financial_score IS NOT NULL
        ORDER BY ra.assessment_date DESC LIMIT 1
      ) AS financial_stability,
      (SELECT e.overall_score FROM supplier_esg_assessment e
        WHERE e.vendor_id = v.id AND e.overall_score IS NOT NULL
        ORDER BY e.assessment_date DESC LIMIT 1
      ) AS esg_rating
    FROM vendor v
   WHERE v.org_id = ${ctx.orgId} AND v.deleted_at IS NULL
  `)) as unknown as Array<Record<string, unknown>>;

  const DIMENSIONS = Object.keys(DEFAULT_SCORECARD_WEIGHTS) as Array<
    keyof typeof DEFAULT_SCORECARD_WEIGHTS
  >;

  const computed = measured.flatMap((row) => {
    const scores: Record<string, number> = {};
    for (const dim of DIMENSIONS) {
      const raw = row[dim];
      if (raw === null || raw === undefined) continue;
      scores[dim] = Math.max(0, Math.min(100, Math.round(Number(raw))));
    }
    const dims = Object.keys(scores) as Array<
      keyof typeof DEFAULT_SCORECARD_WEIGHTS
    >;
    const weightSum = dims.reduce(
      (s, d) => s + DEFAULT_SCORECARD_WEIGHTS[d],
      0,
    );
    if (dims.length === 0 || weightSum === 0) return [];
    const weights: Record<string, number> = {};
    for (const d of dims) {
      weights[d] =
        Math.round((DEFAULT_SCORECARD_WEIGHTS[d] / weightSum) * 1000) / 1000;
    }
    const overall = Math.round(
      dims.reduce(
        (s, d) => s + scores[d]! * (DEFAULT_SCORECARD_WEIGHTS[d] / weightSum),
        0,
      ),
    );
    return [
      {
        vendorId: String(row.vendor_id),
        overallScore: overall,
        tier: classifyVendorTier(overall),
        dimensionScores: scores,
        weights,
      },
    ];
  });

  const now = new Date();
  const saved = await withAuditContext(ctx, async (tx) => {
    const out = [];
    for (const c of computed) {
      const [existing] = await tx
        .select({
          overallScore: vendorScorecard.overallScore,
          tier: vendorScorecard.tier,
        })
        .from(vendorScorecard)
        .where(
          and(
            eq(vendorScorecard.vendorId, c.vendorId),
            eq(vendorScorecard.orgId, ctx.orgId),
          ),
        );
      const [row] = await tx
        .insert(vendorScorecard)
        .values({
          orgId: ctx.orgId,
          vendorId: c.vendorId,
          overallScore: c.overallScore,
          tier: c.tier,
          dimensionScores: c.dimensionScores,
          weights: c.weights,
          computedAt: now,
        })
        .onConflictDoUpdate({
          target: vendorScorecard.vendorId,
          set: {
            overallScore: c.overallScore,
            tier: c.tier,
            dimensionScores: c.dimensionScores,
            weights: c.weights,
            computedAt: now,
            previousScore: existing?.overallScore ?? null,
            previousTier: existing?.tier ?? null,
          },
        })
        .returning();
      await tx.insert(vendorScorecardHistory).values({
        scorecardId: row.id,
        orgId: ctx.orgId,
        overallScore: c.overallScore,
        tier: c.tier,
        dimensionScores: c.dimensionScores,
        snapshotAt: now,
      });
      out.push(row);
    }
    return out;
  });

  return Response.json(
    {
      data: saved,
      skipped: measured.length - computed.length,
    },
    { status: 201 },
  );
});
