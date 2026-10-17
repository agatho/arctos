import { describe, it, expect } from "vitest";
import {
  nextAttemptDelayMs,
  BACKOFF_STEPS_MS,
  MAX_RETRIES,
} from "../src/backoff";

describe("nextAttemptDelayMs", () => {
  it("follows the documented schedule: 1 min, 5 min, 30 min, 2 h, 12 h", () => {
    expect(BACKOFF_STEPS_MS).toEqual([
      60_000, 300_000, 1_800_000, 7_200_000, 43_200_000,
    ]);
    expect(MAX_RETRIES).toBe(5);
  });

  it("returns a delay within +/-10 % jitter of the step", () => {
    for (let attempt = 0; attempt < BACKOFF_STEPS_MS.length; attempt++) {
      const base = BACKOFF_STEPS_MS[attempt]!;
      const delay = nextAttemptDelayMs(attempt)!;
      expect(delay).toBeGreaterThanOrEqual(Math.floor(base * 0.9));
      expect(delay).toBeLessThanOrEqual(Math.ceil(base * 1.1));
    }
  });

  // Exhausting the retries is what makes a row terminal. Returning null here
  // is how the dispatcher learns to stop, instead of a `<` comparison that
  // silently excludes the row forever (OP-276).
  it("returns null once the retries are exhausted", () => {
    expect(nextAttemptDelayMs(MAX_RETRIES)).toBeNull();
    expect(nextAttemptDelayMs(MAX_RETRIES + 3)).toBeNull();
  });
});
