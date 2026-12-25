// [OP-521] Inputs of the risk quantification runners (VaR calculations and
// sensitivity analyses): the organisation's FAIR-parameterised risks and its
// quantification settings.

import { db, fairParameters, risk, riskQuantificationConfig } from "@grc/db";
import type { FairRiskInput, rqMethodologyValues } from "@grc/shared";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";

type Methodology = (typeof rqMethodologyValues)[number];

/**
 * The FAIR inputs of the risks in scope: the selected ones, or every live
 * risk of the organisation with FAIR parameters when `riskIds` is null.
 * A selection of which a risk has gone (deleted, or its FAIR parameters
 * removed) is not computed silently over the rest: the reason is returned.
 */
export async function loadFairRisks(
  orgId: string,
  riskIds: readonly string[] | null,
): Promise<FairRiskInput[] | string> {
  if (riskIds && riskIds.length === 0) return [];
  const conditions = [eq(risk.orgId, orgId), isNull(risk.deletedAt)];
  if (riskIds) conditions.push(inArray(risk.id, [...riskIds]));
  const rows = await db
    .select({
      riskId: risk.id,
      title: risk.title,
      lefMin: fairParameters.lefMin,
      lefMostLikely: fairParameters.lefMostLikely,
      lefMax: fairParameters.lefMax,
      lmMin: fairParameters.lmMin,
      lmMostLikely: fairParameters.lmMostLikely,
      lmMax: fairParameters.lmMax,
    })
    .from(risk)
    .innerJoin(
      fairParameters,
      and(eq(fairParameters.riskId, risk.id), eq(fairParameters.orgId, orgId)),
    )
    .where(and(...conditions))
    .orderBy(asc(risk.id));
  if (riskIds && rows.length !== riskIds.length) {
    return `${riskIds.length - rows.length} of the ${riskIds.length} selected risks no longer exist or have no FAIR parameters`;
  }
  return rows.map((r) => ({
    riskId: r.riskId,
    title: r.title,
    lefMin: Number(r.lefMin),
    lefMostLikely: Number(r.lefMostLikely),
    lefMax: Number(r.lefMax),
    lmMin: Number(r.lmMin),
    lmMostLikely: Number(r.lmMostLikely),
    lmMax: Number(r.lmMax),
  }));
}

/** The organisation's settings, or the defaults of the config route. */
export async function loadQuantConfig(orgId: string): Promise<{
  methodology: Methodology;
  defaultIterations: number;
  confidenceLevel: number;
}> {
  const [row] = await db
    .select({
      methodology: riskQuantificationConfig.methodology,
      defaultIterations: riskQuantificationConfig.defaultIterations,
      confidenceLevel: riskQuantificationConfig.confidenceLevel,
    })
    .from(riskQuantificationConfig)
    .where(eq(riskQuantificationConfig.orgId, orgId));
  const confidence = Number(row?.confidenceLevel);
  return {
    methodology: row?.methodology ?? "monte_carlo",
    defaultIterations: row?.defaultIterations ?? 10000,
    confidenceLevel: confidence > 0 && confidence < 1 ? confidence : 0.95,
  };
}
