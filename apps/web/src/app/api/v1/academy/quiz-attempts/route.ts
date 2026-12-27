import {
  db,
  academyCourse,
  academyEnrollment,
  academyLesson,
  academyQuizAttempt,
} from "@grc/db";
import { eq, and, sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { submitQuizAttemptSchema } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { lessonHasQuiz, quizScorePct } from "@/lib/academy-completion";
import { refreshEnrollment } from "@/lib/academy-enrollment";

// POST /api/v1/academy/quiz-attempts
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const body = submitQuizAttemptSchema.parse(await req.json());

  // The attempt belongs to an enrolment of the caller. Without this check an
  // attempt could be filed against any enrolment id, a colleague's included.
  const [enrollment] = await db
    .select()
    .from(academyEnrollment)
    .where(
      and(
        eq(academyEnrollment.id, body.enrollmentId),
        eq(academyEnrollment.orgId, ctx.orgId),
      ),
    );
  if (!enrollment)
    return Response.json({ error: "Enrollment not found" }, { status: 404 });
  if (enrollment.userId !== ctx.userId) {
    return Response.json(
      { error: "Only the enrolled user can take the quiz" },
      { status: 403 },
    );
  }

  // Get lesson to check answers
  const [lesson] = await db
    .select()
    .from(academyLesson)
    .where(
      and(
        eq(academyLesson.id, body.lessonId),
        eq(academyLesson.orgId, ctx.orgId),
      ),
    );
  if (!lesson)
    return Response.json({ error: "Lesson not found" }, { status: 404 });
  if (
    lesson.courseId !== enrollment.courseId ||
    !lesson.isActive ||
    !lessonHasQuiz(lesson)
  ) {
    return Response.json(
      {
        error: "The lesson has no quiz in this course",
        detailCode: "lesson_not_in_course",
      },
      { status: 422 },
    );
  }

  const [course] = await db
    .select({ passingScorePct: academyCourse.passingScorePct })
    .from(academyCourse)
    .where(
      and(
        eq(academyCourse.id, enrollment.courseId),
        eq(academyCourse.orgId, ctx.orgId),
      ),
    );

  const scorePct = quizScorePct(lesson.quizQuestionsJson, body.answersJson);
  // The pass mark is the course's own; it used to be a fixed 80.
  const passed = scorePct >= (course?.passingScorePct ?? 80);

  // Count previous attempts
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(academyQuizAttempt)
    .where(
      and(
        eq(academyQuizAttempt.enrollmentId, body.enrollmentId),
        eq(academyQuizAttempt.lessonId, body.lessonId),
        eq(academyQuizAttempt.orgId, ctx.orgId),
      ),
    );

  const result = await withAuditContext(ctx, async (tx) => {
    const [created] = await tx
      .insert(academyQuizAttempt)
      .values({
        orgId: ctx.orgId,
        enrollmentId: body.enrollmentId,
        lessonId: body.lessonId,
        userId: ctx.userId,
        answersJson: body.answersJson,
        scorePct,
        passed,
        attemptNumber: count + 1,
        durationSeconds: body.durationSeconds,
      })
      .returning();

    // A passed quiz completes its lesson, and with the last lesson the
    // course -- including the certificate.
    if (passed) {
      await refreshEnrollment(tx, enrollment.id, ctx.orgId, lesson.id);
    }
    return created;
  });

  return Response.json({ data: result }, { status: 201 });
});
