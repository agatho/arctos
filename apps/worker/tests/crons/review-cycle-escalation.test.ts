// [OP-470] review-cycle-escalation: a cycle whose reviewer has not decided
// within the escalation period is escalated exactly once (guarded update),
// the escalation contact is notified and subscribed integrations are told.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { chainable, makeMockDb, type MockDb } from "../helpers/mock-db";

let mockDb: MockDb;
const insertNotification = vi.fn();
const postMessagingEvent = vi.fn();
const lookupWorkflowEntityLabels = vi.fn();
const tx = { update: vi.fn() };

vi.mock("@grc/db", () => ({
  get db() {
    return mockDb;
  },
  reviewCycle: {},
  reviewDecision: {},
  lookupWorkflowEntityLabels: (...args: unknown[]) =>
    lookupWorkflowEntityLabels(...args),
}));
vi.mock("drizzle-orm", () => ({
  and: vi.fn(() => ({})),
  eq: vi.fn(() => ({})),
  max: vi.fn(() => ({})),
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
const CREATOR = "22222222-2222-4222-8222-222222222222";
const ESCALATE_TO = "33333333-3333-4333-8333-333333333333";
const DAY = 86_400_000;

function cycle(overrides: Record<string, unknown> = {}) {
  return {
    id: "c1",
    orgId: ORG,
    entityType: "document",
    entityId: "d1",
    name: "Policy review",
    reviewers: [{ userId: CREATOR, order: 0 }],
    currentReviewerIndex: 0,
    status: "in_review",
    escalationDays: 5,
    escalationTo: ESCALATE_TO,
    startedAt: new Date(Date.now() - 10 * DAY),
    completedAt: null,
    dueDate: null,
    createdAt: new Date(Date.now() - 12 * DAY),
    createdBy: CREATOR,
    ...overrides,
  };
}

async function run() {
  const { processReviewCycleEscalation } =
    await import("../../src/crons/review-cycle-escalation");
  return (await processReviewCycleEscalation()) as {
    processed: number;
    escalated: number;
    ok: boolean;
  };
}

describe("processReviewCycleEscalation", () => {
  beforeEach(() => {
    mockDb = makeMockDb();
    insertNotification.mockReset().mockResolvedValue(true);
    postMessagingEvent.mockReset().mockResolvedValue({ sent: 1, failed: 0 });
    lookupWorkflowEntityLabels
      .mockReset()
      .mockResolvedValue(new Map([["document:d1", "Access policy"]]));
    tx.update.mockReset();
  });

  it("escalates a stalled cycle to the escalation contact", async () => {
    const c = cycle();
    mockDb.select
      .mockReturnValueOnce(chainable([c]))
      .mockReturnValueOnce(chainable([{ at: null }]));
    tx.update.mockReturnValue(chainable([{ ...c, status: "escalated" }]));
    const r = await run();
    expect(r).toMatchObject({ processed: 1, escalated: 1, ok: true });
    const setCall = (
      tx.update.mock.results[0]?.value as { set: ReturnType<typeof vi.fn> }
    ).set;
    expect(setCall).toHaveBeenCalledWith({ status: "escalated" });
    const [values, opts] = insertNotification.mock.calls[0] as [
      Record<string, unknown>,
      { dedupeKey: string },
    ];
    expect(values).toMatchObject({
      userId: ESCALATE_TO,
      type: "escalation",
      entityType: "review_cycle",
      templateKey: "review_cycle_escalated",
      templateData: {
        bodyKey: "review_cycle_escalated",
        bodyParams: {
          name: "Policy review",
          entityName: "Access policy",
          days: 5,
        },
      },
    });
    expect(opts.dedupeKey).toContain("review-cycle-escalation|c1|");
    expect(postMessagingEvent).toHaveBeenCalledWith(
      ORG,
      "review_cycle.escalated",
      expect.objectContaining({ title: "Review escalated: Policy review" }),
      { job: "review-cycle-escalation" },
    );
  });

  it("measures from the last decision, not from the start", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([cycle()]))
      .mockReturnValueOnce(chainable([{ at: new Date(Date.now() - 2 * DAY) }]));
    const r = await run();
    expect(r.escalated).toBe(0);
    expect(tx.update).not.toHaveBeenCalled();
  });

  it("escalates once the due date has passed", async () => {
    const c = cycle({
      escalationDays: 30,
      dueDate: "2020-01-01",
      escalationTo: null,
    });
    mockDb.select
      .mockReturnValueOnce(chainable([c]))
      .mockReturnValueOnce(chainable([{ at: null }]));
    tx.update.mockReturnValue(chainable([{ ...c, status: "escalated" }]));
    await run();
    // without an escalation contact the creator is told
    expect(
      (insertNotification.mock.calls[0]?.[0] as { userId: string }).userId,
    ).toBe(CREATOR);
  });

  it("does nothing when another run escalated the cycle first", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([cycle()]))
      .mockReturnValueOnce(chainable([{ at: null }]));
    tx.update.mockReturnValue(chainable([]));
    const r = await run();
    expect(r.escalated).toBe(0);
    expect(insertNotification).not.toHaveBeenCalled();
    expect(postMessagingEvent).not.toHaveBeenCalled();
  });
});
