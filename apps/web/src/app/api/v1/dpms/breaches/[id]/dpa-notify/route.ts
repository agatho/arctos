import { db, dataBreach, dataBreachNotification } from "@grc/db";
import {
  createDataBreachNotificationSchema,
  isValidBreachTransition,
} from "@grc/shared";
import { apiError } from "@/lib/route-responses";
import { requireModule } from "@grc/auth";
import { eq, and, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-516] The status this route moves a breach to, per recipient. The move
// has to be allowed by BREACH_STATUS_TRANSITIONS; it used to be written from
// any status (a closed breach went back to "notifying_dpa").
const STATUS_FOR_RECIPIENT: Partial<Record<string, string>> = {
  dpa: "notifying_dpa",
  individual: "notifying_individuals",
};

// POST /api/v1/dpms/breaches/:id/dpa-notify — Record DPA notification
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "dpo");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("dpms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;

  const [existing] = await db
    .select()
    .from(dataBreach)
    .where(
      and(
        eq(dataBreach.id, id),
        eq(dataBreach.orgId, ctx.orgId),
        isNull(dataBreach.deletedAt),
      ),
    );

  if (!existing) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const body = createDataBreachNotificationSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  // [OP-516] A further notification while the breach is already in the
  // target status is recorded without a status change; any other move must
  // be in the transition table.
  const targetStatus = STATUS_FOR_RECIPIENT[body.data.recipientType];
  if (
    targetStatus !== undefined &&
    existing.status !== targetStatus &&
    !isValidBreachTransition(existing.status, targetStatus)
  ) {
    return apiError(
      409,
      "breach_notification_status",
      `A ${body.data.recipientType} notification cannot be recorded while the breach is '${existing.status}'`,
      { extra: { currentStatus: existing.status, targetStatus } },
    );
  }

  const now = new Date();

  const created = await withAuditContext(ctx, async (tx) => {
    const [notif] = await tx
      .insert(dataBreachNotification)
      .values({
        orgId: ctx.orgId,
        dataBreachId: id,
        recipientType: body.data.recipientType,
        recipientEmail: body.data.recipientEmail,
        sentAt: now,
      })
      .returning();

    // Update breach dpaNotifiedAt if this is a DPA notification
    if (body.data.recipientType === "dpa") {
      await tx
        .update(dataBreach)
        .set({
          dpaNotifiedAt: now,
          status: "notifying_dpa",
          updatedAt: now,
        })
        .where(eq(dataBreach.id, id));
    } else if (body.data.recipientType === "individual") {
      await tx
        .update(dataBreach)
        .set({
          individualsNotifiedAt: now,
          status: "notifying_individuals",
          updatedAt: now,
        })
        .where(eq(dataBreach.id, id));
    }

    return notif;
  });

  return Response.json({ data: created }, { status: 201 });
});
