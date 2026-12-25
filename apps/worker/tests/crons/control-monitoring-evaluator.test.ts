// [OP-472] control-monitoring-evaluator: evaluates due rules from measured
// data, records a result, keeps the failure streak and alerts once.

import { describe, it, expect, beforeEach, vi } from "vitest";

// Queries answer in call order from one queue.
let pending: unknown[] = [];
const inserts: unknown[] = [];
const updates: unknown[] = [];
function chain(result: unknown): unknown {
  const proxy: unknown = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === "then") {
          return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
            Promise.resolve(result).then(res, rej);
        }
        if (prop === "values") {
          return (v: unknown) => {
            inserts.push(v);
            return proxy;
          };
        }
        if (prop === "set") {
          return (v: unknown) => {
            updates.push(v);
            return proxy;
          };
        }
        return () => proxy;
      },
    },
  );
  return proxy;
}
const next = () => chain(pending.length > 0 ? pending.shift() : []);
const dbMock = {
  select: vi.fn(next),
  insert: vi.fn(next),
  update: vi.fn(next),
};

vi.mock("@grc/db", async () => {
  const actual = await vi.importActual<typeof import("@grc/db")>("@grc/db");
  return {
    ...actual,
    get db() {
      return dbMock;
    },
  };
});

const insertNotificationMock = vi.fn();
vi.mock("../../src/lib/notify", () => ({
  get insertNotification() {
    return insertNotificationMock;
  },
}));

vi.mock("../../src/lib/job-runtime", async () => {
  const actual = await vi.importActual<
    typeof import("../../src/lib/job-runtime")
  >("../../src/lib/job-runtime");
  return {
    ...actual,
    withOrgContext: (_orgId: string, fn: (tx: unknown) => unknown) =>
      fn(dbMock),
  };
});

const RULE = {
  id: "rule-1",
  orgId: "org-1",
  controlId: "11111111-1111-4111-8111-111111111111",
  name: "MFA coverage",
  ruleType: "threshold",
  configuration: { metric: "ccm_score_latest", operator: "gte", value: 98 },
  checkFrequency: "daily",
  lastCheckedAt: null,
  consecutiveFailures: 2,
  alertThreshold: 3,
  createdBy: "author-1",
  controlTitle: "MFA",
  controlOwnerId: "owner-1",
};

async function run() {
  const { processControlMonitoringEvaluator } =
    await import("../../src/crons/control-monitoring-evaluator");
  return processControlMonitoringEvaluator();
}

beforeEach(() => {
  pending = [];
  inserts.length = 0;
  updates.length = 0;
  insertNotificationMock.mockReset().mockResolvedValue(true);
});

describe("processControlMonitoringEvaluator", () => {
  it("does nothing without active rules", async () => {
    const r = await run();
    expect(r).toMatchObject({ rules: 0, due: 0, evaluated: 0, ok: true });
  });

  it("skips a rule whose interval has not elapsed", async () => {
    pending.push([{ ...RULE, lastCheckedAt: new Date() }]);
    const r = await run();
    expect(r).toMatchObject({ rules: 1, due: 0, evaluated: 0 });
    expect(inserts).toHaveLength(0);
  });

  it("records a critical result from measured data and alerts at the threshold", async () => {
    pending.push(
      [RULE],
      // latest CCM evidence of the control
      [{ score: 91, result: "fail", collectedAt: new Date() }],
    );
    const r = await run();
    expect(r).toMatchObject({ due: 1, evaluated: 1, alerts: 2 });
    expect(inserts[0]).toMatchObject({
      ruleId: "rule-1",
      orgId: "org-1",
      result: "critical",
      value: "91",
      expectedValue: "98",
      deviation: "-7",
    });
    expect(updates[0]).toMatchObject({
      lastResult: "critical",
      consecutiveFailures: 3,
    });
    const recipients = insertNotificationMock.mock.calls.map(
      (c) => (c[0] as { userId: string }).userId,
    );
    expect(recipients.sort()).toEqual(["author-1", "owner-1"]);
    expect(insertNotificationMock.mock.calls[0][0]).toMatchObject({
      templateKey: "control_monitoring_alert",
      templateData: { bodyKey: "control_monitoring_alert" },
    });
  });

  it("resets the streak on an ok result and does not alert", async () => {
    pending.push(
      [RULE],
      [{ score: 99, result: "pass", collectedAt: new Date() }],
    );
    await run();
    expect(inserts[0]).toMatchObject({ result: "ok" });
    expect(updates[0]).toMatchObject({ consecutiveFailures: 0 });
    expect(insertNotificationMock).not.toHaveBeenCalled();
  });

  it("records an error, not a pass, when there is no data", async () => {
    pending.push([{ ...RULE, consecutiveFailures: 0 }], []);
    await run();
    expect(inserts[0]).toMatchObject({
      result: "error",
      details: { reason: "no_data" },
    });
  });

  it("records an error for a configuration that no longer validates", async () => {
    pending.push([{ ...RULE, configuration: { metric: "nonsense" } }]);
    await run();
    expect(inserts[0]).toMatchObject({
      result: "error",
      details: { reason: "invalid_configuration" },
    });
  });
});
