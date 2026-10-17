/**
 * Provider-side rate limiting (OP-280).
 *
 * One Resend account means one shared limit, so this bucket is process-wide and
 * deliberately NOT per organisation: a per-tenant limit would be an illusion of
 * control, since it cannot create capacity.
 */
export class TokenBucket {
  private readonly intervalMs: number;
  private nextFreeAt = 0;

  constructor(ratePerSecond: number) {
    const rate =
      Number.isFinite(ratePerSecond) && ratePerSecond > 0 ? ratePerSecond : 1;
    this.intervalMs = 1000 / rate;
  }

  /** Resolves when the caller may send. */
  async take(): Promise<void> {
    const now = Date.now();
    const readyAt = Math.max(now, this.nextFreeAt);
    this.nextFreeAt = readyAt + this.intervalMs;
    const wait = readyAt - now;
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  }

  /**
   * Widen the gap after the provider said "too many". This is why a
   * `rate_limited` result does not burn an attempt: the queue is not broken,
   * we are simply going too fast.
   */
  penalise(ms: number): void {
    this.nextFreeAt = Math.max(this.nextFreeAt, Date.now() + Math.max(0, ms));
  }
}
