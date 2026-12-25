// [OP-471] ROI and RONI figures for the budget section (pages budget/roi and
// budget/report/[year]).
//
// The figures themselves are not computed here. They are the cached results
// in grc_roi_calculation, written by recomputeOrgRoi in @grc/db (the monthly
// cron and POST /roi/recompute; ALE method: ALE = expected loss x
// likelihood, risk reduction = inherent ALE - residual ALE, RONI = the
// exposure carried without the investment). Two things are added on top:
//
//   * every figure below uses the LATEST row per entity. [OP-479] Since the
//     calculation replaces an organisation's rows there is one per entity;
//     rows written before that by the old cron are still read correctly;
//   * entities are named (control title, risk title, treatment description)
//     and attributed to a GRC area through the budgets their costs are booked
//     against or, before any booking, the budget they are assigned to.

import {
  db,
  control,
  grcBudget,
  grcCostEntry,
  grcRoiCalculation,
  risk,
  riskTreatment,
} from "@grc/db";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

interface RoiCalc {
  entityType: string;
  entityId: string;
  investmentCost: number | null;
  riskReductionValue: number | null;
  roiPercent: number | null;
  roniCfo: number | null;
  roniCiso: number | null;
  inherentAle: number | null;
  residualAle: number | null;
  calculationMethod: string | null;
}

const num = (v: string | null | undefined): number | null =>
  v === null || v === undefined ? null : Number(v);

const round2 = (n: number) => Math.round(n * 100) / 100;

const refKey = (entityType: string, entityId: string) =>
  `${entityType}:${entityId}`;

/** The newest calculation of every entity of the organisation. */
export async function latestRoiCalculations(orgId: string): Promise<RoiCalc[]> {
  const rows = await db
    .selectDistinctOn(
      [grcRoiCalculation.entityType, grcRoiCalculation.entityId],
      {
        entityType: grcRoiCalculation.entityType,
        entityId: grcRoiCalculation.entityId,
        investmentCost: grcRoiCalculation.investmentCost,
        riskReductionValue: grcRoiCalculation.riskReductionValue,
        roiPercent: grcRoiCalculation.roiPercent,
        roniCfo: grcRoiCalculation.roniCfo,
        roniCiso: grcRoiCalculation.roniCiso,
        inherentAle: grcRoiCalculation.inherentAle,
        residualAle: grcRoiCalculation.residualAle,
        calculationMethod: grcRoiCalculation.calculationMethod,
      },
    )
    .from(grcRoiCalculation)
    .where(eq(grcRoiCalculation.orgId, orgId))
    .orderBy(
      asc(grcRoiCalculation.entityType),
      asc(grcRoiCalculation.entityId),
      desc(grcRoiCalculation.computedAt),
      desc(grcRoiCalculation.createdAt),
    );
  return rows.map((r) => ({
    entityType: r.entityType,
    entityId: r.entityId,
    investmentCost: num(r.investmentCost),
    riskReductionValue: num(r.riskReductionValue),
    roiPercent: num(r.roiPercent),
    roniCfo: num(r.roniCfo),
    roniCiso: num(r.roniCiso),
    inherentAle: num(r.inherentAle),
    residualAle: num(r.residualAle),
    calculationMethod: r.calculationMethod,
  }));
}

/**
 * Display names of the referenced entities, keyed `type:id`. A risk
 * treatment without a description is named after its risk. Entities of
 * other types, or that no longer exist, are absent; `titleOf` falls back.
 */
export async function entityTitles(
  orgId: string,
  refs: Array<{ entityType: string; entityId: string }>,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const idsOf = (type: string) => [
    ...new Set(
      refs.filter((r) => r.entityType === type).map((r) => r.entityId),
    ),
  ];
  const controlIds = idsOf("control");
  const riskIds = idsOf("risk");
  const treatmentIds = idsOf("risk_treatment");

  const [controls, risks, treatments] = await Promise.all([
    controlIds.length
      ? db
          .select({ id: control.id, title: control.title })
          .from(control)
          .where(and(eq(control.orgId, orgId), inArray(control.id, controlIds)))
      : Promise.resolve([]),
    riskIds.length
      ? db
          .select({ id: risk.id, title: risk.title })
          .from(risk)
          .where(and(eq(risk.orgId, orgId), inArray(risk.id, riskIds)))
      : Promise.resolve([]),
    treatmentIds.length
      ? db
          .select({
            id: riskTreatment.id,
            description: riskTreatment.description,
            riskTitle: risk.title,
          })
          .from(riskTreatment)
          .leftJoin(risk, eq(risk.id, riskTreatment.riskId))
          .where(
            and(
              eq(riskTreatment.orgId, orgId),
              inArray(riskTreatment.id, treatmentIds),
            ),
          )
      : Promise.resolve([]),
  ]);

  for (const c of controls) out.set(refKey("control", c.id), c.title);
  for (const r of risks) out.set(refKey("risk", r.id), r.title);
  for (const t of treatments) {
    const title = t.description?.trim() || t.riskTitle;
    if (title) out.set(refKey("risk_treatment", t.id), title);
  }
  return out;
}

