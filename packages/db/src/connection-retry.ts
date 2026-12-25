// [OP-453] One retry when a pooled connection turns out to be dead.
//
// On the test server every API request of one page load failed within a
// second with `write CONNECTION_DESTROYED postgres:5432`, raised by the first
// query on a freshly reserved connection; the next page load a minute later
// was fine and the Postgres log was empty. The pool had handed out
// connections that were already closed. A second attempt draws a new one.
//
// Only connection-level codes are retried: a query error or a timeout still
// fails the request as before.
//
// [OP-458] The single retry did not help when the burst came back
// (2026-10-26 06:17 UTC): every retry failed the same way. postgres.js puts
// a reserved connection back into its idle queue on `release()` without
// checking whether it closed in the meantime, so the failed attempt released
// the dead connection and the retry reserved it again. Two changes:
//   * a connection that produced a connection-level error is never released
//     (see `releaseIfAlive`); postgres.js has already moved it to its closed
//     queue and reconnects it on demand, so no pool slot is lost;
//   * up to `DEAD_CONNECTION_ATTEMPTS` attempts, because the idle queue can
//     hold more than one dead connection after a burst.

const RETRYABLE = new Set([
  "CONNECTION_DESTROYED",
  "CONNECTION_CLOSED",
  "CONNECTION_ENDED",
  // Raised by `answerWithin`, not by postgres.js.
  "CONNECTION_UNRESPONSIVE",
]);

export const DEAD_CONNECTION_ATTEMPTS = 3;

export function isDeadConnectionError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" && RETRYABLE.has(code);
}

export async function retryOnDeadConnection<T>(
  attempt: () => Promise<T>,
  onRetry?: (err: unknown) => void,
): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await attempt();
    } catch (err) {
      if (!isDeadConnectionError(err) || i >= DEAD_CONNECTION_ATTEMPTS) {
        throw err;
      }
      onRetry?.(err);
    }
  }
}

/**
 * [OP-458] Wait at most `timeoutMs` for `query`. Without an answer it fails
 * with the retryable code `CONNECTION_UNRESPONSIVE`; the caller must then not
 * release the connection itself. Should the answer still arrive, `onLate`
 * runs (the caller releases there), so a slow connection is not lost.
 */
export async function answerWithin<T>(
  query: Promise<T>,
  timeoutMs: number,
  onLate: () => void,
): Promise<T> {
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      reject(
        Object.assign(new Error(`no answer within ${timeoutMs} ms`), {
          code: "CONNECTION_UNRESPONSIVE",
        }),
      );
    }, timeoutMs);
    timer.unref?.();
  });
  query.then(
    () => timedOut && onLate(),
    () => undefined,
  );
  try {
    return await Promise.race([query, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * [OP-458] Hand a reserved connection back only once a query on it has
 * succeeded. `probe` is that query (the GUC scrub on release); when it fails
 * with a connection-level error the connection is dropped instead.
 *
 * A probe on a connection whose socket closed while reserved may never
 * settle at all (postgres.js writes to the closed socket and the query is
 * lost). The caller therefore waits at most `timeoutMs`; the release still
 * happens later if the probe does succeed, so a merely slow connection is
 * not lost either.
 */
export async function releaseIfAlive(opts: {
  probe: () => Promise<unknown>;
  release: () => void;
  timeoutMs: number;
  onDropped?: (err: unknown) => void;
  onTimeout?: () => void;
}): Promise<void> {
  const settled = opts.probe().then(
    () => opts.release(),
    (err) => {
      if (isDeadConnectionError(err)) {
        opts.onDropped?.(err);
        return;
      }
      // Not a connection problem: the connection is fine to reuse.
      opts.release();
    },
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      opts.onTimeout?.();
      resolve();
    }, opts.timeoutMs);
    timer.unref?.();
  });
  try {
    await Promise.race([settled, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
