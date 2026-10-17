import { describe, it, expect, afterAll } from "vitest";
import { db, emailDelivery } from "@grc/db";
import { eq, like, sql } from "drizzle-orm";
import { claimBatch, reclaimExpiredLeases } from "../../src/claim";
import { MAIL_PRIORITY } from "../../src/priority";

const suffix = Date.now();

async function seed(priority: number, key: string) {
  const [row] = await db
    .insert(emailDelivery)
    .values({
      toAddress: `claim-${suffix}@example.com`,
      templateKey: "task_reminder",
      priority,
      idempotencyKey: `${key}-${suffix}`,
    })
    .returning({ id: emailDelivery.id });
  return row!.id;
}

describe("claimBatch", () => {
  afterAll(async () => {
    await db
      .delete(emailDelivery)
      .where(like(emailDelivery.idempotencyKey, `%-${suffix}`));
  });

  it("returns rows in priority order", async () => {
    const digest = await seed(MAIL_PRIORITY.digest, "c-digest");
    const statutory = await seed(MAIL_PRIORITY.statutory, "c-statutory");
    const claimed = await claimBatch("worker-order", 10);
    const ids = claimed.map((r) => r.id);
    expect(ids.indexOf(statutory)).toBeLessThan(ids.indexOf(digest));
  });

  // This is the guarantee the whole design rests on. Asserted, not assumed.
  // Non-emptiness and the exact combined count matter: if a defect made
  // claimBatch always return [], the disjointness check below would pass
  // and prove nothing.
  it("gives two concurrent claimers disjoint sets", async () => {
    const seeded = 10;
    for (let i = 0; i < seeded; i++)
      await seed(MAIL_PRIORITY.operational, `c-par-${i}`);
    const [a, b] = await Promise.all([
      claimBatch("worker-a", 5),
      claimBatch("worker-b", 5),
    ]);
    expect(a.length).toBeGreaterThan(0);
    expect(b.length).toBeGreaterThan(0);
    expect(a.length + b.length).toBe(seeded);
    const overlap = a
      .map((r) => r.id)
      .filter((id) => b.some((r) => r.id === id));
    expect(overlap).toEqual([]);
  });

  it("marks claimed rows as sending and stamps the lease", async () => {
    const id = await seed(MAIL_PRIORITY.operational, "c-lease");
    await claimBatch("worker-lease", 50);
    const [row] = await db
      .select()
      .from(emailDelivery)
      .where(eq(emailDelivery.id, id));
    expect(row!.status).toBe("sending");
    expect(row!.lockedBy).toBeTruthy();
    expect(row!.lockedAt).not.toBeNull();
  });

  it("does not claim a row whose next_attempt_at is in the future", async () => {
    const [row] = await db
      .insert(emailDelivery)
      .values({
        toAddress: `future-${suffix}@example.com`,
        templateKey: "task_reminder",
        idempotencyKey: `c-future-${suffix}`,
        nextAttemptAt: new Date(Date.now() + 3_600_000),
      })
      .returning({ id: emailDelivery.id });
    const claimed = await claimBatch("worker-future", 50);
    expect(claimed.map((r) => r.id)).not.toContain(row!.id);
  });

  // Task 11 needs to dispatch one specific row, not whatever sorts first.
  // Without this filter an inline "send this one now" path would claim an
  // arbitrary eligible row instead of its own.
  it("claims only the given row when onlyId is passed, even with other eligible rows", async () => {
    const target = await seed(MAIL_PRIORITY.statutory, "c-only-target");
    await seed(MAIL_PRIORITY.statutory, "c-only-other-1");
    await seed(MAIL_PRIORITY.statutory, "c-only-other-2");

    const claimed = await claimBatch("worker-only", 10, target);

    expect(claimed).toHaveLength(1);
    expect(claimed[0]!.id).toBe(target);
  });
});

describe("reclaimExpiredLeases", () => {
  // This block has its own lifecycle (unlike claimBatch's afterAll above,
  // which only covers that describe block's own rows): without this, the
  // row this test reclaims to `status: 'queued'` is left behind for good —
  // org_id is NULL, so it sits in the global, unscoped queue and gets
  // claimed by the next untargeted dispatchOnce()/claimBatch() call in ANY
  // other test file, in this run or a later one against the same database.
  afterAll(async () => {
    await db
      .delete(emailDelivery)
      .where(like(emailDelivery.idempotencyKey, `c-stuck-${suffix}`));
  });

  it("returns a stuck sending row to queued", async () => {
    const [row] = await db
      .insert(emailDelivery)
      .values({
        toAddress: `stuck-${suffix}@example.com`,
        templateKey: "task_reminder",
        idempotencyKey: `c-stuck-${suffix}`,
        status: "sending",
        lockedBy: "dead-worker",
        lockedAt: sql`now() - interval '1 hour'`,
      })
      .returning({ id: emailDelivery.id });

    const count = await reclaimExpiredLeases(300);
    expect(count).toBeGreaterThanOrEqual(1);

    const [after] = await db
      .select()
      .from(emailDelivery)
      .where(eq(emailDelivery.id, row!.id));
    expect(after!.status).toBe("queued");
    expect(after!.lockedBy).toBeNull();
  });
});
