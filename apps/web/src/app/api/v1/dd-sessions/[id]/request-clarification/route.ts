import {
  db,
  ddClarificationRequest,
  ddSession,
  organization,
  questionnaireQuestion,
  questionnaireSection,
  questionnaireTemplate,
  vendor,
} from "@grc/db";
import { generateDdToken, requestDdClarificationSchema } from "@grc/shared";
import { LOCALE_INTL_TAGS, resolveTimeZone } from "@grc/shared/locales";
import { requireModule } from "@grc/auth";
import { hashOpaqueToken } from "@grc/auth/anonymous-token";
import { enqueueEmail, MAIL_PRIORITY } from "@grc/mail";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { getBaseUrl } from "@/lib/base-url";
import { requireUuidParam } from "@/lib/param-validation";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/** A reopened session stays open for at least this long. */
const CLARIFICATION_MIN_WINDOW_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

// POST /api/v1/dd-sessions/:id/request-clarification — Send back to supplier
//
// [OP-491] The reviewer's alternative to accepting: a submitted, not yet
// accepted questionnaire goes back to the supplier with a message and,
// optionally, the questions it concerns. 409 for any other state. In one
// audited transaction the session returns to 'in_progress' (the portal lets
// the supplier edit again; submitting sets 'submitted' and resolves the
// request), the request is recorded (dd_clarification_request, migration
// 0515) and the mail to the supplier contact is queued.
//
// The portal token is stored only as its hash (OP-348/OP-484), so the
// original link cannot be sent again: the token is rotated, the old link
// stops working, and the mail carries the new one. The deadline is the one
// given in the body, otherwise the current one, extended to at least
// CLARIFICATION_MIN_WINDOW_DAYS from now when it has passed or is close.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth("admin", "risk_manager", "vendor_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json(
      {
        error: "Validation failed",
        details: { formErrors: ["Request body is not valid JSON"] },
      },
      { status: 422 },
    );
  }
  const body = requestDdClarificationSchema.safeParse(raw);
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const now = new Date();
  if (body.data.deadline && new Date(body.data.deadline) <= now) {
    return Response.json(
      { error: "The deadline must lie in the future" },
      { status: 422 },
    );
  }

  const session = await db.query.ddSession.findFirst({
    where: and(eq(ddSession.id, id), eq(ddSession.orgId, ctx.orgId)),
  });
  if (!session) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  if (session.status !== "submitted") {
    return Response.json(
      {
        error: `Only a submitted questionnaire can be sent back (status: ${session.status})`,
        detailCode: "not_submitted",
        code: "not_submitted",
      },
      { status: 409 },
    );
  }
  if (session.acceptedAt) {
    return Response.json(
      {
        error: "The questionnaire has already been accepted",
        detailCode: "already_accepted",
        code: "already_accepted",
      },
      { status: 409 },
    );
  }

  // The flagged questions must belong to this session's questionnaire.
  const questionIds = [...new Set(body.data.questionIds)];
  if (questionIds.length > 0) {
    const known = await db
      .select({ id: questionnaireQuestion.id })
      .from(questionnaireQuestion)
      .innerJoin(
        questionnaireSection,
        eq(questionnaireQuestion.sectionId, questionnaireSection.id),
      )
      .where(
        and(
          eq(questionnaireSection.templateId, session.templateId),
          inArray(questionnaireQuestion.id, questionIds),
        ),
      );
    const knownIds = new Set(known.map((q) => q.id));
    const unknown = questionIds.filter((q) => !knownIds.has(q));
    if (unknown.length > 0) {
      return Response.json(
        {
          error: "Questions do not belong to this questionnaire",
          details: { fieldErrors: { questionIds: unknown } },
        },
        { status: 422 },
      );
    }
  }

  const minimum = new Date(
    now.getTime() + CLARIFICATION_MIN_WINDOW_DAYS * DAY_MS,
  );
  const current = new Date(session.tokenExpiresAt);
  const deadline = body.data.deadline
    ? new Date(body.data.deadline)
    : current > minimum
      ? current
      : minimum;

  const [vendorRow] = await db
    .select({ name: vendor.name })
    .from(vendor)
    .where(and(eq(vendor.id, session.vendorId), eq(vendor.orgId, ctx.orgId)));
  const [org] = await db
    .select({ name: organization.name, timeZone: organization.timeZone })
    .from(organization)
    .where(eq(organization.id, ctx.orgId));
  const [template] = await db
    .select({ name: questionnaireTemplate.name })
    .from(questionnaireTemplate)
    .where(eq(questionnaireTemplate.id, session.templateId));

  const accessToken = generateDdToken();
  const accessTokenHash = hashOpaqueToken(accessToken);
  const portalUrl = `${getBaseUrl()}/dd/${accessToken}`;
  const language = session.language === "en" ? "en" : "de";

  const result = await withAuditContext(ctx, async (tx) => {
    // Conditional on the state checked above, so a concurrent accept or a
    // second request cannot both win.
    const [reopened] = await tx
      .update(ddSession)
      .set({
        status: "in_progress",
        // The column is NOT NULL and unique; it carries the hash as well.
        accessToken: accessTokenHash,
        accessTokenHash,
        tokenExpiresAt: deadline,
        tokenUsedAt: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(ddSession.id, id),
          eq(ddSession.orgId, ctx.orgId),
          eq(ddSession.status, "submitted"),
          isNull(ddSession.acceptedAt),
        ),
      )
      .returning({
        id: ddSession.id,
        status: ddSession.status,
        tokenExpiresAt: ddSession.tokenExpiresAt,
      });
    if (!reopened) return null;

    const [request] = await tx
      .insert(ddClarificationRequest)
      .values({
        orgId: ctx.orgId,
        sessionId: id,
        message: body.data.message,
        questionIds,
        requestedBy: ctx.userId,
        requestedAt: now,
      })
      .returning();

    const mail = await enqueueEmail({
      to: session.supplierEmail,
      templateKey: "vendor_dd_clarification",
      priority: MAIL_PRIORITY.operational,
      locale: language,
      orgId: ctx.orgId,
      userId: ctx.userId,
      idempotencyKey: `dd-clarification:${request.id}`,
      tx,
      data: {
        bodyKey: "dd_clarification_requested",
        bodyParams: {
          requestingOrgName: org?.name ?? "",
          questionnaireName: template?.name ?? "",
          vendorName: vendorRow?.name ?? "",
          clarificationMessage: body.data.message,
          deadline: deadline.toLocaleDateString(LOCALE_INTL_TAGS[language], {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
            timeZone: resolveTimeZone(org?.timeZone),
          }),
          contactEmail: ctx.session.user.email ?? "",
        },
        actionUrl: portalUrl,
        recipientName: session.supplierName ?? undefined,
        orgName: org?.name ?? undefined,
      },
    });

    return {
      session: reopened,
      request,
      mailStatus: mail.enqueued ? "queued" : mail.reason,
    };
  });

  if (!result) {
    return Response.json(
      {
        error: "The questionnaire is no longer awaiting review",
        detailCode: "not_submitted",
        code: "not_submitted",
      },
      { status: 409 },
    );
  }

  return Response.json(
    {
      data: { session: result.session, clarification: result.request },
      // The link carries the token; the stored hash stays on the server.
      portalUrl,
      mailStatus: result.mailStatus,
    },
    { status: 201 },
  );
});