export function titleOf(
  titles: Map<string, string>,
  ref: { entityType: string; entityId: string },
): string {
  return (
    titles.get(refKey(ref.entityType, ref.entityId)) ??
    `${ref.entityType} ${ref.entityId.slice(0, 8)}`
  );
}

/**
 * GRC area per entity: the area of the budget that carries the largest share
 * of the entity's actual costs. Entities without booked costs are absent.
 */
async function investmentAreas(orgId: string): Promise<Map<string, string>> {
  const rows = await db
    .select({
      entityType: grcCostEntry.entityType,
      entityId: grcCostEntry.entityId,
      grcArea: grcBudget.grcArea,
      amount: sql<string>`sum(${grcCostEntry.amount})`,
    })
    .from(grcCostEntry)
    .innerJoin(grcBudget, eq(grcBudget.id, grcCostEntry.budgetId))
    .where(
      and(eq(grcCostEntry.orgId, orgId), eq(grcCostEntry.costType, "actual")),
    )
    .groupBy(grcCostEntry.entityType, grcCostEntry.entityId, grcBudget.grcArea);

  const best = new Map<string, { area: string; amount: number }>();
  for (const r of rows) {
    if (!r.grcArea) continue;
    const k = refKey(r.entityType, r.entityId);
    const amount = Number(r.amount ?? 0);
    const cur = best.get(k);
    if (!cur || amount > cur.amount) best.set(k, { area: r.grcArea, amount });
  }
  const areas = new Map([...best].map(([k, v]) => [k, v.area]));

  // [OP-479] Before anything is booked, an entity's investment is its
  // planned cost; its area is that of the budget it is assigned to.
  const [assignedControls, assignedTreatments] = await Promise.all([
    db
      .select({ id: control.id, grcArea: grcBudget.grcArea })
      .from(control)
      .innerJoin(grcBudget, eq(grcBudget.id, control.budgetId))
      .where(eq(control.orgId, orgId)),
    db
      .select({ id: riskTreatment.id, grcArea: grcBudget.grcArea })
      .from(riskTreatment)
      .innerJoin(grcBudget, eq(grcBudget.id, riskTreatment.budgetId))
      .where(eq(riskTreatment.orgId, orgId)),
  ]);
  for (const [type, list] of [
    ["control", assignedControls],
    ["risk_treatment", assignedTreatments],
  ] as const) {
    for (const e of list) {
      const k = refKey(type, e.id);
      if (!areas.has(k) && e.grcArea) areas.set(k, e.grcArea);
    }
  }
  return areas;
}

/** Accepted risks with their annualised loss expectancy, largest first. */
export async function acceptedRiskExposure(
  orgId: string,
): Promise<Array<{ riskId: string; title: string; ale: number }>> {
  const rows = (await db.execute(sql`
    SELECT r.id::text AS risk_id, r.title,
           r.financial_impact_expected AS impact,
           coalesce(r.residual_likelihood, r.inherent_likelihood) AS likelihood,
           f.ale_mean
      FROM risk r
      LEFT JOIN LATERAL (
        SELECT s.ale_mean FROM fair_simulation_result s
         WHERE s.risk_id = r.id AND s.org_id = r.org_id
           AND s.status = 'completed' AND s.ale_mean IS NOT NULL
         ORDER BY s.computed_at DESC NULLS LAST, s.created_at DESC
         LIMIT 1
      ) f ON true
     WHERE r.org_id = ${orgId} AND r.deleted_at IS NULL
       AND r.status = 'accepted'`)) as unknown as Array<{
    risk_id: string;
    title: string;
    impact: string | null;
    likelihood: number | null;
    ale_mean: string | null;
  }>;
  // FAIR simulation ALE where one exists, else the cron's ALE estimate:
  // expected loss x likelihood (1-5 scale normalised to 0-1).
  return rows
    .map((r) => ({
      riskId: r.risk_id,
      title: r.title,
      ale: round2(
        r.ale_mean !== null
          ? Number(r.ale_mean)
          : Number(r.impact ?? 0) * ((r.likelihood ?? 1) / 5),
      ),
    }))
    .filter((r) => r.ale > 0)
    .sort((a, b) => b.ale - a.ale);
}

