// [OP-470] reminder-rules: a rule fires once a day, notifies the owner of
// each matching record (in-app / e-mail) or posts one message per rule to
// the subscribed integrations (Slack / Teams), and never runs twice a day.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { chainable, makeMockDb, type MockDb } from "../helpers/mock-db";

let mockDb: MockDb;
const findReminderCandidates = vi.fn();
const insertNotification = vi.fn();
const postMessagingEvent = vi.fn();
const tx = {
  update: vi.fn(() => chainable([])),
};

vi.mock("@grc/db", () => ({
  get db() {
    return mockDb;
  },
  reminderRule: {},
  findReminderCandidates: (...args: unknown[]) =>
    findReminderCandidates(...args),
}));
vi.mock("drizzle-orm", () => ({
  and: vi.fn(() => ({})),
  eq: vi.fn(() => ({})),
  sql: Object.assign(
    vi.fn(() => ({})),
    { raw: vi.fn(() => ({})) },
  ),
}));
vi.mock("../../src/lib/org-context", () => ({
  withOrgContext: async (_orgId: string, fn: (t: unknown) => unknown) => fn(tx),
}));
vi.mock("../../src/lib/notify", () => ({
  insertNotification: (...args: unknown[]) => insertNotification(...args),
}));
vi.mock("../../src/lib/messaging", () => ({
  postMessagingEvent: (...args: unknown[]) => postMessagingEvent(...args),
}));

const ORG = "11111111-1111-4111-8111-111111111111";
const OWNER = "22222222-2222-4222-8222-222222222222";

function rule(overrides: Record<string, unknown> = {}) {
  return {
    id: "r1",
    orgId: ORG,
    name: "Review due",
    entityType: "risk",
    conditionField: "review_date",
    conditionType: "days_before_due",
    conditionValue: 7,
    channel: "in_app",
    template: null,
    isActive: true,
    lastExecuted: null,
    createdAt: new Date(),
    createdBy: null,
    ...overrides,
  };
}

async function run() {
  const { processReminderRules } =
    await import("../../src/crons/reminder-rules");
  return (await processReminderRules()) as {
    processed: number;
    skipped: number;
    matched: number;
    notified: number;
    posted: number;
    ok: boolean;
    failed: number;
  };
}

describe("processReminderRules", () => {
  beforeEach(() => {
    mockDb = makeMockDb();
    findReminderCandidates.mockReset();
    insertNotification.mockReset().mockResolvedValue(true);
    postMessagingEvent.mockReset().mockResolvedValue({ sent: 1, failed: 0 });
    tx.update.mockClear();
  });

  it("notifies the owner of each matching record and stamps the rule", async () => {
    mockDb.select.mockReturnValueOnce(chainable([rule()]));
    findReminderCandidates.mockResolvedValue([
      {
        id: "e1",
        label: "Supplier outage",
        ownerId: OWNER,
        date: "2026-11-03",
      },
      { id: "e2", label: "Unowned", ownerId: null, date: "2026-11-03" },
    ]);
    const r = await run();
    expect(r).toMatchObject({
      processed: 1,
      matched: 2,
      notified: 1,
      ok: true,
    });
    const [values, opts] = insertNotification.mock.calls[0] as [
      Record<string, unknown>,
      { dedupeKey: string },
    ];
    expect(values).toMatchObject({
      userId: OWNER,
      orgId: ORG,
      type: "deadline_approaching",
      entityType: "risk",
      entityId: "e1",
      channel: "in_app",
      templateKey: "reminder_rule_triggered",
      templateData: {
        bodyKey: "reminder_rule_due",
        bodyParams: {
          ruleName: "Review due",
          entityName: "Supplier outage",
          date: "2026-11-03",
          days: "7",
        },
      },
    });
    expect(opts.dedupeKey).toMatch(
      /^reminder-rule\|r1\|e1\|\d{4}-\d{2}-\d{2}$/,
    );
    expect(tx.update).toHaveBeenCalledTimes(1);
    expect(postMessagingEvent).not.toHaveBeenCalled();
  });

  it("skips a rule that already ran today", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([rule({ lastExecuted: new Date() })]),
    );
    const r = await run();
    expect(r).toMatchObject({ processed: 0, skipped: 1 });
    expect(findReminderCandidates).not.toHaveBeenCalled();
  });

  it("posts one message per rule to Slack integrations", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([
        rule({
          channel: "slack",
          entityType: "asset",
          conditionField: "latest_audit_date",
          conditionType: "days_overdue",
        }),
      ]),
    );
    findReminderCandidates.mockResolvedValue([
      { id: "a1", label: "Mail server", ownerId: null, date: "2026-09-01" },
      { id: "a2", label: "File share", ownerId: null, date: "2026-09-01" },
    ]);
    const r = await run();
    expect(insertNotification).not.toHaveBeenCalled();
    expect(postMessagingEvent).toHaveBeenCalledTimes(1);
    const [orgId, event, message, opts] = postMessagingEvent.mock.calls[0] as [
      string,
      string,
      { title: string; text: string },
      { provider: string },
    ];
    expect(orgId).toBe(ORG);
    expect(event).toBe("reminder.triggered");
    expect(opts.provider).toBe("slack");
    expect(message.text).toContain("Mail server");
    expect(message.text).toContain("File share");
    expect(r.posted).toBe(1);
  });

  it("uses the custom template as the message", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([rule({ template: "Please look at {entityName} by {date}" })]),
    );
    findReminderCandidates.mockResolvedValue([
      {
        id: "e1",
        label: "Supplier outage",
        ownerId: OWNER,
        date: "2026-11-03",
      },
    ]);
    await run();
    const [values] = insertNotification.mock.calls[0] as [
      Record<string, unknown>,
    ];
    expect(values.message).toBe("Please look at Supplier outage by 2026-11-03");
    expect(values.templateData).toMatchObject({
      bodyKey: "reminder_rule_custom",
    });
  });

  it("reports an unsupported rule instead of skipping it silently", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([rule({ entityType: "planet" })]),
    );
    const r = await run();
    expect(r.ok).toBe(false);
    expect(r.failed).toBe(1);
    expect(findReminderCandidates).not.toHaveBeenCalled();
  });
});
