import { z } from "zod";
import { approveRegistration } from "@grc/auth";
import { negotiateLocale } from "@grc/shared/locales";
import { seedDefaultTemplates, seedDefaultThreatFeeds } from "@grc/reporting";
import { sendAccountMail } from "@/lib/account-mail";
import { withAuditContext } from "@/lib/api";
import { log } from "@/lib/logger";
import { withErrorHandler } from "@/lib/api-wrapper";
import {
  auditRegistration,
  problem,
  requireRegistrationReviewer,
} from "@/lib/registration-admin";

const paramsSchema = z.object({ id: z.string().guid() });

// POST /api/v1/registrations/:id/approve
export const POST = withErrorHandler(async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await requireRegistrationReviewer();
  if (ctx instanceof Response) return ctx;

  const { id } = paramsSchema.parse(await params);

  // One SQL function: organisation, user, admin role and module config, or
  // nothing. NULL means the request was not 'verified'. A THROW means the actor
  // is no longer an active platform administrator (revoked between the check
  // above and this call). It is deliberately not caught: withErrorHandler turns
  // it into a 500, so it stays distinguishable from the 409 below.
  const approved = await approveRegistration(id, ctx.userId);
  if (!approved) {
    return problem(
      409,
      "registration-not-verified",
      "This registration cannot be approved",
      "Only a verified registration can be approved. This one has " +
        "already been decided, or its address was never confirmed.",
    );
  }

  await auditRegistration(ctx, id, "approve", {
    registrationId: id,
    createdUserId: approved.userId,
    createdOrgId: approved.orgId,
  });

  // [OP-349] The default report templates and threat feeds, under the NEW
  // organization's context (the RLS insert policies of report_template and
  // threat_feed_source accept only rows of the current org). The SQL
  // function above cannot install them: they are defined in TypeScript. Like
  // the mail below, a failure here does not undo the approval; it is logged
  // and reported in the response.
  let defaultsInstalled = true;
  try {
    await withAuditContext({ ...ctx, orgId: approved.orgId }, async (tx) => {
      await seedDefaultTemplates(approved.orgId, tx);
      await seedDefaultThreatFeeds(approved.orgId, tx);
    });
  } catch (err) {
    defaultsInstalled = false;
    log.error("[registrations/approve] default templates and feeds failed", {
      err,
      orgId: approved.orgId,
    });
  }

  // The approval has already happened. If the mail does not go out, the
  // account still exists and the owner can resend.
  const mailQueued = await sendAccountMail({
    purpose: "password_set",
    templateKey: "account_registration_approved",
    email: approved.email,
    // [OP-326] The APPLICANT's language, taken from the request row, not the
    // reviewer's cookie. A reviewer acting on someone else's behalf has no
    // claim to decide what language that person reads -- using the cookie
    // here would rebuild OP-224 ("the text is fixed when it is written, the
    // recipient is only known when it is read"). `negotiateLocale` because
    // the column is a tag and this parameter is a locale we ship: a row
    // written as `de-AT`, or before a language was removed, still resolves.
    locale: negotiateLocale(approved.locale),
    userId: approved.userId,
    path: "set-password",
  });

  return Response.json(
    {
      data: {
        userId: approved.userId,
        orgId: approved.orgId,
        mailQueued,
        defaultsInstalled,
      },
    },
    { status: 201 },
  );
});
