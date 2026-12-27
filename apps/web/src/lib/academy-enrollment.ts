// Recomputes an enrolment after a lesson was worked through or a quiz was
// passed, and issues the certificate the moment the course is complete.
// Runs inside the caller's transaction, so progress, completion and
// certificate are written together or not at all.

import {
  academyCertificate,
  academyCourse,
  academyEnrollment,
  academyLesson,
  academyQuizAttempt,
} from "@grc/db";
import { and, eq } from "drizzle-orm";
import type { DbTransaction } from "@/lib/db-types";
import { certificateFor, courseProgress } from "@/lib/academy-completion";

type Enrollment = typeof academyEnrollment.$inferSelect;

/**
 * `lessonId` is the lesson just worked through. Everything else is read
 * from the enrolment row, locked for the transaction: two requests at the
 * same time must not overwrite each other's lessons or both conclude that
 * they complete the course. Returns null when the enrolment is gone.
 */
export async function refreshEnrollment(
  tx: DbTransaction,
  enrollmentId: string,
  orgId: string,
  lessonId: string,
): Promise<Enrollment | null> {
  const [enrollment] = await tx
    .select()
    .from(academyEnrollment)
    .where(
      and(
        eq(academyEnrollment.id, enrollmentId),
        eq(academyEnrollment.orgId, orgId),
      ),
    )
    .for("update");
  if (!enrollment) return null;

  const completedLessonIds: string[] = Array.isArray(
    enrollment.completedLessons,
  )
    ? (enrollment.completedLessons as unknown[]).filter(
        (l): l is string => typeof l === "string",
      )
    : [];
  if (!completedLessonIds.includes(lessonId)) completedLessonIds.push(lessonId);

  const lessons = await tx
    .select({
      id: academyLesson.id,
      isActive: academyLesson.isActive,
      quizQuestionsJson: academyLesson.quizQuestionsJson,
    })
    .from(academyLesson)
    .where(
      and(
        eq(academyLesson.courseId, enrollment.courseId),
        eq(academyLesson.orgId, enrollment.orgId),
      ),
    );
  const passed = await tx
    .select({ lessonId: academyQuizAttempt.lessonId })
    .from(academyQuizAttempt)
    .where(
      and(
        eq(academyQuizAttempt.enrollmentId, enrollment.id),
        eq(academyQuizAttempt.orgId, enrollment.orgId),
        eq(academyQuizAttempt.passed, true),
      ),
    );

  const { progressPct, completed } = courseProgress(
    lessons,
    completedLessonIds,
    passed.map((p) => p.lessonId),
  );

  // A completed enrolment stays completed: its certificate is issued, and a
  // lesson added to the course later does not take it back.
  const alreadyCompleted = enrollment.status === "completed";
  const now = new Date();
  const completesNow = completed && !alreadyCompleted;

  let expiresAt = enrollment.expiresAt;
  if (completesNow) {
    const [course] = await tx
      .select({ validityDays: academyCourse.validityDays })
      .from(academyCourse)
      .where(
        and(
          eq(academyCourse.id, enrollment.courseId),
          eq(academyCourse.orgId, enrollment.orgId),
        ),
      );
    const certificate = certificateFor({
      enrollmentId: enrollment.id,
      userId: enrollment.userId,
      courseId: enrollment.courseId,
      validityDays: course?.validityDays ?? null,
      issuedAt: now,
    });
    // One certificate per enrolment, whatever the year in its number.
    const [issued] = await tx
      .select({ id: academyCertificate.id })
      .from(academyCertificate)
      .where(
        and(
          eq(academyCertificate.enrollmentId, enrollment.id),
          eq(academyCertificate.orgId, enrollment.orgId),
        ),
      );
    if (!issued) {
      expiresAt = certificate.expiresAt;
      await tx
        .insert(academyCertificate)
        .values({
          orgId: enrollment.orgId,
          enrollmentId: enrollment.id,
          userId: enrollment.userId,
          courseId: enrollment.courseId,
          certificateNumber: certificate.certificateNumber,
          verificationHash: certificate.verificationHash,
          issuedAt: certificate.issuedAt,
          expiresAt: certificate.expiresAt,
        })
        .onConflictDoNothing({ target: academyCertificate.certificateNumber });
    }
  }

  const [updated] = await tx
    .update(academyEnrollment)
    .set({
      progressPct: alreadyCompleted ? 100 : progressPct,
      completedLessons: completedLessonIds,
      lastLessonId: lessonId,
      status: alreadyCompleted || completed ? "completed" : "in_progress",
      startedAt: enrollment.startedAt ?? now,
      completedAt: completesNow ? now : enrollment.completedAt,
      expiresAt,
      updatedAt: now,
    })
    .where(
      and(
        eq(academyEnrollment.id, enrollment.id),
        eq(academyEnrollment.orgId, enrollment.orgId),
      ),
    )
    .returning();
  return updated;
}
