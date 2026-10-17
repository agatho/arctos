import { describe, it, expect } from "vitest";
import { compare } from "bcryptjs";
import { equaliseTiming } from "../src/providers";

/**
 * [#WP3-S02-17, OP-286] `equaliseTiming` exists only for its COST. Nothing
 * observable changes when it works, which makes it the easiest kind of
 * control to break silently.
 *
 * The specific hazard: it calls `bcryptjs.compare(password,
 * DUMMY_BCRYPT_HASH)`. `compare` does not throw on a malformed hash — it
 * returns false, in about 0.08 ms instead of ~226 ms. So a typo in that
 * constant, or a future edit that shortens it, voids the equalisation on both
 * the login path and the forgot-password path while every existing test stays
 * green: the login tests mock bcrypt, and the forgot-password tests mock this
 * function.
 *
 * These assertions are about the cost, because the cost is the feature.
 */

// Deliberately generous. The point is to separate "did real work" from
// "returned immediately", not to pin a machine's speed: bcrypt at cost 12 is
// ~220 ms here, and a malformed hash returns in well under 1 ms.
const FLOOR_MS = 25;

// Same reasoning as the floor, in the other direction: each test here runs
// one or two real cost-12 compares, which a shared runner can stretch well
// past Vitest's 5 s default. This file passed CI by luck, not by margin.
const BCRYPT_TIMEOUT_MS = 30_000;

describe("equaliseTiming", { timeout: BCRYPT_TIMEOUT_MS }, () => {
  it("costs real time, which is the whole of what it does", async () => {
    const started = performance.now();
    await equaliseTiming("whatever-the-caller-typed");
    const elapsed = performance.now() - started;

    expect(elapsed).toBeGreaterThan(FLOOR_MS);
  });

  it("costs the same for any input, so the input cannot be inferred", async () => {
    const timeOf = async (input: string) => {
      const started = performance.now();
      await equaliseTiming(input);
      return performance.now() - started;
    };

    const short = await timeOf("a");
    const long = await timeOf("a".repeat(70));

    // Both must do the work; bcrypt's cost is in the rounds, not the input.
    expect(short).toBeGreaterThan(FLOOR_MS);
    expect(long).toBeGreaterThan(FLOOR_MS);
  });

  it("resolves rather than throwing, because callers do not handle it", async () => {
    // Every call site is a bare `await` on a path that must still answer.
    await expect(equaliseTiming("")).resolves.toBeUndefined();
  });

  it("would not notice a malformed hash, which is why the cost is asserted", async () => {
    // The hazard, measured rather than assumed. `compare` does not reject a
    // malformed hash loudly:
    //
    //   valid 60-char hash   235.76 ms   false
    //   59 chars (one short)   0.11 ms   false     <- a plausible typo
    //   truncated to 30        0.03 ms   false
    //   empty string           0.04 ms   false
    //   wrong version prefix   0.08 ms   THROWS, and equaliseTiming swallows it
    //
    // So every way of breaking DUMMY_BCRYPT_HASH returns in under a
    // millisecond and voids §7.2 silently. No assertion on a RESULT can see
    // it -- all five answer false. Only the cost can, which is what the first
    // test in this file measures against the real constant.
    const oneShort =
      "$2b$12$C6UzMDM.H6dfI/f/IKcEeO3Y8Y0gWJ5x1r8YtQm8k9r0hI9Zr2wO";
    expect(oneShort.length).toBe(59);

    const started = performance.now();
    const result = await compare("not-the-dummy-value", oneShort);
    const elapsed = performance.now() - started;

    expect(result).toBe(false);
    expect(elapsed).toBeLessThan(FLOOR_MS);
  });
});
