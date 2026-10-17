// Test for Daily-Notification-Digest cron.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { chainable, makeMockDb, type MockDb } from "../helpers/mock-db";

let mockDb: MockDb;

vi.mock("@grc/db", () => ({
  get db() {
    return mockDb;
  },
  notification: {
    id: "x",
    userId: "x",
    orgId: "x",
    channel: "x",
    readAt: "x",
    createdAt: "x",
    title: "x",
  },
  user: {
    id: "x",
    email: "x",
    name: "x",
    notificationSettings: "x",
  },
  // Whole-branch review, Critical 2: the digest query now excludes by
  // `notExists(... .from(emailDelivery) ...)` instead of
  // `isNull(notification.emailSentAt)`. Without this export the module
  // import throws before the mocked chain ever gets a chance to run.
  emailDelivery: {
    id: "x",
    notificationId: "x",
  },
}));

vi.mock("@grc/mail", () => ({
  enqueueEmail: vi.fn().mockResolvedValue({ enqueued: true, id: "test" }),
  deriveIdempotencyKey: vi.fn(() => "test-key"),
  MAIL_PRIORITY: {
    statutory: 10,
    interactive: 20,
    operational: 30,
    digest: 40,
  },
}));

describe("processNotificationDigest", () => {
  beforeEach(() => {
    mockDb = makeMockDb();
  });

  it("returns expected stats with no users opted in", async () => {
    mockDb.select.mockReturnValue(chainable([]));
    const { processNotificationDigest } =
      await import("../../src/crons/notification-digest");
    const r = await processNotificationDigest();
    expect(r).toEqual(
      expect.objectContaining({
        usersProcessed: expect.any(Number),
        emailsSent: expect.any(Number),
      }),
    );
  });
});
