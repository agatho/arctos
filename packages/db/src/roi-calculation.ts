// [OP-479] ROI and RONI per risk treatment and control — one calculation for
// the monthly cron (apps/worker/src/crons/roi-calculation.ts) and for
// POST /api/v1/roi/recompute, which used to compute the same figures two
// different ways.
//
// Investment: the actual costs booked against the entity (grc_cost_entry),
// or, before anything is booked, its planned costs (treatment
// cost_estimate + cost_annual, control cost_onetime + cost_annual). Neither
// → no investment.
//
// Risk treatments, ALE method: ALE = expected financial impact of the risk ×
// likelihood (1-5 scale normalised to 0-1); risk reduction = inherent ALE -
// residual ALE; ROI = (risk reduction - investment) / investment. A risk
// without a quantified financial impact has no ALE, so no reduction, ROI or
// RONI is claimed for its treatments.
//
// [OP-481] RONI, the return on NOT investing, in two perspectives that used
// to be the same number (the inherent ALE, which the page already shows in
// a column of its own):
//   CISO: the annual loss expectancy carried in addition when the treatment
//         is not done -- the risk reduction it forgoes.
//   CFO:  the financial result of not doing it -- the investment saved minus
//         the risk reduction forgone. Negative: not investing costs more
//         than it saves.
//
// Controls: the investment is recorded, nothing else. A control's share in
// the reduction of the risks it mitigates is not quantified anywhere; the
// cron used to state "investment × 2" as avoided penalties, which turned
// every control into a +100 % ROI.
//
// Each run replaces the organisation's rows, so an entity whose costs were
// removed no longer shows a figure from an earlier run.

import { sql, type SQL } from "drizzle-orm";
import { toRows, type SqlExecuteResult } from "./sql-result";

interface RoiSqlExecutor {
  execute(query: SQL): PromiseLike<unknown>;
}

