// Course completion is decided here, on the server, from what is on record:
// the lessons marked as worked through and the quizzes passed. The progress
// route used to store whatever percentage the client sent, so a course could
// be "completed" with one request -- no basis for a certificate.

import { createHash } from "node:crypto";

interface CourseLesson {
  id: string;
  isActive: boolean;
  quizQuestionsJson: unknown;
}

/** A lesson with questions is done only once its quiz is passed. */
export function lessonHasQuiz(lesson: CourseLesson): boolean {
  return (
    Array.isArray(lesson.quizQuestionsJson) &&
    lesson.quizQuestionsJson.length > 0
  );
}

/**
 * Progress over the active lessons of a course. A lesson counts when it is
 * marked as worked through and, if it has a quiz, that quiz is passed. A
 * course without an active lesson is never complete.
 */
export function courseProgress(
  lessons: CourseLesson[],
  completedLessonIds: readonly string[],
  passedQuizLessonIds: readonly string[],
): { progressPct: number; completed: boolean } {
  const active = lessons.filter((l) => l.isActive);
  if (active.length === 0) return { progressPct: 0, completed: false };
  const done = active.filter(
    (l) =>
      completedLessonIds.includes(l.id) &&
      (!lessonHasQuiz(l) || passedQuizLessonIds.includes(l.id)),
  ).length;
  return {
    progressPct: Math.floor((done / active.length) * 100),
    completed: done === active.length,
  };
}

/**
 * Score of a quiz attempt in percent. Each question counts once, however
 * often the request answers it; the last answer for a question stands.
 */
export function quizScorePct(
  questions: unknown,
  answers: readonly { questionIndex: number; selectedIndex: number }[],
): number {
  const list = Array.isArray(questions) ? questions : [];
  if (list.length === 0) return 0;
  const chosen = new Map<number, number>();
  for (const a of answers) chosen.set(a.questionIndex, a.selectedIndex);
  let correct = 0;
  list.forEach((q, index) => {
    const expected = (q as { correctIndex?: unknown } | null)?.correctIndex;
    if (typeof expected === "number" && chosen.get(index) === expected)
      correct++;
  });
  return Math.round((correct / list.length) * 100);
}

/** The questions as a learner may see them: without the solution. */
export function withoutQuizSolutions(questions: unknown): unknown[] {
  if (!Array.isArray(questions)) return [];
  return questions.map((q) => {
    if (typeof q !== "object" || q === null) return q;
    const {
      correctIndex: _correctIndex,
      explanation: _explanation,
      ...rest
    } = q as Record<string, unknown>;
    return rest;
  });
}

interface CertificateData {
  certificateNumber: string;
  verificationHash: string;
  issuedAt: Date;
  expiresAt: Date | null;
}

/**
 * Number, validity and verification hash of the certificate for a completed
 * enrolment. The number derives from the enrolment (the last twelve hex
 * digits of its id), so an enrolment has one number for good; the hash covers
 * who completed what and when.
 */
export function certificateFor(input: {
  enrollmentId: string;
  userId: string;
  courseId: string;
  validityDays: number | null;
  issuedAt: Date;
}): CertificateData {
  const certificateNumber = `CERT-${input.issuedAt.getUTCFullYear()}-${input.enrollmentId
    .replace(/-/g, "")
    .slice(-12)
    .toUpperCase()}`;
  const verificationHash = createHash("sha256")
    .update(
      [
        certificateNumber,
        input.enrollmentId,
        input.userId,
        input.courseId,
        input.issuedAt.toISOString(),
      ].join("|"),
    )
    .digest("hex");
  const expiresAt =
    input.validityDays && input.validityDays > 0
      ? new Date(input.issuedAt.getTime() + input.validityDays * 86_400_000)
      : null;
  return {
    certificateNumber,
    verificationHash,
    issuedAt: input.issuedAt,
    expiresAt,
  };
}
