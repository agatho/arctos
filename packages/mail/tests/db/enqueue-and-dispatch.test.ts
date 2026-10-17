import { describe, it, expect, afterAll } from "vitest";
import { db, emailDelivery } from "@grc/db";
import { eq, like } from "drizzle-orm";
import { MemoryProvider } from "@grc/email";
import { enqueueAndDispatch } from "../../src/enqueue-and-dispatch";
import { MAIL_PRIORITY } from "../../src/priority";

const suffix = Date.now();

describe("enqueueAndDispatch", () => {
  afterAll(async () => {
    await db
      .delete(emailDelivery)
      .where(like(emailDelivery.toAddress, `%-ead-${suffix}@example.com`));
  });

  it("writes the row first, then sends it in the same call", async () => {
    const provider = new MemoryProvider();
    const result = await enqueueAndDispatch({
      to: `a-ead-${suffix}@example.com`,
      templateKey: "task_reminder",
      data: { notificationTitle: "Verify" },
      priority: MAIL_PRIORITY.interactive,
      provider,
    });
    expect(result.enqueued).toBe(true);

    const [row] = await db
      .select()
      .from(emailDelivery)
      .where(eq(emailDelivery.id, (result as { id: string }).id));
    expect(row!.status).toBe("sent");
    expect(provider.sent).toHaveLength(1);
  });

  // The guarantee: the ledger row exists before the send is attempted, so a
  // failure in the request path loses nothing — the worker picks it up.
  it("leaves the row queued when the immediate send fails", async () => {
    const provider = new MemoryProvider();
    provider.failNext({
      ok: false,
      classification: "transient",
      message: "down",
    });
    const result = await enqueueAndDispatch({
      to: `b-ead-${suffix}@example.com`,
      templateKey: "task_reminder",
      data: {},
      priority: MAIL_PRIORITY.interactive,
      provider,
    });
    expect(result.enqueued).toBe(true);

    const [row] = await db
      .select()
      .from(emailDelivery)
      .where(eq(emailDelivery.id, (result as { id: string }).id));
    expect(row!.status).toBe("queued");
  });

  // The point of the onlyId fix: without it, dispatchOnce({ batchSize: 1 })
  // claims whatever is at the head of the queue by priority/next_attempt_at,
  // which is not necessarily the row this call just enqueued. Seed a second,
  // higher-priority (statutory) row first so it would win the head of the
  // queue on priority ordering alone, then call enqueueAndDispatch for a
  // separate interactive row and confirm only ITS row gets sent inline while
  // the earlier-priority row is left untouched for the worker.
  it("dispatches only its own row, not another eligible one ahead of it in the queue", async () => {
    const [other] = await db
      .insert(emailDelivery)
      .values({
        toAddress: `c-ead-${suffix}@example.com`,
        templateKey: "task_reminder",
        templateData: {},
        priority: MAIL_PRIORITY.statutory,
        idempotencyKey: `c-ead-${suffix}`,
      })
      .returning({ id: emailDelivery.id });

    const provider = new MemoryProvider();
    const result = await enqueueAndDispatch({
      to: `d-ead-${suffix}@example.com`,
      templateKey: "task_reminder",
      data: {},
      priority: MAIL_PRIORITY.interactive,
      provider,
    });
    expect(result.enqueued).toBe(true);

    const [ownRow] = await db
      .select()
      .from(emailDelivery)
      .where(eq(emailDelivery.id, (result as { id: string }).id));
    expect(ownRow!.status).toBe("sent");
    expect(provider.sent).toHaveLength(1);
    expect(provider.sent[0]!.to).toBe(`d-ead-${suffix}@example.com`);

    const [otherRow] = await db
      .select()
      .from(emailDelivery)
      .where(eq(emailDelivery.id, other!.id));
    expect(otherRow!.status).toBe("queued");
  });
});
