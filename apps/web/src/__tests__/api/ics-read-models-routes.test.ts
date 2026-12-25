// [OP-472] Two ICS read models: the finding status history (derived from
// the audit log) and the CCM dashboard.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { makeRequest, makeParams } from "./helpers/mock-context";
import { makeQueueDb } from "./helpers/queue-db";

const q = makeQueueDb();
const withAuthMock = vi.fn();
const requireModuleMock = vi.fn();

vi.mock("@grc/db", async () => {
  const actual = await vi.importActual<typeof import("@grc/db")>("@grc/db");
  return {
    ...actual,
    get db() {
      return q.db;
    },
  };
});

vi.mock("@grc/auth", () => ({
  get requireModule() {
    return requireModuleMock;
  },
}));

vi.mock("@/lib/api", () => ({
  get withAuth() {
    return withAuthMock;
  },
  PaginationError: class PaginationError extends Error {},
}));

const ORG = "11111111-1111-4111-8111-111111111111";
const FINDING = "22222222-2222-4222-8222-222222222222";
const C1 = "33333333-3333-4333-8333-333333333333";
const C2 = "44444444-4444-4444-8444-444444444444";

beforeEach(() => {
  q.reset();
  withAuthMock.mockReset().mockResolvedValue({
    session: { user: { id: "u1" } },
    orgId: ORG,
    userId: "u1",
    roles: ["viewer"],
  });
  requireModuleMock.mockReset().mockResolvedValue(null);
});

describe("GET /findings/:id/status-history", () => {
  const url = `http://localhost/api/v1/findings/${FINDING}/status-history`;
  const call = async (id = FINDING) => {
    const { GET } =
      await import("@/app/api/v1/findings/[id]/status-history/route");
    return GET(makeRequest(url), { params: makeParams({ id }) });
  };

  it("turns status diffs of the audit log into history entries", async () => {
    q.queue(
      [{ id: FINDING }],
      [
        {
          id: "a2",
          changes: {
            status: { old: "in_remediation", new: "remediated" },
            updated_at: { old: "x", new: "y" },
          },
          userName: "Carla Control",
          userEmail: "c@example.com",
          actionDetail: null,
          metadata: { reason: "Patch deployed" },
          createdAt: new Date("2026-10-02T09:00:00Z"),
        },
        {
          id: "a1",
          changes: { status: { old: "identified", new: "in_remediation" } },
          userName: null,
          userEmail: null,
          actionDetail: null,
          metadata: null,
          createdAt: new Date("2026-10-01T09:00:00Z"),
        },
      ],
    );
    const res = await call();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toEqual([
      {
        id: "a2",
        fromStatus: "in_remediation",
        toStatus: "remediated",
        changedBy: "Carla Control",
        changedAt: "2026-10-02T09:00:00.000Z",
        comment: "Patch deployed",
      },
      {
        id: "a1",
        fromStatus: "identified",
        toStatus: "in_remediation",
        changedBy: null,
        changedAt: "2026-10-01T09:00:00.000Z",
      },
    ]);
  });

  it("404s a finding of another organisation", async () => {
    const res = await call();
    expect(res.status).toBe(404);
    expect(q.calls()).toBe(1);
  });

  it("422s a malformed id", async () => {
    expect((await call("not-a-uuid")).status).toBe(422);
  });

  it("is hidden when the ICS module is off", async () => {
    requireModuleMock.mockResolvedValue(new Response(null, { status: 404 }));
    expect((await call()).status).toBe(404);
    expect(q.calls()).toBe(0);
  });
});

describe("GET /ics/ccm/dashboard", () => {
  const url = "http://localhost/api/v1/ics/ccm/dashboard";
  const call = async () => {
    const { GET } = await import("@/app/api/v1/ics/ccm/dashboard/route");
    return GET(makeRequest(url), undefined as never);
  };

  it("aggregates latest evidence, targets and connector health", async () => {
    const now = Date.now();
    q.queue(
      // latest per control
      [
        {
          controlId: C1,
          connectorId: "k1",
          evaluationResult: "fail",
          score: 30,
          collectedAt: new Date(now - 3600_000),
        },
      ],
      // trend window
      [],
      // connectors
      [
        {
          id: "k1",
          isActive: true,
          schedule: "hourly",
          lastRunAt: new Date(now - 1800_000),
          lastRunStatus: "success",
          targetControlIds: [C1, C2, "not-a-uuid"],
        },
      ],
      // control titles
      [
        { id: C1, title: "Patch management" },
        { id: C2, title: "Backup" },
      ],
    );
    const res = await call();
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data).toMatchObject({
      totalMonitored: 2,
      failCount: 1,
      pendingCount: 1,
      connectors: { total: 1, active: 1, failing: 0, overdue: 0 },
    });
    expect(data.controls[0]).toMatchObject({
      controlTitle: "Patch management",
      latestResult: "fail",
      latestScore: 30,
    });
  });

  it("skips the title lookup when nothing is monitored", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.totalMonitored).toBe(0);
    expect(q.calls()).toBe(3);
  });

  it("is hidden when the ICS module is off", async () => {
    requireModuleMock.mockResolvedValue(new Response(null, { status: 404 }));
    expect((await call()).status).toBe(404);
  });
});
