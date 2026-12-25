import { db, messagingIntegration } from "@grc/db";
import { createMessagingIntegrationSchema, sealSecret } from "@grc/shared";
import { and, count, desc, eq } from "drizzle-orm";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
} from "@/lib/api";
import { at, readJsonBody } from "@/lib/admin-workflows";
import { toMessagingDto } from "@/lib/messaging";
import { problem } from "@/lib/api-errors";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] Messaging integrations — Slack, Microsoft Teams and generic
// webhooks the worker posts reminder, escalation and data-quality events to.
// The webhook URL is sealed at rest and never returned in plain text.

// GET /api/v1/messaging/integrations
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset } = paginate(req);
  const where = eq(messagingIntegration.orgId, ctx.orgId);
  const [rows, [{ value: total }]] = await Promise.all([
    db
      .select()
      .from(messagingIntegration)
      .where(where)
      .orderBy(desc(messagingIntegration.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(messagingIntegration).where(where),
  ]);
  return paginatedResponse(rows.map(toMessagingDto), total, page, limit);
});

// POST /api/v1/messaging/integrations
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const body = createMessagingIntegrationSchema.parse(await readJsonBody(req));
  const [clash] = await db
    .select({ id: messagingIntegration.id })
    .from(messagingIntegration)
    .where(
      and(
        eq(messagingIntegration.orgId, ctx.orgId),
        eq(messagingIntegration.provider, body.provider),
        eq(messagingIntegration.name, body.name),
      ),
    );
  if (clash) {
    return problem.conflict({
      ...at(req),
      detail: `A ${body.provider} integration named "${body.name}" already exists`,
    });
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(messagingIntegration)
      .values({
        orgId: ctx.orgId,
        provider: body.provider,
        name: body.name,
        webhookUrl: sealSecret(body.webhookUrl),
        channelId: body.channel || null,
        eventTypes: body.eventTypes,
        isActive: body.isActive,
        errorCount: 0,
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });
  if (!created) {
    return problem.internal({
      ...at(req),
      detail: "The integration was not stored",
    });
  }
  return Response.json({ data: toMessagingDto(created) }, { status: 201 });
});
