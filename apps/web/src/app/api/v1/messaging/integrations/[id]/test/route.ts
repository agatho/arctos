import { db, messagingIntegration } from "@grc/db";
import { deliverMessagingMessage } from "@grc/shared/lib/messaging-delivery";
import { and, eq, sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { at } from "@/lib/admin-workflows";
import { openWebhookUrl, toMessagingDto } from "@/lib/messaging";
import { problem } from "@/lib/api-errors";
import { requireUuidParam } from "@/lib/param-validation";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] POST /api/v1/messaging/integrations/:id/test — post one test
// message to the configured webhook and report what happened.
//
// One request to exactly the stored URL, through the SSRF guard (private,
// loopback and link-local targets refused, no redirects), with a hard
// timeout. The outcome is recorded like a real delivery: success sets
// last_sent_at and clears the error count, failure increments it.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);

  const [row] = await db
    .select()
    .from(messagingIntegration)
    .where(
      and(
        eq(messagingIntegration.id, id),
        eq(messagingIntegration.orgId, ctx.orgId),
      ),
    );
  if (!row) {
    return problem.notFound({
      ...at(req),
      detail: "Messaging integration not found",
    });
  }
  const webhookUrl = openWebhookUrl(row);
  if (!webhookUrl) {
    return problem.conflict({
      ...at(req),
      detail:
        "The stored webhook URL cannot be read (missing, or sealed under a key that is no longer configured); enter it again",
    });
  }

  const result = await deliverMessagingMessage(
    { provider: row.provider, webhookUrl },
    {
      title: "ARCTOS test message",
      text: `This is a test message for the integration "${row.name}". If you can read it, the integration is configured correctly.`,
      event: "test",
    },
  );

  const updated = await withAuditContext(
    ctx,
    async (tx) => {
      const [saved] = await tx
        .update(messagingIntegration)
        .set(
          result.ok
            ? { lastSentAt: new Date(), errorCount: 0 }
            : {
                errorCount: sql`coalesce(${messagingIntegration.errorCount}, 0) + 1`,
              },
        )
        .where(
          and(
            eq(messagingIntegration.id, id),
            eq(messagingIntegration.orgId, ctx.orgId),
          ),
        )
        .returning();
      return saved;
    },
    { actionDetail: result.ok ? "messaging_test_ok" : "messaging_test_failed" },
  );

  return Response.json({
    data: {
      success: result.ok,
      statusCode: result.httpStatus,
      responseTimeMs: result.responseTimeMs,
      error: result.error,
      integration: updated ? toMessagingDto(updated) : toMessagingDto(row),
    },
  });
});
