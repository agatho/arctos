// [OP-485] What still stands between a supplier and a submitted
// questionnaire — one rule set for the portal page and for
// POST /portal/dd/:token/submit.
//
// Before, the page counted answered required questions only, while the
// route also demanded evidence for every evidence-flagged question and
// counted required questions hidden by a condition. The page said
// "complete", the route answered 400, and the page replaced the whole
// questionnaire with "could not be submitted". Two further rules:
//
//   * a question hidden by its condition needs neither an answer nor
//     evidence — the supplier never saw it;
//   * a yes/no question that asks for evidence needs it only when answered
//     "yes": a supplier without an ISO 27001 certificate has no certificate
//     to upload, and "no" is the answer being assessed.

type DdConditionOperator = "equals" | "not_equals" | "contains";

export interface DdCondition {
  questionId: string;
  operator: DdConditionOperator;
  value: string;
}

export interface DdAnswer {
  answerText?: string;
  answerChoice?: string[];
  answerNumber?: string;
  answerDate?: string;
  answerBoolean?: boolean;
}

export interface DdGapQuestion {
  id: string;
  questionType: string;
  isRequired: boolean;
  isEvidenceRequired: boolean;
  conditionalOn?: DdCondition;
}

export interface DdSubmissionGaps {
  /** Visible required questions without an answer. */
  unanswered: string[];
  /** Visible questions whose answer calls for evidence and that have none. */
  missingEvidence: string[];
}

/**
 * The template designer stores conditions as eq/neq/in/contains; the portal
 * evaluates equals/not_equals/contains. `in` is evaluated as equals on the
 * first listed value.
 */
export function toDdCondition(raw: unknown): DdCondition | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const c = raw as {
    questionId?: unknown;
    operator?: unknown;
    value?: unknown;
  };
  if (typeof c.questionId !== "string") return undefined;
  const value = Array.isArray(c.value)
    ? String(c.value[0] ?? "")
    : String(c.value ?? "");
  const operator =
    c.operator === "neq" || c.operator === "not_equals"
      ? "not_equals"
      : c.operator === "contains"
        ? "contains"
        : "equals";
  return { questionId: c.questionId, operator, value };
}

/** A stored dd_response row → the portal's answer value. */
export function toDdAnswer(row: {
  answerText: string | null;
  answerChoice: string[] | null;
  answerNumber: string | null;
  answerDate: string | null;
  answerBoolean: boolean | null;
}): DdAnswer {
  const v: DdAnswer = {};
  if (row.answerText !== null) v.answerText = row.answerText;
  if (row.answerChoice !== null) v.answerChoice = row.answerChoice;
  if (row.answerNumber !== null) {
    v.answerNumber = String(Number(row.answerNumber));
  }
  if (row.answerDate !== null) v.answerDate = row.answerDate;
  if (row.answerBoolean !== null) v.answerBoolean = row.answerBoolean;
  return v;
}

function hasDdAnswer(r: DdAnswer | undefined): boolean {
  if (!r) return false;
  if (r.answerText && r.answerText.trim().length > 0) return true;
  if (r.answerChoice && r.answerChoice.length > 0) return true;
  if (r.answerNumber != null && r.answerNumber !== "") return true;
  if (r.answerDate != null && r.answerDate !== "") return true;
  if (r.answerBoolean != null) return true;
  return false;
}

export function isDdQuestionVisible(
  q: Pick<DdGapQuestion, "conditionalOn">,
  answers: Record<string, DdAnswer>,
): boolean {
  if (!q.conditionalOn) return true;
  const cond = q.conditionalOn;
  const resp = answers[cond.questionId];
  if (!resp) return false;
  const answer =
    resp.answerText ??
    resp.answerChoice?.join(",") ??
    (resp.answerBoolean != null ? String(resp.answerBoolean) : "");
  switch (cond.operator) {
    case "equals":
      return answer === cond.value;
    case "not_equals":
      return answer !== cond.value;
    case "contains":
      return answer.includes(cond.value);
  }
}

/** Whether this question, as answered, needs an uploaded file. */
export function isDdEvidenceDue(
  q: Pick<DdGapQuestion, "questionType" | "isEvidenceRequired">,
  answer: DdAnswer | undefined,
): boolean {
  if (q.questionType === "file_upload") return false;
  if (!q.isEvidenceRequired) return false;
  if (q.questionType === "yes_no") return answer?.answerBoolean === true;
  return true;
}

export function ddSubmissionGaps(
  questions: DdGapQuestion[],
  answers: Record<string, DdAnswer>,
  evidenceQuestionIds: Iterable<string | null>,
): DdSubmissionGaps {
  const withEvidence = new Set<string>();
  for (const id of evidenceQuestionIds) if (id) withEvidence.add(id);
  const unanswered: string[] = [];
  const missingEvidence: string[] = [];
  for (const q of questions) {
    if (!isDdQuestionVisible(q, answers)) continue;
    const answer = answers[q.id];
    // A required upload question is answered by its file.
    const answered =
      q.questionType === "file_upload"
        ? withEvidence.has(q.id)
        : hasDdAnswer(answer);
    if (q.isRequired && !answered) unanswered.push(q.id);
    if (isDdEvidenceDue(q, answer) && !withEvidence.has(q.id)) {
      missingEvidence.push(q.id);
    }
  }
  return { unanswered, missingEvidence };
}
