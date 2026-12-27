import {
  db,
  academyEnrollment,
  academyLesson,
  academyQuizAttempt,
} from "@grc/db";
import { eq, and } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { updateEnrollmentProgressSchema } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { lessonHasQuiz } from "@/lib/academy-completion";
import { refreshEnrollment } from "@/lib/academy-enrollment";

// PATCH /api/v1/academy/enrollments/:id/progress
//
// Marks one lesson as worked through. The percentage, the completion and the
// certificate follow from the lessons and quizzes on record -- a percentage
// in the request is accepted for older clients and ignored.
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const body = updateEnrollmentProgressSchema.parse(await req.json());

  const [existing] = await db
    .select()
    .from(academyEnrollment)
    .where(
      and(eq(academyEnrollment.id, id), eq(academyEnrollment.orgId, ctx.orgId)),
    );
  if (!existing) return Response.json({ error: "Not found" }, { status: 404 });
  // Progress is recorded by the person taking the course, nobody else --
  // otherwise any member could complete a colleague's training for them.
  if (existing.userId !== ctx.userId) {
    return Response.json(
      { error: "Only the enrolled user can record progress" },
      { status: 403 },
    );
  }

  const [lesson] = await db
    .select()
    .from(academyLesson)
    .where(
      and(
        eq(academyLesson.id, body.lessonId),
        eq(academyLesson.orgId, ctx.orgId),
      ),
    );
  if (!lesson || lesson.courseId !== existing.courseId || !lesson.isActive) {
    return Response.json(
      {
        error: "The lesson is not part of this course",
        detailCode: "lesson_not_in_course",
      },
      { status: 422 },
    );
  }

  if (lessonHasQuiz(lesson)) {
    const [passed] = await db
      .select({ id: academyQuizAttempt.id })
      .from(academyQuizAttempt)
      .where(
        and(
          eq(academyQuizAttempt.enrollmentId, existing.id),
          eq(academyQuizAttempt.lessonId, lesson.id),
          eq(academyQuizAttempt.orgId, ctx.orgId),
          eq(academyQuizAttempt.passed, true),
        ),
      );
    if (!passed) {
      return Response.json(
        {
          error: "The quiz of this lesson has not been passed yet",
          detailCode: "quiz_not_passed",
        },
        { status: 422 },
      );
    }
  }

  const result = await withAuditContext(ctx, (tx) =>
    refreshEnrollment(tx, existing.id, ctx.orgId, lesson.id),
  );
  if (!result) return Response.json({ error: "Not found" }, { status: 404 });

  return Response.json({ data: result });
});