/**
 * [OP-481] The organisation's RONI today: the exposure of its accepted
 * risks -- the figure the ROI page states as total RONI. Both budget cut
 * scenarios start from it.
 */
export async function currentOrgRoni(orgId: string): Promise<number> {
  const accepted = await acceptedRiskExposure(orgId);
  return round2(accepted.reduce((s, r) => s + r.ale, 0));
}

/**
 * Budget cut what-if: drop the investments with the lowest ROI first until
 * the cut is covered; the risk reduction they bought is lost. Same rule as
 * POST /roni/scenario, which uses this function.
 */
export function budgetCutScenario(
  calcs: Array<
    Pick<
      RoiCalc,
      | "entityType"
      | "entityId"
      | "investmentCost"
      | "roiPercent"
      | "inherentAle"
      | "residualAle"
    >
  >,
  cutPercent: number,
) {
  const funded = calcs
    .filter((c) => c.investmentCost !== null)
    // Lowest ROI first, unknown ROI before everything (stable for ties).
    .map((c, i) => ({ c, i }))
    .sort((a, b) => {
      const ra = a.c.roiPercent;
      const rb = b.c.roiPercent;
      if (ra === rb) return a.i - b.i;
      if (ra === null) return -1;
      if (rb === null) return 1;
      return ra - rb;
    })
    .map(({ c }) => c);

  const totalBudget = funded.reduce((s, c) => s + (c.investmentCost ?? 0), 0);
  const cutAmount = totalBudget * (cutPercent / 100);
  const aleReduction = (c: (typeof funded)[number]) =>
    (c.inherentAle ?? 0) - (c.residualAle ?? 0);

  let accumulated = 0;
  let lostAleReduction = 0;
  const dropped: Array<{
    entityType: string;
    entityId: string;
    investmentCost: number;
    roiPercent: number | null;
    aleIncrease: number;
  }> = [];
  for (const c of funded) {
    if (accumulated >= cutAmount) break;
    const cost = c.investmentCost ?? 0;
    dropped.push({
      entityType: c.entityType,
      entityId: c.entityId,
      investmentCost: cost,
      roiPercent: c.roiPercent,
      aleIncrease: aleReduction(c),
    });
    accumulated += cost;
    lostAleReduction += aleReduction(c);
  }

  const currentTotalAleReduction = funded.reduce(
    (s, c) => s + aleReduction(c),
    0,
  );
  return {
    cutPercent,
    totalBudget: round2(totalBudget),
    cutAmount: round2(cutAmount),
    actualCutAmount: round2(accumulated),
    dropped,
    lostAleReduction: round2(lostAleReduction),
    currentTotalAleReduction: round2(currentTotalAleReduction),
  };
}

/**
 * [OP-481] RONI per risk from the calculations of its treatments. A risk
 * with several treatments carries one exposure, not one per treatment: the
 * reductions they would bring add up, capped at the inherent ALE (more than
 * the whole exposure cannot be forgone), against everything they cost.
 * CISO: the reduction forgone; CFO: investment saved minus that reduction.
 * Highest forgone reduction first.
 */
export function roniPerRisk(
  calcs: Array<
    Pick<
      RoiCalc,
      | "entityType"
      | "entityId"
      | "investmentCost"
      | "roniCiso"
      | "inherentAle"
      | "residualAle"
    >
  >,
  riskOf: Map<string, string>,
) {
  const z = (v: number | null) => v ?? 0;
  const perRisk = new Map<
    string,
    {
      invested: number;
      forgone: number;
      inherentAle: number;
      residualAle: number;
    }
  >();
  for (const c of calcs) {
    if (c.entityType !== "risk_treatment" || c.roniCiso === null) continue;
    const riskId = riskOf.get(c.entityId);
    if (!riskId) continue;
    const cur = perRisk.get(riskId) ?? {
      invested: 0,
      forgone: 0,
      inherentAle: z(c.inherentAle),
      residualAle: z(c.residualAle),
    };
    cur.invested += z(c.investmentCost);
    cur.forgone += c.roniCiso;
    cur.residualAle = Math.min(cur.residualAle, z(c.residualAle));
    perRisk.set(riskId, cur);
  }
  return [...perRisk]
    .map(([riskId, r]) => {
      const forgone = Math.min(r.forgone, r.inherentAle);
      return {
        riskId,
        roniCfo: round2(r.invested - forgone),
        roniCiso: round2(forgone),
        inherentAle: r.inherentAle,
        residualAle: r.residualAle,
      };
    })
    .sort((a, b) => b.roniCiso - a.roniCiso);
}

