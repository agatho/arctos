import { createLogger } from "@grc/shared/logger";
import type { EmailProvider, OutboundMessage, ProviderResult } from "./types";

const log = createLogger("email:log-provider");

/**
 * What `EMAIL_ENABLED=false` selects. "Delivery is off" becomes a provider
 * choice instead of a magic `null` return (OP-282). The dispatcher records the
 * resulting row as `skipped`, never as `sent`, so nothing is ever marked
 * delivered that was not sent.
 */
export class LogProvider implements EmailProvider {
  readonly name = "log";
  private counter = 0;

  async send(msg: OutboundMessage): Promise<ProviderResult> {
    this.counter += 1;
    // The recipient address is personal data and this is the default path in
    // production, so only the domain is logged.
    const at = msg.to.lastIndexOf("@");
    log.info("e-mail delivery is disabled, not sending", {
      subject: msg.subject,
      to: at === -1 ? "***" : `***@${msg.to.slice(at + 1)}`,
      attachments: msg.attachments?.length ?? 0,
    });
    return { ok: true, messageId: `log:${this.counter}` };
  }
}
