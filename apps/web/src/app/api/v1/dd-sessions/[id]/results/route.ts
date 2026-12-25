import {
  db,
  ddSession,
  ddResponse,
  ddEvidence,
  ddClarificationRequest,
  questionnaireSection,
  questionnaireQuestion,
  user,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, asc, desc, inArray, isNotNull, lt, ne } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import {
  DD_RATING_THRESHOLDS,
  compareDdRuns,
  rateDdAssessment,
  scoreDdSession,
} from "@/lib/tprm/dd-scoring";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// GET /api/v1/dd-sessions/:id/results — Answers, scores, rating, comparison
//
// [OP-491] Every question of every section, with the supplier's answer, its
// score, whether evidence is linked or still missing, and whether it is a
// gap (scores below its maximum) — before, only gap questions were listed,
// so a 100 % run showed the reviewer no answers at all. Plus a server-side
// assessment rating (lib/tprm/dd-scoring.ts, documented thresholds), the
// comparison with the vendor's most recent earlier submitted run of the same
// questionnaire, and the clarification requests sent for this session.
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);

  const session = await db.query.ddSession.findFirst({
    where: and(eq(ddSession.id, id), eq(ddSession.orgId, ctx.orgId)),
  });

  if (!session) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const sections = await db
    .select()
    .from(questionnaireSection)
    .where(eq(questionnaireSection.templateId, session.templateId))
    .orderBy(asc(questionnaireSection.sortOrder));

  // #PERF-N-PLUS-1: one inArray query for all questions of the template.
  const sectionIds = sections.map((s) => s.id);
  const questions: Array<typeof questionnaireQuestion.$inferSelect> =
    sectionIds.length > 0
      ? await db
          .select()
          .from(questionnaireQuestion)
          .where(inArray(questionnaireQuestion.sectionId, sectionIds))
          .orderBy(asc(questionnaireQuestion.sortOrder))
      : [];

  const responses = await db
    .select()
    .from(ddResponse)
    .where(eq(ddResponse.sessionId, id));

  const evidence = await db
    .select()
    .from(ddEvidence)
    .where(eq(ddEvidence.sessionId, id));

  const scored = scoreDdSession({ sections, questions, responses, evidence });

  // The vendor's most recent earlier run of the same questionnaire that was
  // submitted. "Earlier" is by creation: a reopened session keeps its place.
  const [previous] = await db
    .select({ id: ddSession.id, submittedAt: ddSession.submittedAt })
    .from(ddSession)
    .where(
      and(
        eq(ddSession.orgId, ctx.orgId),
        eq(ddSession.vendorId, session.vendorId),
        eq(ddSession.templateId, session.templateId),
        eq(ddSession.status, "submitted"),
        isNotNull(ddSession.submittedAt),
        ne(ddSession.id, session.id),
        lt(ddSession.createdAt, session.createdAt),
      ),
    )
    .orderBy(desc(ddSession.createdAt))
    .limit(1);

  // Both runs are scored against the questionnaire as it stands now; the
  // comparison pairs sections by id, title or position (compareDdRuns).
  const compareWith = async (prev: {
    id: string;
    submittedAt: Date | null;
  }) => {
    const prevResponses = await db
      .select()
      .from(ddResponse)
      .where(eq(ddResponse.sessionId, prev.id));
    const prevEvidence = await db
      .select({ questionId: ddEvidence.questionId })
      .from(ddEvidence)
      .where(eq(ddEvidence.sessionId, prev.id));
    const prevScored = scoreDdSession({
      sections,
      questions,
      responses: prevResponses,
      evidence: prevEvidence,
    });
    return {
      sessionId: prev.id,
      submittedAt: prev.submittedAt,
      currentPercent: scored.percent,
      previousPercent: prevScored.percent,
      sections: compareDdRuns(scored.sections, prevScored.sections),
    };
  };
  const previousComparison = previous ? await compareWith(previous) : null;

  const clarifications = await db
    .select({
      id: ddClarificationRequest.id,
      message: ddClarificationRequest.message,
      questionIds: ddClarificationRequest.questionIds,
      requestedAt: ddClarificationRequest.requestedAt,
      requestedByName: user.name,
      resolvedAt: ddClarificationRequest.resolvedAt,
    })
    .from(ddClarificationRequest)
    .leftJoin(user, eq(ddClarificationRequest.requestedBy, user.id))
    .where(
      and(
        eq(ddClarificationRequest.sessionId, id),
        eq(ddClarificationRequest.orgId, ctx.orgId),
      ),
    )
    .orderBy(desc(ddClarificationRequest.requestedAt));

  return Response.json({
    data: {
      session: {
        id: session.id,
        vendorId: session.vendorId,
        status: session.status,
        submittedAt: session.submittedAt,
        progressPercent: session.progressPercent,
        tokenExpiresAt: session.tokenExpiresAt,
        // [OP-475] Review decision (POST /dd-sessions/:id/accept).
        acceptedAt: session.acceptedAt,
        acceptedBy: session.acceptedBy,
        acceptanceComment: session.acceptanceComment,
      },
      scoring: {
        totalScore: scored.totalScore,
        totalMaxScore: scored.totalMaxScore,
        percent: scored.percent,
      },
      assessment: {
        rating: rateDdAssessment(scored),
        gapCount: scored.gapCount,
        missingEvidenceCount: scored.missingEvidenceCount,
        thresholds: DD_RATING_THRESHOLDS,
      },
      sections: scored.sections,
      evidence: evidence.map((e) => ({
        id: e.id,
        questionId: e.questionId,
        fileName: e.fileName,
        fileSize: e.fileSize,
        fileType: e.fileType,
        virusScanStatus: e.virusScanStatus,
        uploadedAt: e.uploadedAt,
      })),
      previousComparison,
      clarifications,
    },
  });
});
