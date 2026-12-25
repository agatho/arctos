import { db, ddSession, questionnaireTemplate } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, desc, eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see the other vendor routes).
import { withErrorHandler } from "@/lib/api-wrapper";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// GET /api/v1/vendors/:id/dd-sessions — the vendor's questionnaire sessions
//
// [OP-484] The vendor page had no way to show a supplier questionnaire: it
// listed the legacy due-diligence records only, so a session's progress,
// score and results page were reachable by URL alone. Newest first; the
// token columns are never part of the answer.
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id: vendorId } = await params;

  const rows = await db
    .select({
      id: ddSession.id,
      dueDiligenceId: ddSession.dueDiligenceId,
      templateId: ddSession.templateId,
      templateName: questionnaireTemplate.name,
      templateVersion: ddSession.templateVersion,
      status: ddSession.status,
      language: ddSession.language,
      progressPercent: ddSession.progressPercent,
      totalScore: ddSession.totalScore,
      maxPossibleScore: ddSession.maxPossibleScore,
      supplierEmail: ddSession.supplierEmail,
      supplierName: ddSession.supplierName,
      invitedAt: ddSession.invitedAt,
      tokenExpiresAt: ddSession.tokenExpiresAt,
      submittedAt: ddSession.submittedAt,
      acceptedAt: ddSession.acceptedAt,
      lastReminderAt: ddSession.lastReminderAt,
    })
    .from(ddSession)
    .innerJoin(
      questionnaireTemplate,
      eq(questionnaireTemplate.id, ddSession.templateId),
    )
    .where(
      and(eq(ddSession.vendorId, vendorId), eq(ddSession.orgId, ctx.orgId)),
    )
    .orderBy(desc(ddSession.invitedAt));

  return Response.json({ data: rows });
});
