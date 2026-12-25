// [OP-491] Scoring of a due-diligence session, one function for every place
// that needs it: the reviewer's results (GET /dd-sessions/:id/results) and
// the comparison with the vendor's previous run of the same questionnaire.
//
// Before, the results route scored inline and returned question texts only
// for questions below their maximum, so a reviewer looking at a 100 % run
// saw no answers at all before accepting; the comparison panel on the page
// was declared but never filled, and the "tier recommendation" card was a
// hard-coded empty string. The functions here are pure: the route loads the
// rows, these decide.
//
// Scoring rule (unchanged from the route and the PDF export,
// lib/tprm/dd-session-report.ts): every question of the template counts with
// its max_score, an unanswered question scores 0, and a question is a gap
// when it carries points and scores below its maximum.

import {
  isDdEvidenceDue,
  toDdAnswer,
  type DdAnswer,
} from "@/lib/portal/dd-submission-gaps";

interface DdScoringSectionRow {
  id: string;
  titleDe: string;
  titleEn: string;
  sortOrder: number;
}

interface DdScoringQuestionRow {
  id: string;
  sectionId: string;
  questionType: string;
  questionDe: string;
  questionEn: string;
  options: unknown;
  maxScore: number | null;
  isEvidenceRequired: boolean;
}

interface DdScoringResponseRow {
  questionId: string;
  answerText: string | null;
  answerChoice: string[] | null;
  answerNumber: string | null;
  answerDate: string | null;
  answerBoolean: boolean | null;
  score: number | null;
}

interface DdScoringInput {
  sections: DdScoringSectionRow[];
  questions: DdScoringQuestionRow[];
  responses: DdScoringResponseRow[];
  evidence: Array<{ questionId: string | null }>;
}

interface DdOption {
  value: string;
  labelDe: string;
  labelEn: string;
}

interface DdQuestionResult {
  id: string;
  questionDe: string;
  questionEn: string;
  questionType: string;
  options: DdOption[];
  /** The supplier's answer, or null when the question was not answered. */
  answer: DdAnswer | null;
  score: number;
  maxScore: number;
  hasEvidence: boolean;
  /** The answer calls for evidence (same rule as the portal's submit). */
  evidenceDue: boolean;
  /** Evidence is due and none was uploaded. */
  missingEvidence: boolean;
  /** Carries points and scores below its maximum. */
  isGap: boolean;
}

export interface DdSectionScore {
  sectionId: string;
  titleDe: string;
  titleEn: string;
  sortOrder: number;
  score: number;
  maxScore: number;
  percent: number;
  questions: DdQuestionResult[];
}

interface DdSessionScore {
  sections: DdSectionScore[];
  totalScore: number;
  totalMaxScore: number;
  percent: number;
  gapCount: number;
  missingEvidenceCount: number;
}

function percentOf(score: number, max: number): number {
  return max > 0 ? Math.round((score / max) * 100) : 0;
}

/** The template's `options` jsonb → the labelled choices (scores dropped). */
function toOptions(raw: unknown): DdOption[] {
  if (!Array.isArray(raw)) return [];
  const out: DdOption[] = [];
  for (const o of raw) {
    if (!o || typeof o !== "object") continue;
    const opt = o as { value?: unknown; labelDe?: unknown; labelEn?: unknown };
    if (typeof opt.value !== "string") continue;
    out.push({
      value: opt.value,
      labelDe: typeof opt.labelDe === "string" ? opt.labelDe : "",
      labelEn: typeof opt.labelEn === "string" ? opt.labelEn : "",
    });
  }
  return out;
}

/** Score one session against its questionnaire. */
export function scoreDdSession(input: DdScoringInput): DdSessionScore {
  const responseByQuestion = new Map(
    input.responses.map((r) => [r.questionId, r]),
  );
  const withEvidence = new Set<string>();
  for (const e of input.evidence)
    if (e.questionId) withEvidence.add(e.questionId);

  const sections = [...input.sections]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((section): DdSectionScore => {
      const questions = input.questions
        .filter((q) => q.sectionId === section.id)
        .map((q): DdQuestionResult => {
          const row = responseByQuestion.get(q.id);
          const answer = row ? toDdAnswer(row) : null;
          const maxScore = q.maxScore ?? 0;
          const score = row?.score ?? 0;
          const hasEvidence = withEvidence.has(q.id);
          const evidenceDue = isDdEvidenceDue(q, answer ?? undefined);
          return {
            id: q.id,
            questionDe: q.questionDe,
            questionEn: q.questionEn,
            questionType: q.questionType,
            options: toOptions(q.options),
            answer,
            score,
            maxScore,
            hasEvidence,
            evidenceDue,
            missingEvidence: evidenceDue && !hasEvidence,
            isGap: maxScore > 0 && score < maxScore,
          };
        });
      const score = questions.reduce((s, q) => s + q.score, 0);
      const maxScore = questions.reduce((s, q) => s + q.maxScore, 0);
      return {
        sectionId: section.id,
        titleDe: section.titleDe,
        titleEn: section.titleEn,
        sortOrder: section.sortOrder,
        score,
        maxScore,
        percent: percentOf(score, maxScore),
        questions,
      };
    });

  const all = sections.flatMap((s) => s.questions);
  const totalScore = sections.reduce((s, sec) => s + sec.score, 0);
  const totalMaxScore = sections.reduce((s, sec) => s + sec.maxScore, 0);
  return {
    sections,
    totalScore,
    totalMaxScore,
    percent: percentOf(totalScore, totalMaxScore),
    gapCount: all.filter((q) => q.isGap).length,
    missingEvidenceCount: all.filter((q) => q.missingEvidence).length,
  };
}

