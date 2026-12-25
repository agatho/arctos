import {
  db,
  vendor,
  organization,
  questionnaireTemplate,
  vendorDueDiligence,
  ddSession,
} from "@grc/db";
import { inviteVendorSchema } from "@grc/shared";
import { generateDdToken } from "@grc/shared";
import { LOCALE_INTL_TAGS, resolveTimeZone } from "@grc/shared/locales";
import { requireModule } from "@grc/auth";
import { hashOpaqueToken } from "@grc/auth/anonymous-token";
import { enqueueEmail, MAIL_PRIORITY } from "@grc/mail";
import { eq, and, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { getBaseUrl } from "@/lib/base-url";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// POST /api/v1/vendors/:id/dd/invite — Invite vendor to DD questionnaire
//
// [OP-484] Nothing in the product called this route and nothing told the
// supplier: the vendor page posted an empty body to the legacy
// /vendors/:id/due-diligence, whose link pointed at an API, and this route
// sent no mail. It now queues the invitation (template
// vendor_dd_questionnaire) on the same transaction, builds the link from the
// deployment's public URL (it fell back to http://localhost:3000 on every
// tenant, which sets AUTH_URL, not PORTAL_BASE_URL or NEXTAUTH_URL), and
// stores the token only as its hash: the portal resolves links by the hash
// (OP-348), so the plaintext was never needed — and the legacy GET handed it
// to every member of the organisation.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id: vendorId } = await params;

  const body = inviteVendorSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const deadline = new Date(body.data.deadline);
  if (deadline.getTime() <= Date.now()) {
    return Response.json(
      { error: "The deadline must lie in the future" },
      { status: 422 },
    );
  }

  // Verify vendor belongs to org
  const existingVendor = await db.query.vendor.findFirst({
    where: and(
      eq(vendor.id, vendorId),
      eq(vendor.orgId, ctx.orgId),
      isNull(vendor.deletedAt),
    ),
  });

  if (!existingVendor) {
    return Response.json({ error: "Vendor not found" }, { status: 404 });
  }

  // Verify template is published
  const template = await db.query.questionnaireTemplate.findFirst({
    where: and(
      eq(questionnaireTemplate.id, body.data.templateId),
      eq(questionnaireTemplate.orgId, ctx.orgId),
      eq(questionnaireTemplate.status, "published"),
      isNull(questionnaireTemplate.deletedAt),
    ),
  });

  if (!template) {
    return Response.json(
      { error: "Template not found or not published" },
      { status: 400 },
    );
  }

  const [org] = await db
    .select({ name: organization.name, timeZone: organization.timeZone })
    .from(organization)
    .where(eq(organization.id, ctx.orgId))
    .limit(1);

  const accessToken = generateDdToken();
  const accessTokenHash = hashOpaqueToken(accessToken);
  const portalUrl = `${getBaseUrl()}/dd/${accessToken}`;
  const language = body.data.language;

  const result = await withAuditContext(ctx, async (tx) => {
    // Create DD record
    const [dd] = await tx
      .insert(vendorDueDiligence)
      .values({
        orgId: ctx.orgId,
        vendorId,
        status: "pending",
        questionnaireVersion: `v${template.version}`,
        sentAt: new Date(),
      })
      .returning();

    // Create session
    const [session] = await tx
      .insert(ddSession)
      .values({
        orgId: ctx.orgId,
        vendorId,
        dueDiligenceId: dd.id,
        templateId: template.id,
        templateVersion: template.version,
        // The column is NOT NULL and unique; it carries the hash as well.
        accessToken: accessTokenHash,
        // [OP-348] The portal resolves a session by this hash and by nothing
        // else (auth_resolve_dd_session_token).
        accessTokenHash,
        tokenExpiresAt: deadline,
        language,
        supplierEmail: body.data.supplierEmail,
        supplierName: body.data.supplierName,
        createdBy: ctx.userId,
      })
      .returning();

    const mail = await enqueueEmail({
      to: body.data.supplierEmail,
      templateKey: "vendor_dd_questionnaire",
      priority: MAIL_PRIORITY.operational,
      locale: language,
      orgId: ctx.orgId,
      userId: ctx.userId,
      idempotencyKey: `dd-invite:${session.id}`,
      tx,
      data: {
        vendorName: existingVendor.name,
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

    return { session, mailStatus: mail.enqueued ? "queued" : mail.reason };
  });

  // The link carries the token; the stored hash stays on the server.
  const {
    accessToken: _token,
    accessTokenHash: _hash,
    ...session
  } = result.session;

  return Response.json(
    {
      data: session,
      portalUrl,
      mailStatus: result.mailStatus,
    },
    { status: 201 },
  );
});