interface RoiFigures {
  investmentCost: number | null;
  riskReductionValue: number | null;
  roiPercent: number | null;
  roniCfo: number | null;
  roniCiso: number | null;
  inherentAle: number | null;
  residualAle: number | null;
  calculationMethod: "ale_reduction" | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Actual costs when any are booked, else the planned costs, else null. */
export function roiInvestment(actual: number, planned: number): number | null {
  if (actual > 0) return round2(actual);
  if (planned > 0) return round2(planned);
  return null;
}

/** ROI and RONI of a risk treatment (ALE method). */
export function treatmentRoiFigures(input: {
  actualCost: number;
  plannedCost: number;
  financialImpact: number | null;
  inherentLikelihood: number | null;
  residualLikelihood: number | null;
}): RoiFigures {
  const investment = roiInvestment(input.actualCost, input.plannedCost);
  const impact = input.financialImpact ?? 0;
  if (impact <= 0) {
    return {
      investmentCost: investment,
      riskReductionValue: null,
      roiPercent: null,
      roniCfo: null,
      roniCiso: null,
      inherentAle: null,
      residualAle: null,
      calculationMethod: null,
    };
  }
  const inherentL = input.inherentLikelihood ?? 1;
  // Without an assessed residual likelihood, no reduction is claimed.
  const residualL = input.residualLikelihood ?? inherentL;
  const inherentAle = round2(impact * (inherentL / 5));
  const residualAle = round2(impact * (residualL / 5));
  const reduction = round2(inherentAle - residualAle);
  return {
    investmentCost: investment,
    riskReductionValue: reduction,
    roiPercent:
      investment !== null
        ? round2(((reduction - investment) / investment) * 100)
        : null,
    roniCfo: round2((investment ?? 0) - reduction),
    roniCiso: reduction,
    inherentAle,
    residualAle,
    calculationMethod: "ale_reduction",
  };
}

/** A control: its investment; its risk reduction is not quantified. */
export function controlRoiFigures(input: {
  actualCost: number;
  plannedCost: number;
}): RoiFigures {
  return {
    investmentCost: roiInvestment(input.actualCost, input.plannedCost),
    riskReductionValue: null,
    roiPercent: null,
    roniCfo: null,
    roniCiso: null,
    inherentAle: null,
    residualAle: null,
    calculationMethod: null,
  };
}

const n = (v: string | number | null | undefined): number | null =>
  v === null || v === undefined ? null : Number(v);

const text = (v: number | null) => (v === null ? null : String(v));

/**
 * Recompute and store the ROI rows of one organisation. Returns the number
 * of rows written. `exec` carries the caller's org context (a request
 * transaction, or the worker's connection); the org predicate is explicit.
 */
export async function recomputeOrgRoi(
  exec: RoiSqlExecutor,
  orgId: string,
  now: Date = new Date(),
): Promise<number> {
  const treatments = toRows<{
    id: string;
    planned: string;
    actual: string;
    impact: string | null;
    inherent_likelihood: number | null;
    residual_likelihood: number | null;
  }>(
    (await exec.execute(sql`
      SELECT t.id::text AS id,
             coalesce(t.cost_estimate, 0) + coalesce(t.cost_annual, 0) AS planned,
             coalesce(ce.actual, 0) AS actual,
             r.financial_impact_expected AS impact,
             r.inherent_likelihood, r.residual_likelihood
        FROM risk_treatment t
        JOIN risk r ON r.id = t.risk_id AND r.org_id = t.org_id
                   AND r.deleted_at IS NULL
        LEFT JOIN (
          SELECT entity_id, sum(amount) AS actual FROM grc_cost_entry
           WHERE org_id = ${orgId} AND entity_type = 'risk_treatment'
             AND cost_type = 'actual'
           GROUP BY entity_id
        ) ce ON ce.entity_id = t.id
       WHERE t.org_id = ${orgId} AND t.deleted_at IS NULL`)) as SqlExecuteResult<{
      id: string;
      planned: string;
      actual: string;
      impact: string | null;
      inherent_likelihood: number | null;
      residual_likelihood: number | null;
    }>,
  );
  const controls = toRows<{ id: string; planned: string; actual: string }>(
    (await exec.execute(sql`
      SELECT c.id::text AS id,
             coalesce(c.cost_onetime, 0) + coalesce(c.cost_annual, 0) AS planned,
             coalesce(ce.actual, 0) AS actual
        FROM control c
        LEFT JOIN (
          SELECT entity_id, sum(amount) AS actual FROM grc_cost_entry
           WHERE org_id = ${orgId} AND entity_type = 'control'
             AND cost_type = 'actual'
           GROUP BY entity_id
        ) ce ON ce.entity_id = c.id
       WHERE c.org_id = ${orgId} AND c.deleted_at IS NULL`)) as SqlExecuteResult<{
      id: string;
      planned: string;
      actual: string;
    }>,
  );

  const rows: Array<{ entityType: string; entityId: string } & RoiFigures> = [];
  for (const t of treatments) {
    const f = treatmentRoiFigures({
      actualCost: n(t.actual) ?? 0,
      plannedCost: n(t.planned) ?? 0,
      financialImpact: n(t.impact),
      inherentLikelihood: t.inherent_likelihood,
      residualLikelihood: t.residual_likelihood,
    });
    // Nothing to show: no investment and no exposure.
    if (f.investmentCost === null && f.inherentAle === null) continue;
    rows.push({ entityType: "risk_treatment", entityId: t.id, ...f });
  }
  for (const c of controls) {
    const f = controlRoiFigures({
      actualCost: n(c.actual) ?? 0,
      plannedCost: n(c.planned) ?? 0,
    });
    if (f.investmentCost === null) continue;
    rows.push({ entityType: "control", entityId: c.id, ...f });
  }

  await exec.execute(
    sql`DELETE FROM grc_roi_calculation WHERE org_id = ${orgId}`,
  );
  for (const r of rows) {
    await exec.execute(sql`
      INSERT INTO grc_roi_calculation
        (org_id, entity_type, entity_id, investment_cost, risk_reduction_value,
         roi_percent, roni_cfo, roni_ciso, inherent_ale, residual_ale,
         calculation_method, computed_at)
      VALUES (${orgId}, ${r.entityType}, ${r.entityId},
              ${text(r.investmentCost)}::numeric, ${text(r.riskReductionValue)}::numeric,
              ${text(r.roiPercent)}::numeric, ${text(r.roniCfo)}::numeric,
              ${text(r.roniCiso)}::numeric, ${text(r.inherentAle)}::numeric,
              ${text(r.residualAle)}::numeric,
              ${r.calculationMethod}::roi_method, ${now.toISOString()}::timestamptz)`);
  }
  return rows.length;
}
