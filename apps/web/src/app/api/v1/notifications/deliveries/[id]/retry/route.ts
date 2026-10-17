import { z } from "zod";
import { db, emailDelivery } from "@grc/db";
import { and, eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/notifications/deliveries/:id/retry — requeue a failed/skipped
// delivery for another attempt (OP-281).
//
// `attemptCount` is deliberately left untouched: retrying is not the same as
// the row never having failed, and the history should say so. `failureReason`
// is cleared because migration 0481's `email_delivery_reason_ck` requires
// `(status IN ('skipped','failed')) = (failure_reason IS NOT NULL)` — a row
// going back to 'queued' while still carrying a reason violates that CHECK.
// The lease fields are cleared too, in case the row was mid-lease when an
// operator decided to force a retry.

const paramsSchema = z.object({ id: z.string().uuid() });

export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const parsedParams = paramsSchema.safeParse(await params);
  if (!parsedParams.success) {
    return Response.json(
      {
        error: "Invalid path parameter",
        details: parsedParams.error.flatten(),
      },
      { status: 400 },
    );
  }
  const { id } = parsedParams.data;

  const [updated] = await db
    .update(emailDelivery)
    .set({
      status: "queued",
      nextAttemptAt: new Date(),
      failureReason: null,
      lockedAt: null,
      lockedBy: null,
      updatedAt: new Date(),
      // attemptCount deliberately preserved: the history stays honest.
    })
    .where(and(eq(emailDelivery.id, id), eq(emailDelivery.orgId, ctx.orgId)))
    .returning();

  if (!updated) {
    return Response.json({ error: "Delivery not found" }, { status: 404 });
  }

  return Response.json({ data: updated });
});
