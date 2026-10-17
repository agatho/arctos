/**
 * Backoff lives in the table, not in a sleep (OP-275).
 *
 * The old sender waited 1 s + 5 s + 30 s inline, inside the loop that was
 * draining the whole queue, so one bad address cost 36 seconds of the batch.
 * These steps are far longer precisely because they no longer block anything:
 * the row is simply not eligible until `next_attempt_at`.
 */
export const BACKOFF_STEPS_MS = [
  60_000, // 1 min
  300_000, // 5 min
  1_800_000, // 30 min
  7_200_000, // 2 h
  43_200_000, // 12 h
] as const;

/**
 * Number of RETRIES after the initial send — not the number of sends.
 *
 * Five retry delays means six total sends (the initial attempt plus five
 * retries). The total elapsed time across all five delays is
 * 1 min + 5 min + 30 min + 2 h + 12 h ≈ 14.6 h — "spanning ~15 hours" only
 * holds once all five delays have actually been used, i.e. after six sends.
 */
export const MAX_RETRIES = BACKOFF_STEPS_MS.length;

/**
 * Delay before attempt number `attempt + 1`, or `null` when the retries are
 * exhausted and the row must become terminal.
 *
 * Jitter of +/-10 % keeps a burst of simultaneous failures (a provider outage)
 * from retrying in lockstep.
 */
export function nextAttemptDelayMs(
  attempt: number,
  random: () => number = Math.random,
): number | null {
  if (attempt >= MAX_RETRIES || attempt < 0) return null;
  const base = BACKOFF_STEPS_MS[attempt]!;
  const jitter = (random() * 0.2 - 0.1) * base;
  return Math.round(base + jitter);
}
