import { db, ddSession, organization, vendor } from "@grc/db";
import { generateDdToken } from "@grc/shared";
import { LOCALE_INTL_TAGS, resolveTimeZone } from "@grc/shared/locales";
import { requireModule } from "@grc/auth";
import { hashOpaqueToken } from "@grc/auth/anonymous-token";
import { enqueueEmail, MAIL_PRIORITY } from "@grc/mail";
import { and, eq, inArray } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { getBaseUrl } from "@/lib/base-url";
import { withErrorHandler } from "@/lib/api-wrapper";

interface RouteParams {
  params: Promise<{ id: string }>;
}

const OPEN = ["invited", "in_progress"] as const;

// POST /api/v1/dd-sessions/:id/reissue-link — New portal link for an open
// questionnaire.
//
// [OP-507] The portal token is stored only as its hash (OP-348), so a link
// that is lost — a mail the guard refused, a supplier who deleted it, a
// clarification whose notice was closed — cannot be shown again. The only way
// out was to revoke the session and invite again, which discards every answer
// given so far. This rotates the token instead, mails the new link and
// answers it once; the old link stops working, the answers stay.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;

  const session = await db.query.ddSession.findFirst({
    where: and(eq(ddSession.id, id), eq(ddSession.orgId, ctx.orgId)),
  });
  if (!session) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  if (!(OPEN as readonly string[]).includes(session.status)) {
    return Response.json(
      {
        error: `Only an open questionnaire gets a new link (status: ${session.status})`,
        detailCode: "status_precondition",
        code: "status_precondition",
      },
      { status: 409 },
    );
  }
  const deadline = new Date(session.tokenExpiresAt);
  if (deadline.getTime() <= Date.now()) {
    return Response.json(
      {
        error: "The deadline has passed; extend it first",
        detailCode: "dd_deadline_passed",
        code: "dd_deadline_passed",
      },
      { status: 409 },
    );
  }

  const [org] = await db
    .select({ name: organization.name, timeZone: organization.timeZone })
    .from(organization)
    .where(eq(organization.id, ctx.orgId))
    .limit(1);
  const [vendorRow] = await db
    .select({ name: vendor.name })
    .from(vendor)
    .where(eq(vendor.id, session.vendorId))
    .limit(1);

  const accessToken = generateDdToken();
  const accessTokenHash = hashOpaqueToken(accessToken);
  const portalUrl = `${getBaseUrl()}/dd/${accessToken}`;
  const language = session.language === "en" ? "en" : "de";

  const result = await withAuditContext(ctx, async (tx) => {
    const [rotated] = await tx
      .update(ddSession)
      .set({
        accessToken: accessTokenHash,
        accessTokenHash,
        tokenUsedAt: null,
        updatedAt: new Date(),
      })
      .where(and(eq(ddSession.id, id), inArray(ddSession.status, [...OPEN])))
      .returning();
    if (!rotated) return null;

    const mail = await enqueueEmail({
      to: session.supplierEmail,
      templateKey: "vendor_dd_questionnaire",
      priority: MAIL_PRIORITY.operational,
      locale: language,
      orgId: ctx.orgId,
      userId: ctx.userId,
      // One mail per issued link.
      idempotencyKey: `dd-link:${id}:${accessTokenHash.slice(0, 32)}`,
      tx,
      data: {
        vendorName: vendorRow?.name ?? "",
        requestingOrgName: org?.name ?? "",
        deadline: deadline.toLocaleDateString(LOCALE_INTL_TAGS[language], {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          timeZone: resolveTimeZone(org?.timeZone),
        }),
        questionnaireUrl: portalUrl,
        contactEmail: ctx.session.user.email ?? "",
      },
    });
    return { rotated, mailStatus: mail.enqueued ? "queued" : mail.reason };
  });

  if (!result) {
    return Response.json(
      {
        error: "The questionnaire is no longer open",
        detailCode: "status_precondition",
        code: "status_precondition",
      },
      { status: 409 },
    );
  }

  // The link carries the token; the stored hash stays on the server.
  const {
    accessToken: _token,
    accessTokenHash: _hash,
    ...data
  } = result.rotated;

  return Response.json(
    { data, portalUrl, mailStatus: result.mailStatus },
    { status: 201 },
  );
});
