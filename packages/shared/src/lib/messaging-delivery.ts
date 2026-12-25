// [OP-470] Delivery of one message to a messaging integration (Slack,
// Microsoft Teams or a generic webhook).
//
// Server only: it goes through `safeFetch`, so a URL that is, or resolves to,
// a private, loopback or link-local address is refused before a connection
// is made, and redirects are not followed (a webhook that redirects is
// misconfigured, and following a POST across hosts would hand the body to a
// host nobody configured). One request, a hard timeout, and the outcome as
// data — callers record it on the integration (`last_sent_at`,
// `error_count`).

import { buildMessagingPayload } from "../schemas/admin-workflows";
import { safeFetch, SsrfBlockedError } from "./url-safety-server";

interface MessagingDeliveryResult {
  ok: boolean;
  httpStatus: number | null;
  responseTimeMs: number;
  error: string | null;
}

const TIMEOUT_MS = 8_000;

export async function deliverMessagingMessage(
  target: { provider: string; webhookUrl: string },
  message: { title: string; text: string; event: string },
  fetchImpl: typeof safeFetch = safeFetch,
): Promise<MessagingDeliveryResult> {
  const started = Date.now();
  try {
    const res = await fetchImpl(target.webhookUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": "ARCTOS-Messaging/1.0",
      },
      body: buildMessagingPayload(target.provider, message),
      maxRedirects: 0,
      timeoutMs: TIMEOUT_MS,
      purpose: "messaging integrations",
    });
    const responseTimeMs = Date.now() - started;
    const detail = res.ok
      ? null
      : (await res.text().catch(() => "")).slice(0, 300);
    if (res.ok) await res.body?.cancel().catch(() => undefined);
    return {
      ok: res.ok,
      httpStatus: res.status,
      responseTimeMs,
      error: res.ok ? null : `HTTP ${res.status}${detail ? `: ${detail}` : ""}`,
    };
  } catch (err) {
    const responseTimeMs = Date.now() - started;
    let error: string;
    if (err instanceof SsrfBlockedError) error = err.message;
    else if (err instanceof Error && err.name === "TimeoutError") {
      error = `No answer within ${TIMEOUT_MS / 1000} s`;
    } else error = err instanceof Error ? err.message : String(err);
    return { ok: false, httpStatus: null, responseTimeMs, error };
  }
}
