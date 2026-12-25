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

// [OP-506] The dispatcher formats timestamps in the organisation's zone; the
// claim reads it from organization.time_zone (migration 0522) per row.
describe("claimBatch time zone", () => {
  const orgId = "50650650-0000-4000-8000-000000000001";

  afterAll(async () => {
    await db
      .delete(emailDelivery)
      .where(like(emailDelivery.idempotencyKey, `c-tz-%-${suffix}`));
    await db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL session_replication_role = 'replica'`);
      await tx.execute(sql`DELETE FROM audit_log WHERE org_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM organization WHERE id = ${orgId}`);
    });
  });

  it("returns the organisation's zone, and null for a row without one", async () => {
    await db.execute(sql`
      INSERT INTO organization (id, name, type, country, time_zone)
      VALUES (${orgId}, 'OP506 zone', 'subsidiary', 'USA', 'America/New_York')
      ON CONFLICT (id) DO NOTHING`);
    const [tenanted] = await db
      .insert(emailDelivery)
      .values({
        toAddress: `tz-${suffix}@example.com`,
        templateKey: "task_reminder",
        orgId,
        idempotencyKey: `c-tz-org-${suffix}`,
      })
      .returning({ id: emailDelivery.id });
    const untenanted = await seed(MAIL_PRIORITY.operational, "c-tz-none");

    const [a] = await claimBatch("worker-tz", 10, tenanted!.id);
    const [b] = await claimBatch("worker-tz", 10, untenanted);

    expect(a!.timeZone).toBe("America/New_York");
    expect(b!.timeZone ?? null).toBeNull();
  });

  it("gives an organisation the default zone", async () => {
    const rows = (await db.execute(
      sql`SELECT column_default FROM information_schema.columns
          WHERE table_name = 'organization' AND column_name = 'time_zone'`,
    )) as unknown as Array<{ column_default: string }>;
    expect(rows[0]!.column_default).toContain("Europe/Berlin");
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
