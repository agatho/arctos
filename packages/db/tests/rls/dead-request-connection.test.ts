import { describe, it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { createTestDb, requireRow } from "../helpers";
import { reserveRequestContext } from "../../src/index";

/**
 * [OP-458] A request connection that dies while reserved must not return to
 * the pool.
 *
 * postgres.js puts a reserved connection back into its idle queue on
 * `release()` without checking whether its socket closed in the meantime.
 * The next `reserve()` then hands out that connection, and its first query
 * never answers. Locally the follow-up request hung for 25 s; on the test
 * server (2026-10-26) one dashboard endpoint took 20 s per call and then
 * every request of a page load failed with CONNECTION_DESTROYED.
 *
 * The test kills the backend of a reserved request connection, releases it
 * the way every request does, and requires that the next request gets a
 * working connection promptly.
 */

const adminDb = createTestDb(); // superuser: may terminate any backend

afterAll(async () => {
  await adminDb.client.end();
});

describe("[OP-458] dead request connection", () => {
  it("is not handed out again after release", async () => {
    const ctx = { orgId: randomUUID(), userId: randomUUID() };

    const first = await reserveRequestContext(ctx);
    const reserved = first.store.reserved;
    expect(reserved).not.toBeNull();
    const { pid } = requireRow(
      await reserved!<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`,
      "first backend pid",
    );
    await adminDb.client`SELECT pg_terminate_backend(${pid})`;
    // Give the client a moment to see the socket close.
    await new Promise((r) => setTimeout(r, 300));

    // The scrub on the dead socket makes postgres.js write to a null socket
    // from a `setImmediate`, outside any promise ("Cannot read properties of
    // null (reading 'write')"). That is the library defect this test
    // exercises, not a failure of the code under test, so exactly that error
    // is captured while the release runs; any other one still fails.
    const saved = process.listeners("uncaughtException");
    const unexpected: Error[] = [];
    process.removeAllListeners("uncaughtException");
    process.on("uncaughtException", (err) => {
      if (!/reading 'write'/.test(err.message)) unexpected.push(err);
    });
    try {
      // Bounded by the release probe timeout, not by the dead socket.
      await first.release();
      await new Promise((r) => setImmediate(r));
    } finally {
      process.removeAllListeners("uncaughtException");
      for (const l of saved) process.on("uncaughtException", l);
    }
    expect(unexpected).toEqual([]);

    const started = Date.now();
    const next = await reserveRequestContext(ctx);
    try {
      const { pid: nextPid } = requireRow(
        await next.store.reserved!<
          { pid: number }[]
        >`SELECT pg_backend_pid() AS pid`,
        "next backend pid",
      );
      expect(nextPid).not.toBe(pid);
      expect(Date.now() - started).toBeLessThan(5_000);
    } finally {
      await next.release();
    }
  }, 180_000);
});
