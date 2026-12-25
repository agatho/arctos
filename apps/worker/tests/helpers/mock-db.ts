// Test helper for Drizzle DB mocks in cron job tests.
//
// Not a complete ORM mock — we mock the *results* of the Drizzle queries
// and verify the cron logic.
//
// Pattern: vi.mock("@grc/db", ...) in the spec file with defineMockDb() from
// the test.

import { vi } from "vitest";

/** A Drizzle query builder chain that returns a given value. */
export function chainable<T>(value: T) {
  const chain: Record<string, unknown> = {};
  const methods = [
    "from",
    "where",
    "orderBy",
    "limit",
    "offset",
    "leftJoin",
    "rightJoin",
    "innerJoin",
    "groupBy",
    "having",
    "set",
    "values",
    "returning",
    "onConflictDoNothing",
    "onConflictDoUpdate",
  ];
  for (const m of methods) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  // Make the chain awaitable — terminal "execute" returns the value
  (chain as unknown as { then: unknown }).then = (resolve: (v: T) => void) =>
    resolve(value);
  (chain as unknown as { execute: unknown }).execute = vi
    .fn()
    .mockResolvedValue(value);
  return chain;
}

export interface MockDb {
  select: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
  insert: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
  execute: ReturnType<typeof vi.fn>;
  transaction: ReturnType<typeof vi.fn>;
}

/**
 * Creates an empty mock DB client. Configure it per test with
 *   db.select.mockReturnValueOnce(chainable([...]))
 */
export function makeMockDb(): MockDb {
  const db: MockDb = {
    select: vi.fn(() => chainable([])),
    update: vi.fn(() => chainable([])),
    insert: vi.fn(() => chainable([])),
    delete: vi.fn(() => chainable([])),
    execute: vi.fn().mockResolvedValue([]),
    transaction: vi.fn(async (cb: (tx: MockDb) => Promise<unknown>) => cb(db)),
  };
  return db;
}
