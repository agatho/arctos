import {
  db,
  ddClarificationRequest,
  ddEvidence,
  ddSession,
  ddResponse,
  questionnaireQuestion,
  questionnaireSection,
  runWithRequestContext,
} from "@grc/db";
import { portalSubmitSchema } from "@grc/shared";
import { and, eq, isNull, sql } from "drizzle-orm";
import { validateDdToken } from "@/lib/portal-auth";
import { withErrorHandler } from "@/lib/api-wrapper";
import {
  ddSubmissionGaps,
  toDdAnswer,
  toDdCondition,
  type DdAnswer,
} from "@/lib/portal/dd-submission-gaps";

interface RouteParams {
  params: Promise<{ token: string }>;
}

// POST /api/v1/portal/dd/:token/submit — Finalize submission
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const { token } = await params;
  const result = await validateDdToken(token, req);
  if (result instanceof Response) return result;
  // #WP3-S02-05 — everything below reads/writes FORCE-RLS tables
  // (`dd_session`, `dd_response`, `dd_evidence`, `vendor`, questionnaire
  // tables). This handler is anonymous by design, so no request context
  // existed and every query was RLS-filtered to 0 rows under `grc_app` —
  // the portal answered with an empty questionnaire instead of failing.
  // The org is now known from the resolved token, so pin it for the rest of
  // the handler; the `db` proxy routes to that connection automatically.
  return runWithRequestContext(
    { orgId: result.orgId, userId: "" },
    async () => {
      const { session } = result;

      const body = portalSubmitSchema.safeParse(await req.json());
      if (!body.success) {
        return Response.json(
          { error: "Validation failed", details: body.error.flatten() },
          { status: 422 },
        );
      }

      // [OP-485] The same rules as the portal page: questions hidden by
      // their condition count for nothing, and a yes/no question asks for
      // evidence only when answered "yes".
      const questions = await db
        .select({
          id: questionnaireQuestion.id,
          questionType: questionnaireQuestion.questionType,
          questionDe: questionnaireQuestion.questionDe,
          questionEn: questionnaireQuestion.questionEn,
          isRequired: questionnaireQuestion.isRequired,
          isEvidenceRequired: questionnaireQuestion.isEvidenceRequired,
          conditionalOn: questionnaireQuestion.conditionalOn,
        })
        .from(questionnaireQuestion)
        .innerJoin(
          questionnaireSection,
          eq(questionnaireQuestion.sectionId, questionnaireSection.id),
        )
        .where(eq(questionnaireSection.templateId, session.templateId));
      const answerRows = await db
        .select({
          questionId: ddResponse.questionId,
          answerText: ddResponse.answerText,
          answerChoice: ddResponse.answerChoice,
          answerNumber: ddResponse.answerNumber,
          answerDate: ddResponse.answerDate,
          answerBoolean: ddResponse.answerBoolean,
        })
        .from(ddResponse)
        .where(eq(ddResponse.sessionId, session.id));
      const evidenceRows = await db
        .select({ questionId: ddEvidence.questionId })
        .from(ddEvidence)
        .where(eq(ddEvidence.sessionId, session.id));

      const answers: Record<string, DdAnswer> = {};
      for (const r of answerRows) {
        answers[r.questionId] = toDdAnswer(r);
      }
      const gaps = ddSubmissionGaps(
        questions.map((q) => ({
          id: q.id,
          questionType: q.questionType,
          isRequired: q.isRequired,
          isEvidenceRequired: q.isEvidenceRequired,
          conditionalOn: toDdCondition(q.conditionalOn),
        })),
        answers,
        evidenceRows.map((e) => e.questionId),
      );
      const describe = (ids: string[]) =>
        questions
          .filter((q) => ids.includes(q.id))
          .map((q) => ({
            id: q.id,
            question_de: q.questionDe,
            question_en: q.questionEn,
          }));

      if (gaps.unanswered.length > 0) {
        return Response.json(
          {
            error: "Required questions unanswered",
            unanswered: describe(gaps.unanswered),
          },
          { status: 400 },
        );
      }
      if (gaps.missingEvidence.length > 0) {
        return Response.json(
          {
            error: "Required evidence missing",
            missing: describe(gaps.missingEvidence),
          },
          { status: 400 },
        );
      }

      // Compute total score
      const scoreResult = await db
        .select({
          total: sql<number>`COALESCE(SUM(${ddResponse.score}), 0)::int`,
        })
        .from(ddResponse)
        .where(eq(ddResponse.sessionId, session.id));

      const maxResultRows = (await db.execute(sql`
      SELECT COALESCE(SUM(q.max_score), 0)::int as total
      FROM questionnaire_question q
      INNER JOIN questionnaire_section s ON q.section_id = s.id
      WHERE s.template_id = ${session.templateId}
    `)) as unknown as Array<Record<string, unknown>>;

      const totalScore = scoreResult[0]?.total ?? 0;
      const maxPossibleScore = (maxResultRows[0]?.total as number) ?? 0;

      const submittedAt = new Date();
      await db
        .update(ddSession)
        .set({
          status: "submitted",
          submittedAt,
          tokenUsedAt: submittedAt,
          progressPercent: 100,
          totalScore,
          maxPossibleScore,
          updatedAt: new Date(),
        })
        .where(eq(ddSession.id, session.id));

      // [OP-491] A re-submission answers the reviewer's open clarification
      // request (the session was reopened by POST /dd-sessions/:id/
      // request-clarification).
      await db
        .update(ddClarificationRequest)
        .set({ resolvedAt: submittedAt, updatedAt: submittedAt })
        .where(
          and(
            eq(ddClarificationRequest.sessionId, session.id),
            isNull(ddClarificationRequest.resolvedAt),
          ),
        );

      return Response.json({
        status: "submitted",
        totalScore,
        maxPossibleScore,
        percent:
          maxPossibleScore > 0
            ? Math.round((totalScore / maxPossibleScore) * 100)
            : 0,
      });
    },
  );
});
