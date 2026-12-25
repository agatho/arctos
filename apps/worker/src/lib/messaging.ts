// [OP-470] Post an event to the organisation's messaging integrations
// (Slack, Microsoft Teams, generic webhooks) that subscribe to it.
//
// The webhook URL is stored sealed (`sealSecret`); it is opened here, used
// for exactly one request through the SSRF guard, and never logged. Each
// delivery is recorded on the integration: success sets `last_sent_at` and
// clears `error_count`, failure increments it. A failed delivery does not
// fail the job that triggered it — the integration's error count is where an
// admin sees it.

import { messagingIntegration } from "@grc/db";
import { openSecret, type MessagingEventType } from "@grc/shared";
import { deliverMessagingMessage } from "@grc/shared/lib/messaging-delivery";
import { and, eq, sql } from "drizzle-orm";
import { withOrgContext } from "./org-context";
import { reportJobError } from "./job-runtime";

interface MessagingPostResult {
  sent: number;
  failed: number;
}

export async function postMessagingEvent(
  orgId: string,
  event: MessagingEventType,
  message: { title: string; text: string },
  options: { job: string; provider?: string },
): Promise<MessagingPostResult> {
  const integrations = await withOrgContext(orgId, (tx) =>
    tx
      .select()
      .from(messagingIntegration)
      .where(
        and(
          eq(messagingIntegration.orgId, orgId),
          eq(messagingIntegration.isActive, true),
          sql`${event} = ANY(${messagingIntegration.eventTypes})`,
          options.provider
            ? eq(messagingIntegration.provider, options.provider)
            : undefined,
        ),
      ),
  );

  const result: MessagingPostResult = { sent: 0, failed: 0 };
  for (const integration of integrations) {
    let webhookUrl: string | null = null;
    try {
      webhookUrl = openSecret(integration.webhookUrl)?.plaintext ?? null;
    } catch (err) {
      reportJobError(
        { job: options.job, scope: `messaging ${integration.id}` },
        err,
      );
    }
    const delivery = webhookUrl
      ? await deliverMessagingMessage(
          { provider: integration.provider, webhookUrl },
          { ...message, event },
        )
      : { ok: false, error: "webhook URL unreadable" };
    if (delivery.ok) result.sent += 1;
    else {
      result.failed += 1;
      reportJobError(
        { job: options.job, scope: `messaging ${integration.id}` },
        new Error(delivery.error ?? "delivery failed"),
      );
    }
    await withOrgContext(orgId, (tx) =>
      tx
        .update(messagingIntegration)
        .set(
          delivery.ok
            ? { lastSentAt: new Date(), errorCount: 0 }
            : {
                errorCount: sql`coalesce(${messagingIntegration.errorCount}, 0) + 1`,
              },
        )
        .where(eq(messagingIntegration.id, integration.id)),
    );
  }
  return result;
}
