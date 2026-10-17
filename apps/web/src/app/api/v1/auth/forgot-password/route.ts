import { z } from "zod";
import { lookupUserForReset } from "@grc/auth";
import { equaliseTiming } from "@grc/auth/providers";
import { sendAccountMail } from "@/lib/account-mail";
import { withErrorHandler } from "@/lib/api-wrapper";

const bodySchema = z.object({ email: z.string().email().max(320) });

// Covered by LIMITS.AUTH (10/60s per IP, fail-closed) via policyForPath,
// plus the three-live-token cap per address inside
// auth_issue_account_token. The IP limit alone cannot bound how many mails
// one address receives, because rate-limit.ts is per container.
//
// ONE RESPONSE, ALWAYS. Every outcome below (no account, inactive account,
// SSO-only account, mail cap reached, mail queued) returns this same object
// with the same status, so the endpoint cannot be used to discover which
// addresses have accounts. A malformed body is a syntax error, not an
// outcome, and is rejected before any lookup.
//
// There is deliberately NO GET handler; nothing here may be triggered by a
// link prefetch.
const ACCEPTED = { data: { accepted: true } } as const;

export const POST = withErrorHandler(async function POST(req: Request) {
  const body = bodySchema.parse(await req.json());

  // Spec §7.2, and it must run on EVERY path, which is the whole mechanism.
  //
  // The first attempt put this call in an `else`, so it ran only when nothing
  // was sent. Measured: a bcrypt compare at this project's cost factor is
  // ~226 ms, while `auth_issue_account_token` plus
  // `auth_enqueue_account_mail` together are ~5 ms. That did not close the
  // ~5 ms "a known address is slower" signal — it replaced it with a ~226 ms
  // "a known address is much FASTER" one, about forty-five times larger and
  // pointing the other way. A one-sided equaliser is not an equaliser.
  //
  // Paying it unconditionally makes the two paths ~226 ms and ~231 ms, so the
  // remaining difference is the real database work: a low single-digit
  // percentage of the total rather than the whole of it. Closing it entirely
  // would mean issuing a token and queueing a mail for addresses that have no
  // account, trading a timing signal for real garbage rows.
  await equaliseTiming("not-a-real-password");

  const candidate = await lookupUserForReset(body.email);

  // checkSsoEnforcement refuses a local password for a non-admin in an
  // SSO-enforced org, so a credential minted here would be rejected at login
  // and the reset would read as broken. Saying so would be the very
  // disclosure this endpoint avoids, hence the identical answer.
  if (
    candidate &&
    candidate.isActive &&
    (!candidate.ssoEnforced || candidate.isAdmin)
  ) {
    // The boolean (false = per-address cap refused a token, or the address is
    // suppressed) is dropped on purpose: it must not reach the response.
    await sendAccountMail({
      purpose: "password_reset",
      templateKey: "account_password_reset",
      email: candidate.email,
      locale: candidate.language === "en" ? "en" : "de",
      userId: candidate.id,
      path: "reset-password",
    });
  }

  return Response.json(ACCEPTED, { status: 202 });
});
