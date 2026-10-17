import { z } from "zod";
import { createRegistrationRequest } from "@grc/auth";
import { equaliseTiming } from "@grc/auth/providers";
import { sendAccountMail } from "@/lib/account-mail";
import { withErrorHandler } from "@/lib/api-wrapper";
import { readRequestLocale } from "@/lib/request-locale";

// 255 matches the column width: an over-long address is rejected here rather
// than silently shortened by the accessor.
const bodySchema = z.object({
  email: z.string().email().max(255),
  fullName: z.string().trim().min(1).max(200),
  company: z.string().trim().min(1).max(200),
  note: z.string().trim().max(2000).optional(),
});

// Covered by LIMITS.AUTH (10/60s per IP, fail-closed) because
// rate-limit.ts maps the prefix /api/v1/auth/ to the `auth` policy. That is
// why this route lives here and not at /api/v1/register.
//
// ONE RESPONSE, ALWAYS - the same rule as /forgot-password. Every outcome
// (created, address already has an account, request already open, mail cap
// reached) returns this object with this status, so the endpoint cannot be
// used to discover which addresses are known. A malformed body is a syntax
// error rather than an outcome and is rejected before any lookup.
//
// No GET handler, deliberately: a link prefetch must not create a request.
const ACCEPTED = { data: { accepted: true } } as const;

export const POST = withErrorHandler(async function POST(req: Request) {
  const body = bodySchema.parse(await req.json());

  // Paid on every path, for the reason spelled out in
  // forgot-password/route.ts: a one-sided equaliser replaces a small "known is
  // slower" signal with a large "known is faster" one.
  await equaliseTiming("not-a-real-password");

  // [OP-326] Read ONCE and used twice: the request row keeps it so that
  // approve and resend can write to this person in their own language, and
  // the verification mail below goes out in the same one. Reading it twice
  // would be two chances to disagree, which is the defect this closes.
  const locale = await readRequestLocale();

  const requestId = await createRegistrationRequest({
    email: body.email,
    fullName: body.fullName,
    company: body.company,
    note: body.note ?? null,
    locale,
  });

  if (requestId) {
    // The boolean is dropped on purpose: whether the per-address cap refused a
    // token must not reach the response.
    await sendAccountMail({
      purpose: "email_verify",
      templateKey: "account_verify_email",
      email: body.email,
      // [OP-326] Was a hardcoded "en" while the form this was submitted from
      // rendered in the visitor's own language. The applicant is the
      // recipient here, so their own request is the right source; see
      // `readRequestLocale`.
      locale,
      path: "verify-email",
    });
  }

  return Response.json(ACCEPTED, { status: 202 });
});
