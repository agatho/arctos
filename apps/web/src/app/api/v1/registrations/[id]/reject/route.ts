import { z } from "zod";
import { rejectRegistration } from "@grc/auth";
import { withErrorHandler } from "@/lib/api-wrapper";
import {
  auditRegistration,
  problem,
  requireRegistrationReviewer,
} from "@/lib/registration-admin";

const paramsSchema = z.object({ id: z.string().guid() });
const bodySchema = z.object({ reason: z.string().trim().max(2000).optional() });

// POST /api/v1/registrations/:id/reject
// No mail: a rejection notice confirms to a stranger that the address was
// tried, and would turn the endpoint into a way to mail any typed address.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await requireRegistrationReviewer();
  if (ctx instanceof Response) return ctx;

  const { id } = paramsSchema.parse(await params);
  const body = bodySchema.parse(await req.json().catch(() => ({})));

  const rejected = await rejectRegistration(
    id,
    ctx.userId,
    body.reason ?? null,
  );
  if (!rejected) {
    return problem(
      409,
      "registration-decided",
      "This registration has already been decided",
      "Only an open registration can be rejected.",
    );
  }

  // The free-text reason lives on the registration row; the audit entry
  // records only that one was given, so personal data stays out of the chain.
  await auditRegistration(ctx, id, "reject", {
    registrationId: id,
    reasonGiven: Boolean(body.reason),
  });

  return new Response(null, { status: 204 });
});