// ── Assessment rating ─────────────────────────────────────────────────────

/**
 * Thresholds of the assessment rating, in percent of the maximum score. They
 * are the colour bands the score gauge on the results page and the PDF
 * export already used (green from 80 %, amber from 50 %):
 *
 *   satisfactory       ≥ 80 % and no evidence missing where the answer
 *                      called for it
 *   needs_improvement  50 % … < 80 %, or ≥ 80 % with evidence missing
 *   insufficient       < 50 %
 *   not_scored         the questionnaire carries no points at all
 *
 * This rates the questionnaire, not the vendor: the vendor's tier
 * (critical/important/standard/low_risk) is its inherent criticality and is
 * deliberately NOT derived from a security questionnaire score.
 */
export const DD_RATING_THRESHOLDS = {
  satisfactory: 80,
  needsImprovement: 50,
} as const;

type DdAssessmentRating =
  "satisfactory" | "needs_improvement" | "insufficient" | "not_scored";

export function rateDdAssessment(score: {
  percent: number;
  totalMaxScore: number;
  missingEvidenceCount: number;
}): DdAssessmentRating {
  if (score.totalMaxScore <= 0) return "not_scored";
  if (score.percent < DD_RATING_THRESHOLDS.needsImprovement) {
    return "insufficient";
  }
  if (
    score.percent >= DD_RATING_THRESHOLDS.satisfactory &&
    score.missingEvidenceCount === 0
  ) {
    return "satisfactory";
  }
  return "needs_improvement";
}

// ── Comparison with the previous run ──────────────────────────────────────

type DdTrend = "improved" | "declined" | "unchanged";

interface DdSectionComparison {
  sectionId: string;
  titleDe: string;
  titleEn: string;
  currentPercent: number;
  previousPercent: number;
  trend: DdTrend;
}

function trendOf(current: number, previous: number): DdTrend {
  if (current > previous) return "improved";
  if (current < previous) return "declined";
  return "unchanged";
}

function normalizedTitle(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Pair the sections of two runs and compare their percentages. Sections are
 * matched by id first; a template republished with rebuilt sections gets new
 * ids, so the rest is matched by title (German or English), then by
 * position. Each previous section is used at most once; a section without a
 * counterpart is left out rather than compared with nothing.
 */
export function compareDdRuns(
  current: DdSectionScore[],
  previous: DdSectionScore[],
): DdSectionComparison[] {
  const unused = new Map(previous.map((p) => [p.sectionId, p]));
  const take = (p: DdSectionScore | undefined) => {
    if (p) unused.delete(p.sectionId);
    return p;
  };
  const byTitle = (c: DdSectionScore) =>
    [...unused.values()].find(
      (p) =>
        (c.titleDe !== "" &&
          normalizedTitle(p.titleDe) === normalizedTitle(c.titleDe)) ||
        (c.titleEn !== "" &&
          normalizedTitle(p.titleEn) === normalizedTitle(c.titleEn)),
    );
  const bySortOrder = (c: DdSectionScore) =>
    [...unused.values()].find((p) => p.sortOrder === c.sortOrder);

  // Three passes, so a later section's id match is not stolen by an earlier
  // section's title or position match.
  const matched = new Map<string, DdSectionScore>();
  for (const c of current) {
    const p = take(unused.get(c.sectionId));
    if (p) matched.set(c.sectionId, p);
  }
  for (const c of current) {
    if (matched.has(c.sectionId)) continue;
    const p = take(byTitle(c));
    if (p) matched.set(c.sectionId, p);
  }
  for (const c of current) {
    if (matched.has(c.sectionId)) continue;
    const p = take(bySortOrder(c));
    if (p) matched.set(c.sectionId, p);
  }

  const out: DdSectionComparison[] = [];
  for (const c of current) {
    const p = matched.get(c.sectionId);
    if (!p) continue;
    out.push({
      sectionId: c.sectionId,
      titleDe: c.titleDe,
      titleEn: c.titleEn,
      currentPercent: c.percent,
      previousPercent: p.percent,
      trend: trendOf(c.percent, p.percent),
    });
  }
  return out;
}
