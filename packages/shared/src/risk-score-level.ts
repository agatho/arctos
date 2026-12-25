// [OP-447] One scale from a likelihood × impact score (1–25) to a level.
//
// The risk register (RiskScoreBadge) and the two IS risk pages each had their
// own bands, and they disagreed at score 4: "low" in the register, "medium"
// for the same scenario on the ISMS side. These are the register's bands,
// which follow the heat map.
//
// Not to be confused with `riskLevelFromScore` (risk acceptance): that one
// writes a stored snapshot with its own four levels and stays as it is.

export type RiskScoreLevel =
  "low" | "medium" | "high" | "veryHigh" | "critical";

export function riskScoreLevel(score: number): RiskScoreLevel {
  if (score <= 4) return "low";
  if (score <= 8) return "medium";
  if (score <= 14) return "high";
  if (score <= 19) return "veryHigh";
  return "critical";
}
