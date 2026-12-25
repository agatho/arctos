// [ARCTOS-FULL-2026-08-31 / Wave 4c · OP-069] The release of the reserved
// connection in `withErrorHandler`.
//
// Why this path of all paths
// --------------------------
// `apps/web/src/lib/api-wrapper.ts` is imported by 1,325 files; every one of
// the roughly 1,376 routes runs through `withErrorHandler`. The section
// `releaseReservedWhenSettled` (lines 132–204) had 0 % coverage — and it is
// the part of the wrapper on which two opposite defects hinge, both of them
// expensive:
//
//   releasing too LATE  → the reserved connection stays attached to the pool
//                        for the lifetime of the process; under load the
//                        reserve eventually runs dry and `withAuth` answers 503.
//   releasing too EARLY → the connection goes back to the pool WHILE the
//                        response stream is still reading from it. It carries
//                        `app.current_org_id` of the previous request — exactly
//                        the constellation that the entire
//                        RLS work is directed against.
//
// The function's header comment describes this contract in detail. Until
// now it was unproven. The tests below pin it down: WHEN it is
// released, HOW OFTEN, and what happens when the client hangs up in the
// middle of the stream.
//
// Driving happens exclusively via `withErrorHandler` — the function is
// not exported, and it should stay that way; a test that depends on a
// private function measures the implementation instead of the contract.

import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mocks ──────────────────────────────────────────────────────────────────

vi.mock("@/lib/logger", () => {
  const noop = vi.fn();
  return {
    log: {
      withContext: () => ({ error: noop, warn: noop, info: noop }),
      error: noop,
      warn: noop,
      info: noop,
    },
  };
});

vi.mock("@/lib/api", () => ({
  PaginationError: class PaginationError extends Error {},
}));

/**
 * The store that `withErrorHandler` opens via `requestDbStorage.run(...)`.
 * The mock holds on to it so that the test handler can mutate it exactly
 * as `withAuth → establishRequestScopedContext` does at runtime.
 */
let capturedStore: Record<string, unknown> | null = null;
const releaseMock = vi.fn(async (_store: unknown) => {});

vi.mock("@grc/db", () => ({
  baseDb: { marker: "base" },
  requestDbStorage: {
    run: <T>(store: Record<string, unknown>, cb: () => T): T => {
      capturedStore = store;
      return cb();
    },
  },
  releaseRequestContext: (store: unknown) => releaseMock(store),
}));

import { withErrorHandler } from "@/lib/api-wrapper";

const URL_ = "http://localhost/api/v1/test";

/** Marks the store the way withAuth does after a reservation. */
function markReserved() {
  if (!capturedStore) throw new Error("no store — run() did not run");
  capturedStore.reserved = { connection: "reserved" };
  capturedStore.released = false;
}

/** A response with a stream whose source the test controls. */
function streamingResponse(chunks: string[]): {
  res: Response;
  sourceCancelled: { reason: unknown | null };
} {
  const sourceCancelled: { reason: unknown | null } = { reason: null };
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (i < chunks.length) {
        controller.enqueue(new TextEncoder().encode(chunks[i++]));
      } else {
        controller.close();
      }
    },
    cancel(reason) {
      sourceCancelled.reason = reason;
    },
  });
  return { res: new Response(body, { status: 200 }), sourceCancelled };
}

beforeEach(() => {
  capturedStore = null;
  releaseMock.mockClear();
  releaseMock.mockImplementation(async (_store: unknown) => {});
});

