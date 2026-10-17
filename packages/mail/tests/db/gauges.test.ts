// [OP-281] `readQueueGauges` aggregates over the WHOLE `email_delivery`
// table — it takes no filter, by design (spec §7.1: the numbers an operator
// alerts on are global, not per-suite). That makes an absolute assertion
// like `queuedTotal === 3` inherently flaky here: every other suite in this
// package (claim.test.ts, dispatch.test.ts, enqueue.test.ts,
// enqueue-and-dispatch.test.ts) seeds rows into the same table, and vitest
// may run these files concurrently.
//
// So this suite never asserts a global count. Instead:
//   - `byPriority` is checked against priority values chosen from this run's
//     own timestamp suffix (same pattern the other db suites use for
//     `idempotency_key`) — no other suite ever seeds those priorities, so
//     the bucket is effectively ours alone and an exact count is safe.
//   - `queuedTotal`, `failedLast24h` and `sendingTotal` are global sums; we
//     only assert `>=` against what we know we added.
//   - `oldestQueuedAgeSeconds` is asserted only to be `>= 0`, since its
//     value legitimately depends on whichever queued row (ours or another
//     suite's) is oldest at read time.
import { describe, it, expect, afterAll } from "vitest";
import { db, emailDelivery } from "@grc/db";
import { like } from "drizzle-orm";
import { readQueueGauges } from "../../src/gauges";

const suffix = Date.now();
// Priorities unused by any other suite (which only ever use the
// MAIL_PRIORITY constants: 10, 20, 30, 40) and unique to this run.
const priorityA = 50 + (suffix % 40); // 50-89
const priorityB = priorityA + 1; // 51-90, still <= 100

async function seedQueued(priority: number, label: string) {
  await db.insert(emailDelivery).values({
    toAddress: `gauges-${suffix}@example.com`,
    templateKey: "task_reminder",
    priority,
    idempotencyKey: `gauges-${label}-${suffix}`,
  });
}

describe("readQueueGauges", () => {
  afterAll(async () => {
    await db
      .delete(emailDelivery)
      .where(like(emailDelivery.idempotencyKey, `gauges-%-${suffix}`));
  });

  it("reports queued totals, per-priority breakdown and failures", async () => {
    await seedQueued(priorityA, "a1");
    await seedQueued(priorityA, "a2");
    await seedQueued(priorityB, "b1");
    await db.insert(emailDelivery).values({
      toAddress: `gauges-failed-${suffix}@example.com`,
      templateKey: "task_reminder",
      priority: priorityA,
      status: "failed",
      failureReason: "rejected",
      idempotencyKey: `gauges-failed-${suffix}`,
    });

    const gauges = await readQueueGauges();

    // Own, uniquely-keyed buckets — an exact match is safe here because no
    // other suite ever writes to these priority values.
    expect(gauges.byPriority[String(priorityA)]).toBe(2);
    expect(gauges.byPriority[String(priorityB)]).toBe(1);

    // Global aggregates: other suites may hold rows at the same moment, so
    // only the lower bound this test itself guarantees is asserted.
    expect(gauges.queuedTotal).toBeGreaterThanOrEqual(3);
    expect(gauges.failedLast24h).toBeGreaterThanOrEqual(1);
    expect(gauges.sendingTotal).toBeGreaterThanOrEqual(0);
    expect(gauges.oldestQueuedAgeSeconds).toBeGreaterThanOrEqual(0);
  });
});
