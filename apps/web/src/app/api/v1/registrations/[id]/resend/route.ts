import { z } from "zod";
import { listRegistrations } from "@grc/auth";
import { negotiateLocale } from "@grc/shared/locales";
import { sendAccountMail } from "@/lib/account-mail";
import { withErrorHandler } from "@/lib/api-wrapper";
import {
  auditRegistration,
  problem,
  requireRegistrationReviewer,
} from "@/lib/registration-admin";

const paramsSchema = z.object({ id: z.string().uuid() });

// POST /api/v1/registrations/:id/resend: the remedy when approval succeeded
// but its mail did not. A fresh password_set token for an existing account.
export const POST = withErrorHandler(async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await requireRegistrationReviewer();
  if (ctx instanceof Response) return ctx;

  const { id } = paramsSchema.parse(await params);
  const row = (await listRegistrations("approved")).find((r) => r.id === id);
  if (!row || !row.userId) {
    return problem(
      409,
      "registration-not-approved",
      "Nothing to resend",
      "A credential link exists only for an approved registration.",
    );
  }

  const queued = await sendAccountMail({
    purpose: "password_set",
    templateKey: "account_registration_approved",
    email: row.email,
    // [OP-326] The applicant's language from the request row. Same rule as
    // `approve`: the reviewer pressing the button is not the recipient.
    locale: negotiateLocale(row.locale),
    userId: row.userId,
    path: "set-password",
  });
  // The caller is an authenticated owner, so there is no enumeration concern:
  // report a refused token instead of a 204 that claims a mail went out.
  if (!queued) {
    return problem(
      429,
      "registration-resend-refused",
      "The link could not be issued",
      "Too many credential links were requested for this address recently. " +
        "Try again later.",
    );
  }

  await auditRegistration(
    ctx,
    id,
    "update",
    { registrationId: id, userId: row.userId },
    "registration_resend",
  );

  return new Response(null, { status: 204 });
});
