import { z } from "zod";
import {
  acceptInvitation,
  consumeAccountToken,
  hashAccountToken,
  hashPassword,
} from "@grc/auth";
import { validatePassword } from "@grc/shared";
import { withErrorHandler } from "@/lib/api-wrapper";

const bodySchema = z.object({
  token: z.string().min(16).max(200),
  name: z.string().max(200).optional(),
  password: z.string().min(1).max(400),
});

// Public: the invitee has no account to log in with. Covered by LIMITS.AUTH
// (10/60s per IP, fail-closed) because the path is under /api/v1/auth/.
//
// There is deliberately NO GET handler. Mail clients and security scanners
// prefetch links; a GET that consumed the token would make every invitation
// arrive already dead.
export const POST = withErrorHandler(async function POST(req: Request) {
  const body = bodySchema.parse(await req.json());

  // Validate BEFORE consuming. The token is one-shot: rejecting a weak
  // password after burning it would strand the invitee with a dead link.
  const check = validatePassword(body.password);
  if (!check.ok) {
    return Response.json(
      { error: "Password rejected", reason: check.reason },
      { status: 422 },
    );
  }

  const token = await consumeAccountToken(
    "password_set",
    hashAccountToken(body.token),
  );
  if (!token) {
    return Response.json(
      { error: "This link is invalid, expired or already used" },
      { status: 400 },
    );
  }

  if (!token.invitationId) {
    // Project C issues password_set tokens with a user_id and no invitation;
    // until that exists, such a token cannot be redeemed here.
    return Response.json({ error: "Unsupported token" }, { status: 409 });
  }

  const result = await acceptInvitation(
    token.invitationId,
    body.name ?? "",
    await hashPassword(body.password),
  );
  if (!result) {
    return Response.json(
      { error: "This invitation is no longer valid" },
      { status: 409 },
    );
  }

  // `passwordSet` is false when the address already had a credential, which
  // `auth_accept_invitation` deliberately keeps: the invitation proves control
  // of the mailbox, not of the account. The role is granted and the invitation
  // accepted either way, but the password the invitee just typed is NOT their
  // password, and saying otherwise sends them to a login they cannot complete
  // (OP-285, migration 0489).
  return Response.json(
    { data: { ok: true, passwordSet: result.passwordSet } },
    { status: 200 },
  );
});
