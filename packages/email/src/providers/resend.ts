import { Resend } from "resend";
import type { EmailProvider, OutboundMessage, ProviderResult } from "./types";
import { classifyResendError } from "./classify";

/**
 * The SDK reports failures as a RETURN VALUE, never as a thrown error:
 * `Client.fetchRequest` catches everything and returns `{ data: null, error }`
 * for HTTP errors AND for network faults. A `try/catch` around it is dead code.
 * This provider inspects the returned value, and keeps a catch only for faults
 * thrown before the request is made.
 */
export class ResendProvider implements EmailProvider {
  readonly name = "resend";
  private client: Resend | null = null;
  private readonly apiKey: string | undefined;

  constructor(apiKey?: string) {
    this.apiKey = apiKey ?? process.env.RESEND_API_KEY;
  }

  private get resend(): Resend {
    if (!this.client) {
      // The SDK constructor throws on an empty key. Keep construction lazy and
      // total; a missing key must surface as a classified `misconfigured`
      // result from send(), not as an exception at import time.
      this.client = new Resend(this.apiKey || "re_missing_key");
    }
    return this.client;
  }

  async send(msg: OutboundMessage): Promise<ProviderResult> {
    if (!this.apiKey) {
      return {
        ok: false,
        classification: "misconfigured",
        code: "missing_api_key",
        message: "RESEND_API_KEY is not set",
      };
    }
    try {
      const result = await this.resend.emails.send(
        {
          from: msg.from,
          to: msg.to,
          subject: msg.subject,
          html: msg.html,
          ...(msg.text ? { text: msg.text } : {}),
          ...(msg.replyTo ? { replyTo: msg.replyTo } : {}),
          // [OP-357] Resend takes the bytes inline (base64 over the API).
          ...(msg.attachments?.length
            ? {
                attachments: msg.attachments.map((a) => ({
                  filename: a.filename,
                  content: a.content,
                  ...(a.contentType ? { contentType: a.contentType } : {}),
                })),
              }
            : {}),
        },
        msg.idempotencyKey ? { idempotencyKey: msg.idempotencyKey } : undefined,
      );

      const error = (result ?? {}).error;
      if (error) {
        const code = (error as { name?: string }).name;
        const message =
          (error as { message?: string }).message ?? code ?? "unknown error";
        return {
          ok: false,
          classification: classifyResendError(code, message),
          code,
          message,
        };
      }

      const messageId = result?.data?.id;
      if (!messageId) {
        return {
          ok: false,
          classification: "transient",
          message:
            "provider returned neither a message id nor an error - treating as not delivered",
        };
      }
      return { ok: true, messageId };
    } catch (err) {
      return {
        ok: false,
        classification: "transient",
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
