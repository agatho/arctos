// [OP-470] Messaging integrations: the stored webhook URL is a credential
// (Slack and Teams put the secret in the path). It is sealed at rest with
// `sealSecret` (SECRET_ENCRYPTION_KEY) and only ever leaves the server as a
// mask.

import type { messagingIntegration } from "@grc/db";
import { maskWebhookUrl, openSecret } from "@grc/shared";

type IntegrationRow = typeof messagingIntegration.$inferSelect;

/** The plain webhook URL, or null when none is stored or it cannot be opened. */
export function openWebhookUrl(row: IntegrationRow): string | null {
  try {
    return openSecret(row.webhookUrl)?.plaintext ?? null;
  } catch {
    return null;
  }
}

export function toMessagingDto(row: IntegrationRow) {
  const url = openWebhookUrl(row);
  return {
    id: row.id,
    provider: row.provider,
    name: row.name,
    channel: row.channelId ?? "",
    webhookUrlMasked: url ? maskWebhookUrl(url) : null,
    eventTypes: row.eventTypes ?? [],
    lastSentAt: row.lastSentAt,
    errorCount: row.errorCount ?? 0,
    isActive: row.isActive,
    createdAt: row.createdAt,
  };
}
