// [OP-491] When a vendor is due for its next assessment.
//
// Accepting a due-diligence questionnaire is an assessment of the vendor, so
// the accept route records it on the vendor (last_assessment_date) and
// schedules the next one (next_assessment_date, which the worker's
// vendor-reassessment monitor turns into a reminder once it has passed).
//
// The codebase had no tier-based reassessment interval: the only other writer,
// POST /vendors/:id/risk-assessments, adds one year regardless of tier. The
// intervals below follow the usual TPRM practice of reviewing critical and
// important vendors yearly and less critical ones less often:
//
//   critical   12 months
//   important  12 months
//   standard   24 months
//   low_risk   36 months
//
// An unknown tier falls back to the shortest interval, so a data error makes
// the next review come early rather than late.

export const REASSESSMENT_INTERVAL_MONTHS = {
  critical: 12,
  important: 12,
  standard: 24,
  low_risk: 36,
} as const;

const FALLBACK_INTERVAL_MONTHS = 12;

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * The assessment date and the next due date (both `YYYY-MM-DD`, UTC) for a
 * vendor of `tier` assessed at `assessedAt`. Month arithmetic clamps to the
 * end of the month: 2026-01-31 + 12 months → 2027-01-31, 2024-02-29 + 12
 * months → 2025-02-28.
 */
export function assessmentDates(
  tier: string | null | undefined,
  assessedAt: Date,
): { lastAssessmentDate: string; nextAssessmentDate: string } {
  const months =
    (tier && tier in REASSESSMENT_INTERVAL_MONTHS
      ? REASSESSMENT_INTERVAL_MONTHS[
          tier as keyof typeof REASSESSMENT_INTERVAL_MONTHS
        ]
      : undefined) ?? FALLBACK_INTERVAL_MONTHS;
  const y = assessedAt.getUTCFullYear();
  const m = assessedAt.getUTCMonth() + months;
  const day = assessedAt.getUTCDate();
  const lastDayOfTarget = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const next = new Date(Date.UTC(y, m, Math.min(day, lastDayOfTarget)));
  return {
    lastAssessmentDate: isoDate(assessedAt),
    nextAssessmentDate: isoDate(next),
  };
}