// ---------------------------------------------------------------------------
describe("withErrorHandler — releasing the reserved connection", () => {
  it("releases at once without a response body (204 has nothing to stream)", async () => {
    const wrapped = withErrorHandler(async () => {
      markReserved();
      return new Response(null, { status: 204 });
    });
    const res = await wrapped(new Request(URL_));
    expect(res.status).toBe(204);
    expect(releaseMock).toHaveBeenCalledTimes(1);
  });

  it("does NOT release while the body is unread — and exactly once afterwards", async () => {
    // This is the core statement. A release before the last byte would return
    // the org-bound connection to the pool while the stream is still
    // reading from it.
    const wrapped = withErrorHandler(async () => {
      markReserved();
      return Response.json({ data: [1, 2, 3] });
    });
    const res = await wrapped(new Request(URL_));

    expect(releaseMock).not.toHaveBeenCalled();

    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ data: [1, 2, 3] });
    expect(releaseMock).toHaveBeenCalledTimes(1);
  });

  it("passes the body through unaltered (the stream is wrapped, not replaced)", async () => {
    const { res: inner } = streamingResponse(["part-1|", "part-2|", "part-3"]);
    const wrapped = withErrorHandler(async () => {
      markReserved();
      return inner;
    });
    const res = await wrapped(new Request(URL_));
    await expect(res.text()).resolves.toBe("part-1|part-2|part-3");
    expect(res.status).toBe(200);
    expect(releaseMock).toHaveBeenCalledTimes(1);
  });

  it("releases when the body is cancelled and cancels the source too", async () => {
    const { res: inner, sourceCancelled } = streamingResponse(["a", "b"]);
    const wrapped = withErrorHandler(async () => {
      markReserved();
      return inner;
    });
    const res = await wrapped(new Request(URL_));

    await res.body!.cancel("caller cancels");
    expect(sourceCancelled.reason).toBe("caller cancels");
    expect(releaseMock).toHaveBeenCalledTimes(1);
  });

  it("releases when the client disconnects — only AFTER the source is cancelled", async () => {
    const { res: inner, sourceCancelled } = streamingResponse(["a", "b"]);
    const ctrl = new AbortController();
    const wrapped = withErrorHandler(async () => {
      markReserved();
      return inner;
    });
    const res = await wrapped(new Request(URL_, { signal: ctrl.signal }));
    void res;

    expect(releaseMock).not.toHaveBeenCalled();
    ctrl.abort();
    // The release hangs off the `.then(...)` of the source's cancellation; one
    // microtask pass is enough.
    await new Promise((r) => setTimeout(r, 0));

    expect(sourceCancelled.reason).toBeInstanceOf(Error);
    expect((sourceCancelled.reason as Error).message).toBe(
      "client disconnected",
    );
    expect(releaseMock).toHaveBeenCalledTimes(1);
  });

  it("releases only ONCE even when abort and end of read coincide", async () => {
    const ctrl = new AbortController();
    const wrapped = withErrorHandler(async () => {
      markReserved();
      return Response.json({ ok: true });
    });
    const res = await wrapped(new Request(URL_, { signal: ctrl.signal }));

    await res.text();
    ctrl.abort();
    await new Promise((r) => setTimeout(r, 0));

    // A second release of the same reservation would return a connection
    // that the pool has already handed out again.
    expect(releaseMock).toHaveBeenCalledTimes(1);
  });

  it("releases at once when the client hung up before the return", async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const { res: inner } = streamingResponse(["a"]);
    const wrapped = withErrorHandler(async () => {
      markReserved();
      return inner;
    });
    await wrapped(new Request(URL_, { signal: ctrl.signal }));
    await new Promise((r) => setTimeout(r, 0));
    expect(releaseMock).toHaveBeenCalledTimes(1);
  });

  it("leaves a response without a reservation untouched — same instance, no release", async () => {
    const original = Response.json({ ok: true });
    const wrapped = withErrorHandler(async () => original);
    const res = await wrapped(new Request(URL_));
    // Identity, not just equality: without a reservation the wrapper must not
    // wrap the stream in the first place.
    expect(res).toBe(original);
    expect(releaseMock).not.toHaveBeenCalled();
  });

  it("does not touch an already released reservation again", async () => {
    const original = Response.json({ ok: true });
    const wrapped = withErrorHandler(async () => {
      capturedStore!.reserved = { connection: "reserved" };
      capturedStore!.released = true; // already released
      return original;
    });
    const res = await wrapped(new Request(URL_));
    expect(res).toBe(original);
    expect(releaseMock).not.toHaveBeenCalled();
  });

  it("swallows a failed release instead of letting it become an unhandled rejection", async () => {
    // The request has been answered at this point; a throw here would
    // terminate the process under `--unhandled-rejections=strict`.
    releaseMock.mockImplementation(async (_store: unknown) => {
      throw new Error("pool already closed");
    });
    const unhandled: unknown[] = [];
    const onUnhandled = (r: unknown) => unhandled.push(r);
    process.on("unhandledRejection", onUnhandled);
    try {
      const wrapped = withErrorHandler(async () => {
        markReserved();
        return Response.json({ ok: true });
      });
      const res = await wrapped(new Request(URL_));
      await res.text();
      await new Promise((r) => setTimeout(r, 10));
      expect(releaseMock).toHaveBeenCalledTimes(1);
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("also releases when the stream breaks mid-read", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("part"));
      },
      pull(controller) {
        controller.error(new Error("connection died"));
      },
    });
    const wrapped = withErrorHandler(async () => {
      markReserved();
      return new Response(body, { status: 200 });
    });
    const res = await wrapped(new Request(URL_));
    await expect(res.text()).rejects.toThrow();
    expect(releaseMock).toHaveBeenCalledTimes(1);
  });
});
