// notify-mail-enqueue.test.ts — [OP-274, Task 10 fix round 1]
//
// The point of task 10 was that `insertNotification` enqueues the
// notification's e-mail on the SAME connection as the inbox row, so the two
// commit atomically. `notify-org-context.test.ts` only ever inserts
// `channel: "in_app"` rows, so that branch — and the whole reason this task
// exists — had no test. This file closes that gap.

import { describe, it, expect, vi, beforeEach } from "vitest";

const enqueueEmail = vi.fn();
vi.mock("@grc/mail", () => ({
  enqueueEmail: (...args: unknown[]) => enqueueEmail(...args),
  MAIL_PRIORITY: {
    statutory: 10,
    interactive: 20,
    operational: 30,
    digest: 40,
  },
}));

vi.mock("@grc/email", () => ({
  isEmailTemplateKey: () => true,
}));

vi.mock("../../src/lib/job-runtime", () => ({
  reportJobError: () => {},
}));

function makeChain() {
  return {
    insert: () => ({
      values: () => ({
        onConflictDoNothing: () => ({
          returning: async () => [{ id: "written-id" }],
        }),
      }),
    }),
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => [{ email: "user@example.com", language: "de" }],
        }),
      }),
    }),
  };
}

const tx = {
  ...makeChain(),
  execute: async () => [],
};

let transactionOpened = 0;
const db = {
  ...makeChain(),
  transaction: async (fn: (t: typeof tx) => Promise<unknown>) => {
    transactionOpened++;
    return fn(tx);
  },
};

vi.mock("@grc/db", () => ({
  db,
  notification: {
    orgId: { name: "org_id" },
    dedupeKey: { name: "dedupe_key" },
    id: { name: "id" },
  },
  user: {
    id: { name: "id" },
    email: { name: "email" },
    language: { name: "language" },
  },
}));

const ORG = "22222222-2222-4222-8222-222222222222";
const USER = "11111111-1111-4111-8111-111111111111";

async function insertNotification() {
  return (await import("../../src/lib/notify")).insertNotification;
}

beforeEach(() => {
  enqueueEmail.mockReset();
  transactionOpened = 0;
});

describe("insertNotification enqueues mail atomically (OP-274)", () => {
  it("enqueues the e-mail on the SAME tx the notification row was written on", async () => {
    const insert = await insertNotification();

    const written = await insert(
      {
        userId: USER,
        orgId: ORG,
        type: "deadline_approaching",
        title: "Deadline approaching",
        message: "Please act",
        channel: "email",
        templateKey: "task_reminder",
      } as never,
      { job: "test" },
    );

    expect(written).toBe(true);
    expect(transactionOpened).toBe(1);
    expect(enqueueEmail).toHaveBeenCalledTimes(1);

    const call = enqueueEmail.mock.calls[0]![0] as {
      tx: unknown;
      to: string;
      templateKey: string;
      notificationId: string;
      priority: number;
    };
    // The load-bearing assertion: the SAME connection object, not merely "a"
    // transaction — this is what makes the insert and the enqueue atomic.
    expect(call.tx).toBe(tx);
    expect(call.to).toBe("user@example.com");
    expect(call.templateKey).toBe("task_reminder");
    expect(call.notificationId).toBe("written-id");
    // Not an escalation: operational priority (30), not statutory (10).
    expect(call.priority).toBe(30);
  });

  it("also enqueues on channel 'both'", async () => {
    const insert = await insertNotification();
    await insert(
      {
        userId: USER,
        orgId: ORG,
        type: "escalation",
        title: "Escalation",
        channel: "both",
        templateKey: "task_reminder",
      } as never,
      { job: "test" },
    );

    expect(enqueueEmail).toHaveBeenCalledTimes(1);
    const call = enqueueEmail.mock.calls[0]![0] as { priority: number };
    // Escalation type: statutory priority (10).
    expect(call.priority).toBe(10);
  });

  it("does NOT enqueue mail for an in_app-only notification", async () => {
    const insert = await insertNotification();

    const written = await insert(
      {
        userId: USER,
        orgId: ORG,
        type: "deadline_approaching",
        title: "In-app only",
        channel: "in_app",
      } as never,
      { job: "test" },
    );

    expect(written).toBe(true);
    expect(enqueueEmail).not.toHaveBeenCalled();
  });

  it("does NOT enqueue mail when the channel wants e-mail but no templateKey is set", async () => {
    const insert = await insertNotification();

    await insert(
      {
        userId: USER,
        orgId: ORG,
        type: "deadline_approaching",
        title: "No template",
        channel: "email",
      } as never,
      { job: "test" },
    );

    expect(enqueueEmail).not.toHaveBeenCalled();
  });
});
