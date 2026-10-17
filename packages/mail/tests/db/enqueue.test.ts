import { describe, it, expect, afterAll } from "vitest";
import { db, emailDelivery, emailSuppression } from "@grc/db";
import { eq, like } from "drizzle-orm";
import { enqueueEmail } from "../../src/enqueue";
import { MAIL_PRIORITY } from "../../src/priority";

const suffix = Date.now();
const address = `enqueue-${suffix}@example.com`;

describe("enqueueEmail", () => {
  afterAll(async () => {
    await db
      .delete(emailDelivery)
      .where(like(emailDelivery.toAddress, `%-${suffix}@example.com`));
    await db
      .delete(emailSuppression)
      .where(like(emailSuppression.address, `%-${suffix}@example.com`));
  });

  it("writes a queued row with no org and no user — the OP-274 case", async () => {
    const result = await enqueueEmail({
      to: address,
      templateKey: "task_reminder",
      data: { notificationTitle: "hello" },
      priority: MAIL_PRIORITY.interactive,
    });
    expect(result.enqueued).toBe(true);

    const [row] = await db
      .select()
      .from(emailDelivery)
      .where(eq(emailDelivery.id, (result as { id: string }).id));
    expect(row!.orgId).toBeNull();
    expect(row!.userId).toBeNull();
    expect(row!.status).toBe("queued");
    expect(row!.priority).toBe(MAIL_PRIORITY.interactive);
    expect(row!.attemptCount).toBe(0);
  });

  it("refuses a second identical enqueue", async () => {
    const params = {
      to: `dup-${suffix}@example.com`,
      templateKey: "task_reminder" as const,
      data: {},
      priority: MAIL_PRIORITY.operational,
    };
    const first = await enqueueEmail(params);
    const second = await enqueueEmail(params);
    expect(first.enqueued).toBe(true);
    expect(second.enqueued).toBe(false);
    expect(second).toMatchObject({ reason: "duplicate" });
  });

  // A suppressed address still produces a row. Withholding a message silently
  // is how OP-276 happened; the fact must be recorded.
  it("records a suppressed recipient as terminal skipped", async () => {
    const dead = `dead-${suffix}@example.com`;
    await db
      .insert(emailSuppression)
      .values({ address: dead, reason: "hard_bounce" });

    const result = await enqueueEmail({
      to: dead,
      templateKey: "task_reminder",
      data: {},
      priority: MAIL_PRIORITY.operational,
    });
    expect(result.enqueued).toBe(false);
    expect(result).toMatchObject({ reason: "suppressed" });

    const [row] = await db
      .select()
      .from(emailDelivery)
      .where(eq(emailDelivery.toAddress, dead));
    expect(row!.status).toBe("skipped");
    expect(row!.failureReason).toBe("suppressed");
  });

  // The suppression lookup is `lower(address) = lower(address)` — the index
  // is on lower(address). A test that suppresses and looks up the same
  // casing never exercises that path; this is the path that would otherwise
  // silently mail someone who hard-bounced under a different casing.
  it("suppresses regardless of address casing", async () => {
    const mixedCase = `Dead-Case-${suffix}@example.com`;
    const lowerCase = `dead-case-${suffix}@example.com`;
    await db
      .insert(emailSuppression)
      .values({ address: mixedCase, reason: "hard_bounce" });

    const result = await enqueueEmail({
      to: lowerCase,
      templateKey: "task_reminder",
      data: {},
      priority: MAIL_PRIORITY.operational,
    });
    expect(result.enqueued).toBe(false);
    expect(result).toMatchObject({ reason: "suppressed" });

    const [row] = await db
      .select()
      .from(emailDelivery)
      .where(eq(emailDelivery.toAddress, lowerCase));
    expect(row!.status).toBe("skipped");
    expect(row!.failureReason).toBe("suppressed");
  });

  it("defaults the locale to de and accepts en", async () => {
    const deResult = await enqueueEmail({
      to: `loc-de-${suffix}@example.com`,
      templateKey: "task_reminder",
      data: {},
      priority: MAIL_PRIORITY.digest,
    });
    const [deRow] = await db
      .select()
      .from(emailDelivery)
      .where(eq(emailDelivery.id, (deResult as { id: string }).id));
    expect(deRow!.locale).toBe("de");

    const enResult = await enqueueEmail({
      to: `loc-${suffix}@example.com`,
      templateKey: "task_reminder",
      data: {},
      priority: MAIL_PRIORITY.digest,
      locale: "en",
    });
    const [enRow] = await db
      .select()
      .from(emailDelivery)
      .where(eq(emailDelivery.id, (enResult as { id: string }).id));
    expect(enRow!.locale).toBe("en");
  });
});
