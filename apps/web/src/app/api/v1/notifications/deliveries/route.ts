import { z } from "zod";
import { db, emailDelivery } from "@grc/db";
import { and, desc, eq, count, gte, lte } from "drizzle-orm";
import { withAuth, paginate, paginatedResponse } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/notifications/deliveries — operator view of mail delivery (OP-281).
// Org-scoped by RLS, so rows with org_id IS NULL (registration mail) are
// invisible here by construction. That is intentional: a tenant admin has no
// business seeing mail addressed to someone not yet in their tenant.

const querySchema = z.object({
  status: z.enum(["queued", "sending", "sent", "skipped", "failed"]).optional(),
  priority: z.coerce.number().int().min(1).max(100).optional(),
  templateKey: z.string().max(100).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset, searchParams } = paginate(req);
  const parsed = querySchema.safeParse(Object.fromEntries(searchParams));
  if (!parsed.success) {
    return Response.json(
      { error: "Invalid query", details: parsed.error.flatten() },
      { status: 400 },
    );
  }
  const q = parsed.data;

  const conditions = [eq(emailDelivery.orgId, ctx.orgId)];
  if (q.status) conditions.push(eq(emailDelivery.status, q.status));
  if (q.priority) conditions.push(eq(emailDelivery.priority, q.priority));
  if (q.templateKey)
    conditions.push(eq(emailDelivery.templateKey, q.templateKey));
  if (q.from) conditions.push(gte(emailDelivery.createdAt, q.from));
  if (q.to) conditions.push(lte(emailDelivery.createdAt, q.to));
  const where = and(...conditions);

  const [items, [{ value: total }]] = await Promise.all([
    db
      .select({
        id: emailDelivery.id,
        createdAt: emailDelivery.createdAt,
        status: emailDelivery.status,
        priority: emailDelivery.priority,
        templateKey: emailDelivery.templateKey,
        toAddress: emailDelivery.toAddress,
        attemptCount: emailDelivery.attemptCount,
        nextAttemptAt: emailDelivery.nextAttemptAt,
        providerMessageId: emailDelivery.providerMessageId,
        failureReason: emailDelivery.failureReason,
        deliveredAt: emailDelivery.deliveredAt,
        bouncedAt: emailDelivery.bouncedAt,
      })
      .from(emailDelivery)
      .where(where)
      .orderBy(desc(emailDelivery.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(emailDelivery).where(where),
  ]);

  // template_data is deliberately NOT in this projection: it is personal data
  // and belongs behind the details drawer, not in a table (spec 4.3).
  return paginatedResponse(items, total, page, limit);
});
