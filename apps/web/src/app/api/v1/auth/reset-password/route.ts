import { z } from "zod";
import {
  consumeAccountToken,
  hashAccountToken,
  hashPassword,
  setPassword,
} from "@grc/auth";
import { validatePassword } from "@grc/shared";
import { withErrorHandler } from "@/lib/api-wrapper";

const bodySchema = z.object({
  token: z.string().min(16).max(200),
  password: z.string().min(1).max(400),
});

// Public: the caller has no session. Covered by LIMITS.AUTH (10/60s per IP,
// fail-closed) because the path is under /api/v1/auth/.
//
// There is deliberately NO GET handler: see set-password/route.ts. A
// prefetched link must not consume the token.
export const POST = withErrorHandler(async function POST(req: Request) {
  const body = bodySchema.parse(await req.json());

  // Validate BEFORE consuming. The token is one-shot: rejecting a weak
  // password after burning it would strand the user with a dead link.
  const check = validatePassword(body.password);
  if (!check.ok) {
    return Response.json(
      { error: "Password rejected", reason: check.reason },
      { status: 422 },
    );
  }

  const token = await consumeAccountToken(
    "password_reset",
    hashAccountToken(body.token),
  );
  if (!token?.userId) {
    return Response.json(
      { error: "This link is invalid, expired or already used" },
      { status: 400 },
    );
  }

  // auth_set_password also clears the lockout counters and bumps
  // sessions_valid_from, so every existing session for this user dies.
  await setPassword(token.userId, await hashPassword(body.password));

  return Response.json({ data: { ok: true } }, { status: 200 });
});
