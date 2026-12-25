// [OP-453 · OP-458] A dead pooled connection is retried and never handed
// back to the pool; nothing else is retried.
import { describe, expect, it, vi } from "vitest";
import {
  answerWithin,
  DEAD_CONNECTION_ATTEMPTS,
  isDeadConnectionError,
  releaseIfAlive,
  retryOnDeadConnection,
} from "../../src/connection-retry";

const dead = (code: string) => Object.assign(new Error(code), { code });
const never = () => new Promise<never>(() => undefined);

describe("retryOnDeadConnection", () => {
  it("returns the first result without retrying", async () => {
    const attempt = vi.fn().mockResolvedValue("ok");
    await expect(retryOnDeadConnection(attempt)).resolves.toBe("ok");
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it("retries after CONNECTION_DESTROYED and reports it", async () => {
    const attempt = vi
      .fn()
      .mockRejectedValueOnce(dead("CONNECTION_DESTROYED"))
      .mockResolvedValueOnce("ok");
    const onRetry = vi.fn();
    await expect(retryOnDeadConnection(attempt, onRetry)).resolves.toBe("ok");
    expect(attempt).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("gets past more than one dead connection", async () => {
    // After the 06:17 burst the idle queue held several dead connections.
    const attempt = vi
      .fn()
      .mockRejectedValueOnce(dead("CONNECTION_DESTROYED"))
      .mockRejectedValueOnce(dead("CONNECTION_DESTROYED"))
      .mockResolvedValueOnce("ok");
    await expect(retryOnDeadConnection(attempt)).resolves.toBe("ok");
    expect(attempt).toHaveBeenCalledTimes(3);
  });

  it("gives up after DEAD_CONNECTION_ATTEMPTS", async () => {
    const attempt = vi.fn().mockRejectedValue(dead("CONNECTION_CLOSED"));
    await expect(retryOnDeadConnection(attempt)).rejects.toThrow(
      "CONNECTION_CLOSED",
    );
    expect(attempt).toHaveBeenCalledTimes(DEAD_CONNECTION_ATTEMPTS);
  });

  it("does not retry other errors", async () => {
    const attempt = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error("x"), { code: "42501" }));
    await expect(retryOnDeadConnection(attempt)).rejects.toThrow("x");
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it("recognises only connection-level codes", () => {
    expect(isDeadConnectionError(dead("CONNECTION_ENDED"))).toBe(true);
    expect(isDeadConnectionError(dead("CONNECTION_UNRESPONSIVE"))).toBe(true);
    expect(isDeadConnectionError(new Error("plain"))).toBe(false);
    expect(isDeadConnectionError(null)).toBe(false);
  });
});

describe("answerWithin", () => {
  it("passes an answer through", async () => {
    const onLate = vi.fn();
    await expect(answerWithin(Promise.resolve(1), 50, onLate)).resolves.toBe(1);
    expect(onLate).not.toHaveBeenCalled();
  });

  it("turns silence into a retryable error", async () => {
    // A query on a socket that closed while reserved never settles.
    const err = await answerWithin(never(), 20, vi.fn()).catch((e) => e);
    expect(isDeadConnectionError(err)).toBe(true);
  });

  it("runs onLate when the answer comes after the timeout", async () => {
    let answer!: (v: number) => void;
    const query = new Promise<number>((r) => (answer = r));
    const onLate = vi.fn();
    await expect(answerWithin(query, 10, onLate)).rejects.toThrow();
    answer(1);
    await query;
    await Promise.resolve();
    expect(onLate).toHaveBeenCalledTimes(1);
  });
});

describe("releaseIfAlive", () => {
  it("releases after a successful probe", async () => {
    const release = vi.fn();
    await releaseIfAlive({ probe: async () => 1, release, timeoutMs: 50 });
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("drops a connection whose probe reports it dead", async () => {
    const release = vi.fn();
    const onDropped = vi.fn();
    await releaseIfAlive({
      probe: () => Promise.reject(dead("CONNECTION_DESTROYED")),
      release,
      timeoutMs: 50,
      onDropped,
    });
    expect(release).not.toHaveBeenCalled();
    expect(onDropped).toHaveBeenCalledTimes(1);
  });

  it("releases after a query error that is not a connection error", async () => {
    const release = vi.fn();
    await releaseIfAlive({
      probe: () =>
        Promise.reject(Object.assign(new Error("x"), { code: "42501" })),
      release,
      timeoutMs: 50,
    });
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("stops waiting for a silent probe and does not release", async () => {
    const release = vi.fn();
    const onTimeout = vi.fn();
    await releaseIfAlive({ probe: never, release, timeoutMs: 20, onTimeout });
    expect(onTimeout).toHaveBeenCalledTimes(1);
    expect(release).not.toHaveBeenCalled();
  });
});
