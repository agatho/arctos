// [OP-521] The risks the quantification engine can compute: live risks of
// the organisation that carry FAIR parameters. Used to offer the risk
// selection of a VaR calculation and to check what a request selects.

import { db, fairParameters, risk } from "@grc/db";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";

/** Quantifiable risks of the organisation, optionally only `ids`. */
export async function quantifiedRisks(
  orgId: string,
  ids?: readonly string[],
): Promise<Array<{ id: string; title: string; riskCategory: string }>> {
  if (ids && ids.length === 0) return [];
  return db
    .select({
      id: risk.id,
      title: risk.title,
      riskCategory: risk.riskCategory,
    })
    .from(risk)
    .innerJoin(
      fairParameters,
      and(eq(fairParameters.riskId, risk.id), eq(fairParameters.orgId, orgId)),
    )
    .where(
      and(
        eq(risk.orgId, orgId),
        isNull(risk.deletedAt),
        ids ? inArray(risk.id, [...ids]) : undefined,
      ),
    )
    .orderBy(asc(risk.title));
}
