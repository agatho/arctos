// A gauge that breaks when the system is healthy is worse than no gauge.
// `tests/db/gauges.test.ts` cannot assert a genuinely empty queue (it shares
// `email_delivery` with every other db-backed suite in this package, per its
// own header comment), so the empty-queue case is proven here instead, as a
// pure unit test against a mocked `db.execute` that returns no rows at all —
// exactly what an idle, healthy system looks like.
import { describe, it, expect, vi } from "vitest";

/**
 * `importOriginal()` pulls in the real `@grc/db` barrel — and with it every
 * schema file in that package — because `readQueueGauges` uses the genuine
 * `firstRow`/`toRows` helpers and this test exists to prove they yield 0
 * rather than undefined or NaN on an empty result. Mocking those two helpers
 * would hollow out the assertion, so the import stays and gets a budget
 * instead: under coverage instrumentation on a cold CI runner it outran
 * vitest's 5 s default (run 35213664009), while passing locally against warm
 * modules. Same shape as the timeout in
 * `packages/reporting/tests/generator-output-file.test.ts`.
 */
const IMPORT_TIMEOUT_MS = 30_000;

const executeMock = vi.fn();

vi.mock("@grc/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@grc/db")>();
  return {
    ...actual,
    db: { execute: executeMock },
  };
});

describe("readQueueGauges with an empty queue", () => {
  it(
    "returns zeroed numbers, not null or NaN, when no rows exist at all",
    async () => {
      // Both the totals query and the per-priority query come back with zero
      // rows — the real shape `db.execute` returns for postgres-js when a
      // query matches nothing.
      executeMock.mockResolvedValueOnce([]);
      executeMock.mockResolvedValueOnce([]);

      const { readQueueGauges } = await import("../src/gauges");
      const gauges = await readQueueGauges();

      expect(gauges.queuedTotal).toBe(0);
      expect(Number.isNaN(gauges.queuedTotal)).toBe(false);
      expect(gauges.oldestQueuedAgeSeconds).toBe(0);
      expect(Number.isNaN(gauges.oldestQueuedAgeSeconds)).toBe(false);
      expect(gauges.sendingTotal).toBe(0);
      expect(gauges.failedLast24h).toBe(0);
      expect(gauges.byPriority).toEqual({});
    },
    IMPORT_TIMEOUT_MS,
  );
});