/** Everything the ROI page shows (shape: RoiDashboardData in the page). */
export async function roiDashboard(orgId: string) {
  const [calcs, areas, accepted] = await Promise.all([
    latestRoiCalculations(orgId),
    investmentAreas(orgId),
    acceptedRiskExposure(orgId),
  ]);
  const z = (v: number | null) => v ?? 0;

  // [OP-479] The risk behind every treatment, for RONI per risk.
  const treatmentIds = calcs
    .filter((c) => c.entityType === "risk_treatment")
    .map((c) => c.entityId);
  const treatmentRisks = treatmentIds.length
    ? await db
        .select({ id: riskTreatment.id, riskId: riskTreatment.riskId })
        .from(riskTreatment)
        .where(
          and(
            eq(riskTreatment.orgId, orgId),
            inArray(riskTreatment.id, treatmentIds),
          ),
        )
    : [];
  const riskOf = new Map(treatmentRisks.map((t) => [t.id, t.riskId]));

  const perRisk = roniPerRisk(calcs, riskOf);

  const titles = await entityTitles(orgId, [
    ...calcs,
    ...perRisk.map((r) => ({ entityType: "risk", entityId: r.riskId })),
  ]);
  const named = (ref: { entityType: string; entityId: string }) =>
    titleOf(titles, ref);

  const topRoi = calcs
    .filter((c) => c.roiPercent !== null)
    .sort((a, b) => z(b.roiPercent) - z(a.roiPercent))
    .slice(0, 10)
    .map((c) => ({
      entityType: c.entityType,
      entityId: c.entityId,
      entityTitle: named(c),
      investmentCost: z(c.investmentCost),
      riskReductionValue: z(c.riskReductionValue),
      roiPercent: z(c.roiPercent),
      calculationMethod: c.calculationMethod ?? "ale_reduction",
    }));

  const areaTotals = new Map<string, { invested: number; mitigated: number }>();
  for (const c of calcs) {
    if (c.investmentCost === null) continue;
    const area = areas.get(refKey(c.entityType, c.entityId)) ?? "general";
    const t = areaTotals.get(area) ?? { invested: 0, mitigated: 0 };
    t.invested += z(c.investmentCost);
    t.mitigated += z(c.riskReductionValue);
    areaTotals.set(area, t);
  }
  const roiByArea = [...areaTotals]
    .map(([grcArea, t]) => ({
      grcArea,
      invested: round2(t.invested),
      mitigated: round2(t.mitigated),
    }))
    .sort((a, b) => b.invested - a.invested);

  return {
    topRoi,
    roiByArea,
    // [OP-479] What the page announces: the exposure of the ACCEPTED risks.
    // This used to add up the inherent ALE behind every treatment instead.
    totalRoni: round2(accepted.reduce((s, r) => s + r.ale, 0)),
    acceptedRiskCount: accepted.length,
    roniPerRisk: perRisk.map((r) => ({
      entityType: "risk",
      entityId: r.riskId,
      entityTitle: named({ entityType: "risk", entityId: r.riskId }),
      roniCfo: r.roniCfo,
      roniCiso: r.roniCiso,
      inherentAle: r.inherentAle,
      residualAle: r.residualAle,
    })),
    roiVsRoni: calcs
      .filter((c) => c.investmentCost !== null)
      .sort((a, b) => {
        if (a.roiPercent === null) return b.roiPercent === null ? 0 : 1;
        if (b.roiPercent === null) return -1;
        return b.roiPercent - a.roiPercent;
      })
      .map((c) => ({
        entityType: c.entityType,
        entityId: c.entityId,
        entityTitle: named(c),
        investmentCost: z(c.investmentCost),
        // null: the risk reduction is not quantified (controls, risks
        // without an expected loss).
        roiPercent: c.roiPercent,
        roniCfo: z(c.roniCfo),
        roniCiso: z(c.roniCiso),
        inherentAle: z(c.inherentAle),
        residualAle: z(c.residualAle),
      })),
  };
}
