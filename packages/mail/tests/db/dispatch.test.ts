import { describe, it, expect, afterAll } from "vitest";
import { db, emailDelivery } from "@grc/db";
import { eq, like } from "drizzle-orm";
import { MemoryProvider } from "@grc/email";
import { dispatchOnce } from "../../src/dispatch";
import { MAIL_PRIORITY } from "../../src/priority";

const suffix = Date.now();

async function seed(key: string) {
  const [row] = await db
    .insert(emailDelivery)
    .values({
      toAddress: `d-${key}-${suffix}@example.com`,
      templateKey: "task_reminder",
      templateData: { notificationTitle: "T", notificationMessage: "M" },
      priority: MAIL_PRIORITY.operational,
      idempotencyKey: `d-${key}-${suffix}`,
    })
    .returning({ id: emailDelivery.id });
  return row!.id;
}

describe("dispatchOnce", () => {
  afterAll(async () => {
    await db
      .delete(emailDelivery)
      .where(like(emailDelivery.idempotencyKey, `d-%-${suffix}`));
  });

  it("sends a queued row and records the provider id", async () => {
    const id = await seed("ok");
    const provider = new MemoryProvider();
    const report = await dispatchOnce({ provider, workerId: "t1" });
    expect(report.sent).toBeGreaterThanOrEqual(1);

    const [row] = await db
      .select()
      .from(emailDelivery)
      .where(eq(emailDelivery.id, id));
    expect(row!.status).toBe("sent");
    expect(row!.providerMessageId).toBeTruthy();
    expect(row!.sentAt).not.toBeNull();
    expect(row!.failureReason).toBeNull();
    expect(provider.sent[0]!.idempotencyKey).toBe(`d-ok-${suffix}`);
  });

  it("reschedules a transient failure instead of failing it", async () => {
    const id = await seed("transient");
    const provider = new MemoryProvider();
    provider.failNext({
      ok: false,
      classification: "transient",
      message: "socket",
    });
    await dispatchOnce({ provider, workerId: "t2" });

    const [row] = await db
      .select()
      .from(emailDelivery)
      .where(eq(emailDelivery.id, id));
    expect(row!.status).toBe("queued");
    expect(row!.attemptCount).toBe(1);
    expect(row!.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    expect(row!.lockedBy).toBeNull();
  });

  // [Whole-branch review, Important 5] `misconfigured` used to be a terminal
  // classification: a missing/wrong RESEND_API_KEY at deploy would have
  // failed every queued row permanently on its FIRST attempt, statutory mail
  // included. It is an operator state, not a defect in any given message —
  // the same reasoning `rate_limited` already gets below — so it must
  // reschedule with backoff exactly like a transient failure, giving an
  // operator the retry window to fix the key instead of losing the message.
  it("reschedules a misconfigured provider instead of failing it permanently", async () => {
    const id = await seed("misconfigured");
    const provider = new MemoryProvider();
    provider.failNext({
      ok: false,
      classification: "misconfigured",
      message: "RESEND_API_KEY is not set",
    });
    await dispatchOnce({ provider, workerId: "t2b" });

    const [row] = await db
      .select()
      .from(emailDelivery)
      .where(eq(emailDelivery.id, id));
    expect(row!.status).toBe("queued");
    expect(row!.attemptCount).toBe(1);
    expect(row!.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    expect(row!.failureReason).toBeNull();
  });

  it("fails a terminal classification immediately, with a reason", async () => {
    const id = await seed("terminal");
    const provider = new MemoryProvider();
    provider.failNext({
      ok: false,
      classification: "invalid_recipient",
      code: "invalid_parameter",
      message: "to is invalid",
    });
    await dispatchOnce({ provider, workerId: "t3" });

    const [row] = await db
      .select()
      .from(emailDelivery)
      .where(eq(emailDelivery.id, id));
    expect(row!.status).toBe("failed");
    expect(row!.failureReason).toBe("invalid_recipient");
    expect(row!.attemptCount).toBe(1);
  });

  // The point of OP-280: being told to slow down is not the message's fault.
  it("does not burn an attempt on a rate limit", async () => {
    const id = await seed("ratelimited");
    const provider = new MemoryProvider();
    provider.failNext({
      ok: false,
      classification: "rate_limited",
      message: "too many",
      retryAfterMs: 50,
    });
    const report = await dispatchOnce({ provider, workerId: "t4" });
    expect(report.rateLimitedWaits).toBeGreaterThanOrEqual(1);

    const [row] = await db
      .select()
      .from(emailDelivery)
      .where(eq(emailDelivery.id, id));
    expect(row!.status).toBe("queued");
    expect(row!.attemptCount).toBe(0);
  });

  it("becomes terminal once the attempts are exhausted", async () => {
    const [seeded] = await db
      .insert(emailDelivery)
      .values({
        toAddress: `d-exhausted-${suffix}@example.com`,
        templateKey: "task_reminder",
        idempotencyKey: `d-exhausted-${suffix}`,
        attemptCount: 5, // the last retry has been used
        // Highest priority (lowest number) so this row is always claimed
        // first, ahead of test 4's rate-limited row, which requeues at the
        // same priority and would otherwise tie with it on `next_attempt_at`.
        priority: MAIL_PRIORITY.statutory,
      })
      .returning({ id: emailDelivery.id });

    const provider = new MemoryProvider();
    provider.failNext({
      ok: false,
      classification: "transient",
      message: "socket",
    });
    await dispatchOnce({ provider, workerId: "t5" });

    const [row] = await db
      .select()
      .from(emailDelivery)
      .where(eq(emailDelivery.id, seeded!.id));
    expect(row!.status).toBe("failed");
    expect(row!.failureReason).toBe("attempts_exhausted");
  });
});
