import { db, messagingIntegration } from "@grc/db";
import {
  messagingWebhookUrlProblem,
  sealSecret,
  updateMessagingIntegrationSchema,
  type MessagingProvider,
} from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { at, readJsonBody } from "@/lib/admin-workflows";
import { toMessagingDto } from "@/lib/messaging";
import { problem } from "@/lib/api-errors";
import { requireUuidParam } from "@/lib/param-validation";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] One messaging integration.

type Params = { params: Promise<{ id: string }> };

async function loadIntegration(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(messagingIntegration)
    .where(
      and(
        eq(messagingIntegration.id, id),
        eq(messagingIntegration.orgId, orgId),
      ),
    );
  return row;
}

// PATCH /api/v1/messaging/integrations/:id — a new webhookUrl replaces the
// stored one (the stored one is never sent back to be edited).
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);
  const body = updateMessagingIntegrationSchema.parse(await readJsonBody(req));

  const row = await loadIntegration(ctx.orgId, id);
  if (!row) {
    return problem.notFound({
      ...at(req),
      detail: "Messaging integration not found",
    });
  }
  if (body.webhookUrl !== undefined) {
    const urlProblem = messagingWebhookUrlProblem(
      row.provider as MessagingProvider,
      body.webhookUrl,
    );
    if (urlProblem) {
      return problem.validation({
        ...at(req),
        detail: urlProblem,
        errors: [{ path: "webhookUrl", message: urlProblem }],
      });
    }
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [saved] = await tx
      .update(messagingIntegration)
      .set({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.webhookUrl !== undefined
          ? { webhookUrl: sealSecret(body.webhookUrl), errorCount: 0 }
          : {}),
        ...(body.channel !== undefined
          ? { channelId: body.channel || null }
          : {}),
        ...(body.eventTypes !== undefined
          ? { eventTypes: body.eventTypes }
          : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
      })
      .where(
        and(
          eq(messagingIntegration.id, id),
          eq(messagingIntegration.orgId, ctx.orgId),
        ),
      )
      .returning();
    return saved;
  });
  return Response.json({ data: updated ? toMessagingDto(updated) : null });
});

// DELETE /api/v1/messaging/integrations/:id
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);

  const deleted = await withAuditContext(ctx, async (tx) =>
    tx
      .delete(messagingIntegration)
      .where(
        and(
          eq(messagingIntegration.id, id),
          eq(messagingIntegration.orgId, ctx.orgId),
        ),
      )
      .returning({ id: messagingIntegration.id }),
  );
  if (deleted.length === 0) {
    return problem.notFound({
      ...at(req),
      detail: "Messaging integration not found",
    });
  }
  return Response.json({ data: { id, deleted: true } });
});
