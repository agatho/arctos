// [OP-472] A Drizzle stand-in that answers queries in call order.
//
// Every builder call (`select`, `selectDistinctOn`, `insert`, `update`,
// `delete`) takes the next prepared result from one queue; every chained
// method returns the same thenable, so the shape of the query does not
// matter — only how many queries a route issues and in which order. Calls
// are recorded with the arguments of `values(...)` and `set(...)` so a test
// can assert what was written.

import { vi } from "vitest";

interface QueueDb {
  db: Record<string, unknown>;
  /** Results for the next queries, in order. Unqueued queries yield []. */
  queue: (...results: unknown[]) => void;
  /** `values(...)` payloads of every insert, in order. */
  inserts: unknown[];
  /** `set(...)` payloads of every update, in order. */
  updates: unknown[];
  /** Number of builder calls so far. */
  calls: () => number;
  reset: () => void;
}

export function makeQueueDb(): QueueDb {
  let pending: unknown[] = [];
  let count = 0;
  const inserts: unknown[] = [];
  const updates: unknown[] = [];

  function chain(result: unknown): unknown {
    const proxy: unknown = new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === "then") {
            return (
              resolve: (v: unknown) => unknown,
              reject: (e: unknown) => unknown,
            ) => Promise.resolve(result).then(resolve, reject);
          }
          if (prop === "values") {
            return (v: unknown) => {
              inserts.push(v);
              return proxy;
            };
          }
          if (prop === "set") {
            return (v: unknown) => {
              updates.push(v);
              return proxy;
            };
          }
          return () => proxy;
        },
      },
    );
    return proxy;
  }

  const next = () => {
    count += 1;
    return chain(pending.length > 0 ? pending.shift() : []);
  };

  const db: Record<string, unknown> = {
    select: vi.fn(next),
    selectDistinctOn: vi.fn(next),
    insert: vi.fn(next),
    update: vi.fn(next),
    delete: vi.fn(next),
    execute: vi.fn(async () => []),
  };
  db.transaction = vi.fn(async (fn: (tx: unknown) => unknown) => fn(db));

  return {
    db,
    queue: (...results: unknown[]) => {
      pending.push(...results);
    },
    inserts,
    updates,
    calls: () => count,
    reset: () => {
      pending = [];
      count = 0;
      inserts.length = 0;
      updates.length = 0;
    },
  };
}
