// [OP-509] The status reason of a programme in the reader's language, from
// the signals of evaluateJourneyHealth (packages/shared). Its `reason` is an
// English sentence and the cockpit showed it as such ("≥ 20% of steps
// overdue (5/24).").

interface HealthForReason {
  derivedStatus: string;
  signals: Array<{ code: string; severity: string; count: number }>;
  aggregates: { totalSteps: number };
}

/** @param t translator bound to the `programme` namespace */
export function healthReasonText(
  health: HealthForReason,
  t: (key: string, values?: Record<string, number>) => string,
): string {
  if (health.derivedStatus === "completed") {
    return t("dashboard.healthReason.completed");
  }
  const total = health.aggregates.totalSteps;
  if (total === 0) return t("dashboard.healthReason.noSteps");
  const parts = health.signals
    .filter((s) => s.severity !== "info")
    .map((s) =>
      // A critical overdue signal is the "at least 20 % overdue" rule.
      s.code === "overdue_steps" && s.severity === "critical"
        ? t("dashboard.healthReason.overdueShare", { count: s.count, total })
        : t(`dashboard.healthReason.${s.code}`, { count: s.count }),
    );
  return parts.length > 0
    ? parts.join(" ")
    : t("dashboard.healthReason.onTrack");
}
