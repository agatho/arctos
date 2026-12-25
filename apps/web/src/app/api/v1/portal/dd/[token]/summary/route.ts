import {
  db,
  ddEvidence,
  ddResponse,
  organization,
  questionnaireQuestion,
  questionnaireSection,
  questionnaireTemplate,
  runWithRequestContext,
  user,
  vendor,
} from "@grc/db";
import { count, eq } from "drizzle-orm";
import { validateDdToken } from "@/lib/portal-auth";
import { withErrorHandler } from "@/lib/api-wrapper";

interface RouteParams {
  params: Promise<{ token: string }>;
}

// GET /api/v1/portal/dd/:token/summary — Completion summary for the supplier
//
// [OP-475] The completion page read `GET /portal/dd/:token`, which answers 403
// for a submitted session (by design: it serves the editable questionnaire),
// and expected a `data` object that route never returned — so the summary
// card never appeared. This read-only route serves exactly that card, for
// the submitted session (validateDdToken with allowSubmitted). Contact is
// the person who sent the invitation.
//
// [OP-491] The card's `supplierName` was the invited contact person, and the
// completion page printed it as the vendor. It is replaced by `vendorName`
// (the vendor record) and `contactName` (the invited contact).
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: RouteParams,
) {
  const { token } = await params;
  const result = await validateDdToken(token, req, { allowSubmitted: true });
  if (result instanceof Response) return result;

  return runWithRequestContext(
    { orgId: result.orgId, userId: "" },
    async () => {
      const session = result.session;

      const [template] = await db
        .select({ name: questionnaireTemplate.name })
        .from(questionnaireTemplate)
        .where(eq(questionnaireTemplate.id, session.templateId));

      const [org] = await db
        .select({ name: organization.name })
        .from(organization)
        .where(eq(organization.id, session.orgId));

      const [vendorRow] = await db
        .select({ name: vendor.name })
        .from(vendor)
        .where(eq(vendor.id, session.vendorId));

      const [sections] = await db
        .select({ value: count() })
        .from(questionnaireSection)
        .where(eq(questionnaireSection.templateId, session.templateId));

      const [questions] = await db
        .select({ value: count() })
        .from(questionnaireQuestion)
        .innerJoin(
          questionnaireSection,
          eq(questionnaireQuestion.sectionId, questionnaireSection.id),
        )
        .where(eq(questionnaireSection.templateId, session.templateId));

      const [answered] = await db
        .select({ value: count() })
        .from(ddResponse)
        .where(eq(ddResponse.sessionId, session.id));

      const [evidence] = await db
        .select({ value: count() })
        .from(ddEvidence)
        .where(eq(ddEvidence.sessionId, session.id));

      let contactEmail = "";
      if (session.createdBy) {
        const [inviter] = await db
          .select({ email: user.email })
          .from(user)
          .where(eq(user.id, session.createdBy));
        contactEmail = inviter?.email ?? "";
      }

      return Response.json({
        data: {
          status: session.status,
          vendorName: vendorRow?.name ?? "",
          contactName: session.supplierName ?? "",
          templateName: template?.name ?? "",
          orgName: org?.name ?? "",
          submittedAt: session.submittedAt,
          sectionCount: Number(sections?.value ?? 0),
          totalQuestions: Number(questions?.value ?? 0),
          answeredQuestions: Number(answered?.value ?? 0),
          evidenceCount: Number(evidence?.value ?? 0),
          contactEmail,
        },
      });
    },
  );
});
