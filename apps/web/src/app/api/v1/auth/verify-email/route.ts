import { z } from "zod";
import {
  enqueueAccountMail,
  hashAccountToken,
  verifyRegistration,
} from "@grc/auth";
import { withErrorHandler } from "@/lib/api-wrapper";
import { readRequestLocale } from "@/lib/request-locale";

const bodySchema = z.object({ token: z.string().min(16).max(256) });

// POST, not GET: a mail client prefetching the link must not consume the
// token. The page at /verify-email/[token] posts it.
//
// 410 rather than 404 for a spent token: the token existed and is gone, which
// is what the page needs to tell the visitor. There is nothing to protect
// here - holding the token is the only way to reach this route at all.
export const POST = withErrorHandler(async function POST(req: Request) {
  const body = bodySchema.parse(await req.json());

  const verified = await verifyRegistration(hashAccountToken(body.token));
  if (!verified) {
    return Response.json(
      {
        type: "https://arctos.charliehund.de/errors/verification-token-spent",
        title: "This verification link is no longer valid",
        status: 410,
        detail:
          "The link was already used or has expired. Register again to " +
          "receive a new one.",
      },
      { status: 410, headers: { "content-type": "application/problem+json" } },
    );
  }

  // No link in this mail, so it does not go through sendAccountMail, which
  // always issues a token. The request id is the idempotency key: verifying
  // twice cannot reach here twice, but a retry of the same verification must
  // not queue a second mail.
  await enqueueAccountMail({
    templateKey: "account_pending_approval",
    to: verified.email,
    // [OP-326] Was a hardcoded "en". The visitor clicking the link is the
    // recipient of this notice, so their cookie answers it; see
    // `readRequestLocale`.
    locale: await readRequestLocale(),
    idempotencyKey: `reg:pending:${verified.requestId}`,
    data: { bodyKey: "account_pending_approval", bodyParams: {} },
  });

  return new Response(null, { status: 204 });
});
