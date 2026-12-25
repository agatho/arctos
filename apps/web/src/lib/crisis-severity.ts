import type { CrisisSeverity } from "@grc/shared";

/**
 * [OP-502] Impact level (1–5, the ERM scale) of a crisis scenario's severity.
 *
 * The risk panel on the crisis detail page multiplies this with the
 * likelihood. Its old table was keyed `low` … `catastrophic`, which are not
 * values of the `crisis_severity` enum, so every lookup missed and the
 * fallback 3 was used for every scenario. Typing the table as
 * `Record<CrisisSeverity, number>` makes a key that is not in the enum (or a
 * missing one) a compile error.
 *
 * The four escalation levels map onto the upper four steps of the 5-point
 * impact scale: even the lowest level is an incident that has already
 * happened, so "negligible" (1) is never the right impact.
 */
const CRISIS_SEVERITY_IMPACT: Readonly<Record<CrisisSeverity, number>> = {
  level_1_incident: 2,
  level_2_emergency: 3,
  level_3_crisis: 4,
  level_4_catastrophe: 5,
};

/** Fallback for a value outside the enum (should not happen; the column is an enum). */
const UNKNOWN_SEVERITY_IMPACT = 3;

export function crisisSeverityImpact(
  severity: string | null | undefined,
): number {
  if (
    severity &&
    Object.prototype.hasOwnProperty.call(CRISIS_SEVERITY_IMPACT, severity)
  ) {
    return CRISIS_SEVERITY_IMPACT[severity as CrisisSeverity];
  }
  return UNKNOWN_SEVERITY_IMPACT;
}

/**
 * [OP-538] Inherent likelihood and impact (both 1-5) of the ERM risk created
 * from a crisis scenario by POST /bcms/erm-sync.
 *
 * - impact: the severity level through crisisSeverityImpact(), the table the
 *   crisis risk panel multiplies with the likelihood;
 * - likelihood: the scenario's own likelihood (1-5) when it has one;
 *   otherwise recovered from its risk score, which the risk panel and
 *   migration 0091 store as likelihood x impact; 3 (the middle of the
 *   scale) only when the scenario carries neither.
 */
export function crisisRiskLevels(scenario: {
  severity: string | null | undefined;
  likelihood: number | null | undefined;
  riskScore: number | null | undefined;
}): { likelihood: number; impact: number } {
  const impact = crisisSeverityImpact(scenario.severity);
  const clamp = (n: number) => Math.min(5, Math.max(1, Math.round(n)));
  let likelihood = 3;
  if (
    typeof scenario.likelihood === "number" &&
    Number.isFinite(scenario.likelihood) &&
    scenario.likelihood >= 1
  ) {
    likelihood = clamp(scenario.likelihood);
  } else if (
    typeof scenario.riskScore === "number" &&
    Number.isFinite(scenario.riskScore) &&
    scenario.riskScore > 0
  ) {
    likelihood = clamp(scenario.riskScore / impact);
  }
  return { likelihood, impact };
}
