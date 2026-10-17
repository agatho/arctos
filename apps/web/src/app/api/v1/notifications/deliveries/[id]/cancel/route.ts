import { z } from "zod";
import { db, emailDelivery } from "@grc/db";
import { and, eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/notifications/deliveries/:id/cancel — terminate a delivery so
// the dispatcher stops retrying it (OP-281).
//
// Sets a terminal `failed` state with a reason so migration 0481's
// `email_delivery_reason_ck` is satisfied (`status IN ('skipped','failed')`
// requires `failure_reason IS NOT NULL`).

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
      status: "failed",
      failureReason: "cancelled_by_admin",
      lockedAt: null,
      lockedBy: null,
      updatedAt: new Date(),
    })
    .where(and(eq(emailDelivery.id, id), eq(emailDelivery.orgId, ctx.orgId)))
    .returning();

  if (!updated) {
    return Response.json({ error: "Delivery not found" }, { status: 404 });
  }

  return Response.json({ data: updated });
});
