// [OP-487] The attestation reminder cron: reminders on the campaign's
// reminder days, one overdue notice per open answer, one notice to the
// campaign owner — each recorded so a re-run does not repeat it.

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { chainable, makeMockDb, type MockDb } from "../helpers/mock-db";

let mockDb: MockDb;
let txDb: MockDb;
const notifyMock = vi.fn();

vi.mock("@grc/db", () => ({
  get db() {
    return mockDb;
  },
  attestationCampaign: new Proxy({}, { get: (_t, p) => String(p) }),
  attestationResponse: new Proxy({}, { get: (_t, p) => String(p) }),
  organization: new Proxy({}, { get: (_t, p) => String(p) }),
}));

vi.mock("../../src/lib/org-context", () => ({
  withOrgContext: async (_orgId: string, fn: (tx: unknown) => unknown) =>
    fn(txDb),
}));

vi.mock("../../src/lib/notify", () => ({
  get insertNotification() {
    return notifyMock;
  },
}));

const CAMPAIGN = {
  id: "c1",
  orgId: "o1",
  name: "Access review Q4",
  status: "active",
  dueDate: "2026-11-15",
  reminderDays: [7, 3, 1],
  createdBy: "owner-1",
  overdueNotifiedAt: null,
};

async function run() {
  const { processAttestationReminder } =
    await import("../../src/crons/attestation-reminder");
  return processAttestationReminder();
}

describe("processAttestationReminder", () => {
  beforeEach(() => {
    mockDb = makeMockDb();
    txDb = makeMockDb();
    notifyMock.mockReset().mockResolvedValue(true);
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reminds open answers on a reminder day, once per day", async () => {
    vi.setSystemTime(new Date("2026-11-08T07:00:00Z")); // 7 days before
    mockDb.select.mockReturnValue(chainable([CAMPAIGN]));
    txDb.select.mockReturnValue(
      chainable([
        { id: "r1", userId: "u1", reminderSentAt: null },
        // Already reminded today (Berlin date) — skipped.
        {
          id: "r2",
          userId: "u2",
          reminderSentAt: new Date("2026-11-08T05:00:00Z"),
        },
      ]),
    );
    const update = chainable([]);
    txDb.update.mockReturnValue(update);

    const result = await run();
    expect(result).toMatchObject({ reminders: 1, overdue: 0, ownerNotices: 0 });
    expect(notifyMock).toHaveBeenCalledTimes(1);
    expect(notifyMock.mock.calls[0]![0]).toMatchObject({
      userId: "u1",
      type: "deadline_approaching",
      templateData: {
        bodyKey: "attestation_reminder",
        bodyParams: { campaignName: "Access review Q4", dueDate: "2026-11-15" },
      },
    });
    expect(notifyMock.mock.calls[0]![1]).toMatchObject({
      dedupeKey: "attestation-reminder:reminder:r1:2026-11-08",
      tx: txDb,
    });
    expect(update.set).toHaveBeenCalledWith({
      reminderSentAt: expect.any(Date),
    });
  });

  it("sends nothing between reminder days", async () => {
    vi.setSystemTime(new Date("2026-11-10T07:00:00Z")); // 5 days before
    mockDb.select.mockReturnValue(chainable([CAMPAIGN]));
    txDb.select.mockReturnValue(
      chainable([{ id: "r1", userId: "u1", reminderSentAt: null }]),
    );
    expect(await run()).toMatchObject({ reminders: 0, overdue: 0 });
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it("after the due date sends one overdue notice per answer and tells the owner once", async () => {
    vi.setSystemTime(new Date("2026-11-17T07:00:00Z"));
    mockDb.select.mockReturnValue(chainable([CAMPAIGN]));
    txDb.select.mockReturnValue(
      chainable([
        // last reminder before the due date → overdue notice now
        {
          id: "r1",
          userId: "u1",
          reminderSentAt: new Date("2026-11-14T07:00:00Z"),
        },
        // overdue notice already sent after the due date → nothing
        {
          id: "r2",
          userId: "u2",
          reminderSentAt: new Date("2026-11-16T07:00:00Z"),
        },
      ]),
    );
    const update = chainable([]);
    txDb.update.mockReturnValue(update);

    const result = await run();
    expect(result).toMatchObject({ reminders: 0, overdue: 1, ownerNotices: 1 });
    expect(notifyMock).toHaveBeenCalledTimes(2);
    expect(notifyMock.mock.calls[0]![0]).toMatchObject({
      userId: "u1",
      type: "escalation",
      templateData: { bodyKey: "attestation_overdue" },
    });
    expect(notifyMock.mock.calls[1]![0]).toMatchObject({
      userId: "owner-1",
      templateData: {
        bodyKey: "attestation_overdue_owner",
        bodyParams: { count: 2 },
      },
    });
    expect(update.set).toHaveBeenCalledWith({
      overdueNotifiedAt: expect.any(Date),
    });
  });

  // [OP-506] "Today" is the day in the organisation's zone. At 03:00 UTC on
  // 8 November it is already the 8th in Berlin (a reminder day, 7 days
  // before) but still the 7th in New York (8 days before, no reminder).
  it.each([
    ["Europe/Berlin", 1],
    ["America/New_York", 0],
  ])("reads the reminder day in the zone %s", async (timeZone, expected) => {
    vi.setSystemTime(new Date("2026-11-08T03:00:00Z"));
    mockDb.select
      .mockReturnValueOnce(chainable([CAMPAIGN]))
      .mockReturnValueOnce(chainable([{ id: "o1", timeZone }]));
    txDb.select.mockReturnValue(
      chainable([{ id: "r1", userId: "u1", reminderSentAt: null }]),
    );
    txDb.update.mockReturnValue(chainable([]));
    expect(await run()).toMatchObject({ reminders: expected });
  });

  it("does not tell the owner twice", async () => {
    vi.setSystemTime(new Date("2026-11-20T07:00:00Z"));
    mockDb.select.mockReturnValue(
      chainable([{ ...CAMPAIGN, overdueNotifiedAt: new Date() }]),
    );
    txDb.select.mockReturnValue(
      chainable([
        {
          id: "r1",
          userId: "u1",
          reminderSentAt: new Date("2026-11-17T07:00:00Z"),
        },
      ]),
    );
    expect(await run()).toMatchObject({ overdue: 0, ownerNotices: 0 });
    expect(notifyMock).not.toHaveBeenCalled();
  });
});
