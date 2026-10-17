import { describe, it, expect } from "vitest";
import { TokenBucket } from "../src/throttle";

// TokenBucket is a strict spacer, not a bucket with burst capacity: every
// call is evenly spaced at 1/rate, and only the very first call is ever free.
// This is deliberate, not an oversight - the provider's per-second limit is
// the binding ceiling on a spike, and a bursting bucket would let a batch
// punch straight through it and collect 429s, which is the failure this
// class exists to prevent. It also keeps the dispatcher's concurrency
// honestly bounded by the configured rate instead of appearing to multiply
// throughput.
describe("TokenBucket", () => {
  it("lets the first call through immediately", async () => {
    const bucket = new TokenBucket(5);
    const started = Date.now();
    await bucket.take();
    expect(Date.now() - started).toBeLessThan(50);
  });

  it("holds the configured rate across a run of calls", async () => {
    // 20/s => 50 ms apart. Four calls cost at least three intervals; the first
    // is free, so this asserts the rate, not the latency of a single send.
    const bucket = new TokenBucket(20);
    const started = Date.now();
    for (let i = 0; i < 4; i++) await bucket.take();
    // Theoretical minimum is exactly 150ms (3 intervals x 50ms). 135 leaves
    // headroom for setTimeout imprecision/undershoot on a loaded runner while
    // still proving three intervals elapsed, not zero or one.
    expect(Date.now() - started).toBeGreaterThanOrEqual(135);
  });

  it("spaces out calls beyond the rate", async () => {
    const bucket = new TokenBucket(20); // 50 ms apart
    await bucket.take();
    const started = Date.now();
    for (let i = 0; i < 3; i++) await bucket.take();
    expect(Date.now() - started).toBeGreaterThanOrEqual(40);
  });

  it("honours an explicit penalty from the provider", async () => {
    const bucket = new TokenBucket(1000);
    bucket.penalise(120);
    const started = Date.now();
    await bucket.take();
    expect(Date.now() - started).toBeGreaterThanOrEqual(100);
  });
});
