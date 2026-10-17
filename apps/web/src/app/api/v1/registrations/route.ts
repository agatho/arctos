import { z } from "zod";
import { listRegistrations } from "@grc/auth";
import { registrationStatusSchema } from "@grc/shared";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireRegistrationReviewer } from "@/lib/registration-admin";

// Derived, not retyped. The five values live in `@grc/shared` — writing them
// out here again is how a filter silently stops accepting a state the
// database happily stores. `@grc/shared` rather than `@grc/auth` on purpose:
// a plain constant imported from a module that tests mock forces every one of
// those tests to re-declare the constant, which is the same duplication one
// layer down, and it is what reddened this route's suite the first time.
const querySchema = z.object({
  status: registrationStatusSchema.optional(),
});

// GET /api/v1/registrations — the review queue (platform administrators only)
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await requireRegistrationReviewer();
  if (ctx instanceof Response) return ctx;

  const query = querySchema.parse(
    Object.fromEntries(new URL(req.url).searchParams),
  );
  const rows = await listRegistrations(query.status);
  return Response.json({ data: rows });
});
