import { describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { requireRow } from "../helpers";
import {
  releaseRequestContext,
  reserveRequestContext,
  type RequestDbStore,
} from "../../src/index";

/**
 * [OP-476] A reserved request connection is released once, however many
 * stores hold it.
 *
 * withErrorHandler (apps/web/src/lib/api-wrapper.ts) seeds a store, and
 * withAuth copies the reserved handle into it from the store that
 * `reserveRequestContext` returned. Both stores were released: once when the
 * response body ended, once from Next's `after()`. Each store's `released`
 * flag only guarded itself, so the handle was released twice. When the next
 * request had reserved the same connection in between, the second release
 * scrubbed THAT request's org context and handed its connection back to the
 * pool mid-request; on the test server (2026-10-27) the idle timer then
 * closed it and the request's query never answered.
 *
 * The test replays that order on one connection: request A releases through
 * its first store, request B reserves the same backend, then A's second store
 * releases. B must keep its context and its connection.
 */

async function backendPid(store: RequestDbStore): Promise<number> {
  const { pid } = requireRow(
    await store.reserved!<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`,
    "backend pid",
  );
  return pid;
}

describe("[OP-476] request connection release", () => {
  it("does not release a connection twice through two stores", async () => {
    const orgA = randomUUID();
    const orgB = randomUUID();
    const userId = randomUUID();

    const a = await reserveRequestContext({ orgId: orgA, userId });
    const pidA = await backendPid(a.store);
    // The second store, as withErrorHandler holds it after withAuth.
    const alias: RequestDbStore = { ...a.store, released: false };

    await a.release();

    // Reserve until request B lands on A's backend; the pool hands out its
    // idle connections first, so this takes one or two attempts.
    const held: Array<Awaited<ReturnType<typeof reserveRequestContext>>> = [];
    let b: (typeof held)[number] | undefined;
    try {
      for (let i = 0; i < 30 && !b; i++) {
        const next = await reserveRequestContext({ orgId: orgB, userId });
        if ((await backendPid(next.store)) === pidA) b = next;
        else held.push(next);
      }
      expect(b, "no reservation reached request A's backend").toBeDefined();

      // A's second store releases after B took the connection over.
      await releaseRequestContext(alias);

      const row = requireRow(
        await b!.store.reserved!<{ org: string; pid: number }[]>`
          SELECT current_setting('app.current_org_id', true) AS org,
                 pg_backend_pid() AS pid`,
        "request B context",
      );
      expect(row.org).toBe(orgB);
      expect(row.pid).toBe(pidA);

      // B's connection must still be B's: a new reservation gets another one.
      const c = await reserveRequestContext({ orgId: orgA, userId });
      try {
        expect(await backendPid(c.store)).not.toBe(pidA);
      } finally {
        await c.release();
      }
    } finally {
      if (b) await b.release();
      for (const h of held) await h.release();
    }
  }, 180_000);
});
