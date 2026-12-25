import { describe, it, expect, afterAll } from "vitest";
import { db, emailDelivery, emailSuppression } from "@grc/db";
import { DEFAULT_LOCALE } from "@grc/shared/locales";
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

  // [OP-507] A reserved-domain recipient is closed at enqueue time, so the
  // caller learns that nothing will be sent instead of reporting "queued".
  it("records a reserved-domain recipient as skipped by the guard", async () => {
    const reserved = `vendor-${suffix}@supplier.test`;
    const result = await enqueueEmail({
      to: reserved,
      templateKey: "vendor_dd_clarification",
      data: {},
      priority: MAIL_PRIORITY.operational,
    });
    expect(result).toMatchObject({
      enqueued: false,
      reason: "reserved_domain",
    });

    const [row] = await db
      .select()
      .from(emailDelivery)
      .where(eq(emailDelivery.toAddress, reserved));
    expect(row!.status).toBe("skipped");
    expect(row!.failureReason).toBe("reserved_domain");
    expect(row!.provider).toBe("guard");
    await db.delete(emailDelivery).where(eq(emailDelivery.id, row!.id));
  });

  // [OP-506] The default is the platform locale (English since OP-341); this
  // test still expected "de" and failed unnoticed because no workflow ran
  // the mail DB suite.
  it("defaults the locale to the platform locale and accepts de", async () => {
    const defaultResult = await enqueueEmail({
      to: `loc-default-${suffix}@example.com`,
      templateKey: "task_reminder",
      data: {},
      priority: MAIL_PRIORITY.digest,
    });
    const [defaultRow] = await db
      .select()
      .from(emailDelivery)
      .where(eq(emailDelivery.id, (defaultResult as { id: string }).id));
    expect(defaultRow!.locale).toBe(DEFAULT_LOCALE);

    const deResult = await enqueueEmail({
      to: `loc-${suffix}@example.com`,
      templateKey: "task_reminder",
      data: {},
      priority: MAIL_PRIORITY.digest,
      locale: "de",
    });
    const [deRow] = await db
      .select()
      .from(emailDelivery)
      .where(eq(emailDelivery.id, (deResult as { id: string }).id));
    expect(deRow!.locale).toBe("de");
  });
});
