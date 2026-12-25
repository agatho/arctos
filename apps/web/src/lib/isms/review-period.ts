// Period logic for the management review cockpit (ISO 27001 9.3).
//
// The aggregation period for the 9.3.2 inputs is resolved in this
// order of priority:
//   1. Query override (?from=YYYY-MM-DD&to=YYYY-MM-DD)
//   2. Period maintained on the review (period_start / period_end)
//   3. Since the last completed review (its review_date)
//   4. Fallback: 12 months before the review date
//
// Pure function — no DB access, so that it stays unit-testable.

export interface ReviewPeriodSource {
  /** review_date of the review (YYYY-MM-DD) */
  reviewDate: string;
  /** optional period maintained on the review */
  periodStart?: string | null;
  periodEnd?: string | null;
}

export interface ResolvedReviewPeriod {
  from: Date;
  to: Date;
  source: "override" | "review_period" | "last_completed" | "fallback_12m";
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Parse a strict YYYY-MM-DD string to a UTC-midnight Date, or null. */
export function parseIsoDate(value: string | null | undefined): Date | null {
  if (!value || !DATE_RE.test(value)) return null;
  const d = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function resolveReviewPeriod(options: {
  review: ReviewPeriodSource;
  /** review_date of the last completed review before this one (or null) */
  lastCompletedReviewDate: string | null;
  /** Query overrides (must validate as YYYY-MM-DD, otherwise ignored) */
  overrideFrom?: string | null;
  overrideTo?: string | null;
}): ResolvedReviewPeriod {
  const { review, lastCompletedReviewDate, overrideFrom, overrideTo } = options;

  const reviewDate =
    parseIsoDate(review.reviewDate) ?? new Date(new Date().toDateString());

  // End of the period: override > period_end > review_date
  const toOverride = parseIsoDate(overrideTo);
  const toPeriod = parseIsoDate(review.periodEnd);
  const to = toOverride ?? toPeriod ?? reviewDate;

  // 1. Override
  const fromOverride = parseIsoDate(overrideFrom);
  if (fromOverride) {
    return { from: fromOverride, to, source: "override" };
  }

  // 2. Period maintained on the review
  const fromPeriod = parseIsoDate(review.periodStart);
  if (fromPeriod) {
    return { from: fromPeriod, to, source: "review_period" };
  }

  // 3. Since the last completed review
  const fromLast = parseIsoDate(lastCompletedReviewDate);
  if (fromLast) {
    return { from: fromLast, to, source: "last_completed" };
  }

  // 4. Fallback: 12 months before the review date
  const fallback = new Date(to);
  fallback.setUTCFullYear(fallback.getUTCFullYear() - 1);
  return { from: fallback, to, source: "fallback_12m" };
}
