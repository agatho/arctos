import type { EmailProvider, OutboundMessage, ProviderResult } from "./types";

/** Test double. Records everything; can be told to fail the next send. */
export class MemoryProvider implements EmailProvider {
  readonly name = "memory";
  readonly sent: OutboundMessage[] = [];
  private queuedFailure: ProviderResult | null = null;
  private counter = 0;

  failNext(result: ProviderResult): void {
    this.queuedFailure = result;
  }

  async send(msg: OutboundMessage): Promise<ProviderResult> {
    if (this.queuedFailure) {
      const failure = this.queuedFailure;
      this.queuedFailure = null;
      return failure;
    }
    this.sent.push(msg);
    this.counter += 1;
    return { ok: true, messageId: `memory:${this.counter}` };
  }
}
