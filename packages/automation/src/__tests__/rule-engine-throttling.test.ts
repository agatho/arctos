// Edge-case tests for AutomationEngine throttling logic.
//
// The existing rule-engine.test.ts only covers the empty-cache case.
// Cooldown + rate-limiting are the user-protection mechanisms — they
// must hold under boundary conditions (just-expired window, exact limit,
// custom durations).

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { AutomationEngine } from "../rule-engine";
import type { ActionServices } from "../action-executor";

// [N-2 · Wave 6a] The db mock now returns CONTROLLABLE rules. Previously it
// always returned `[]` — `handleEvent` therefore had nothing to execute, the
// cache stayed empty, and every cooldown assertion was meaningless.
const { activeRulesRef } = vi.hoisted(() => ({
  activeRulesRef: { current: [] as unknown[] },
}));

vi.mock("@grc/db", () => ({
  db: {
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn(() => Promise.resolve(activeRulesRef.current)),
      }),
    }),
    insert: vi.fn().mockReturnValue({
      values: vi.fn().mockResolvedValue([]),
    }),
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([]),
      }),
    }),
  },
  automationRule: {
    id: "id",
    orgId: "org_id",
    isActive: "is_active",
    executionCount: "execution_count",
  },
  automationRuleExecution: {},
}));

const notifications: unknown[] = [];

const mockServices: ActionServices = {
  createTask: vi.fn().mockResolvedValue({ id: "task-1" }),
  sendNotification: vi.fn(async (...args: unknown[]) => {
    notifications.push(args);
  }),
  sendEmail: vi.fn().mockResolvedValue(undefined),
  changeStatus: vi.fn().mockResolvedValue(undefined),
  escalate: vi.fn().mockResolvedValue(undefined),
  triggerWebhook: vi.fn().mockResolvedValue(undefined),
};

describe("AutomationEngine throttling — boundary cases", () => {
  let engine: AutomationEngine;

  function setActiveRules(rules: unknown[]): void {
    activeRulesRef.current = rules;
  }

  beforeEach(() => {
    engine = new AutomationEngine({ services: mockServices });
    engine.clearCaches();
    notifications.length = 0;
    setActiveRules([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // ── [N-2 · Wave 6a] This suite could never test the cooldown ─────────
  //
  // Every assertion here ran against an EMPTY cache, and with an empty
  // cache `isInCooldown` always returns `false` — regardless of what the
  // method computes. The comments even said so themselves ("if cache is
  // empty, both return false"). A suite titled "boundary cases" that never
  // reaches the boundary.
  //
  // The cache is therefore now filled via the PUBLIC path: `handleEvent`
  // executes a rule and records the point in time while doing so. Only
  // after that does the cooldown have anything to decide at all.

  function rule(overrides: Record<string, unknown> = {}) {
    return {
      id: "r1",
      orgId: "org-1",
      name: "Testregel",
      isActive: true,
      triggerType: "entity_change",
      triggerConfig: { entityType: "risk", events: ["updated"] },
      conditions: { operator: "AND", rules: [] },
      actions: [{ type: "send_notification", config: {} }],
      cooldownMinutes: 60,
      maxExecutionsPerHour: 100,
      ...overrides,
    };
  }

  function event() {
    return {
      orgId: "org-1",
      eventType: "entity.updated",
      entityType: "risk",
      entityId: "e1",
      payload: { after: { title: "x" } },
      emittedAt: new Date(),
    };
  }

  async function execute(candidate: Record<string, unknown>) {
    setActiveRules([candidate]);
    await engine.handleEvent(event() as never);
  }

  describe("isInCooldown reads the configured duration", () => {
    it("holds back a match immediately after execution", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-05-10T10:00:00Z"));

      await execute(rule({ cooldownMinutes: 60 }));

      expect(engine.isInCooldown("r1", "e1", 60)).toBe(true);
    });

    it("lets it through again once the duration has elapsed", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-05-10T10:00:00Z"));
      await execute(rule({ cooldownMinutes: 60 }));
      expect(engine.isInCooldown("r1", "e1", 60)).toBe(true);

      vi.setSystemTime(new Date("2026-05-10T11:00:01Z"));
      expect(engine.isInCooldown("r1", "e1", 60)).toBe(false);
    });

    it("honours a SHORT configured duration (5 instead of 60 minutes)", async () => {
      // The defect: the production path calculated with a fixed hour. A
      // rule with `cooldown_minutes = 5` therefore fired at most hourly —
      // twelve times less often than configured.
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-05-10T10:00:00Z"));
      await execute(rule({ cooldownMinutes: 5 }));

      vi.setSystemTime(new Date("2026-05-10T10:06:00Z"));
      expect(engine.isInCooldown("r1", "e1", 5)).toBe(false);

      // And the production path must give the same answer: the second
      // event is executed, not discarded as `skipped_cooldown`.
      notifications.length = 0;
      await execute(rule({ cooldownMinutes: 5 }));
      expect(notifications.length).toBe(1);
    });

    it("honours a LONG configured duration (1440 instead of 60 minutes)", async () => {
      // The opposite direction: a rule with `cooldown_minutes = 1440` fired
      // hourly instead of once a day.
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-05-10T10:00:00Z"));
      await execute(rule({ cooldownMinutes: 1440 }));

      vi.setSystemTime(new Date("2026-05-10T13:00:00Z"));
      expect(engine.isInCooldown("r1", "e1", 1440)).toBe(true);

      notifications.length = 0;
      await execute(rule({ cooldownMinutes: 1440 }));
      expect(notifications.length).toBe(0);
    });

    it("falls back to the column default of 60 minutes without a set value", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-05-10T10:00:00Z"));
      await execute(rule({ cooldownMinutes: null }));

      vi.setSystemTime(new Date("2026-05-10T10:30:00Z"));
      notifications.length = 0;
      await execute(rule({ cooldownMinutes: null }));
      expect(notifications.length).toBe(0);

      vi.setSystemTime(new Date("2026-05-10T11:00:01Z"));
      notifications.length = 0;
      await execute(rule({ cooldownMinutes: null }));
      expect(notifications.length).toBe(1);
    });

    it("keeps (rule, entity) pairs apart", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-05-10T10:00:00Z"));
      await execute(rule({ cooldownMinutes: 60 }));

      expect(engine.isInCooldown("r1", "e1", 60)).toBe(true);
      expect(engine.isInCooldown("r1", "e2", 60)).toBe(false);
      expect(engine.isInCooldown("r2", "e1", 60)).toBe(false);
    });
  });

  describe("isRateLimited (1h sliding window)", () => {
    it("returns false when no executions are tracked", () => {
      expect(engine.isRateLimited("r1", 100)).toBe(false);
    });

    it("returns false when maxPerHour is set high (no DOS via 0 limit?)", () => {
      // Edge: maxPerHour=0 — current contract returns false because
      // count starts at 0 and 0 < 0 is false. Documenting this.
      expect(engine.isRateLimited("r1", 0)).toBe(false);
    });

    it("treats different ruleIds as independent rate buckets", () => {
      expect(engine.isRateLimited("rule-A", 1)).toBe(false);
      expect(engine.isRateLimited("rule-B", 1)).toBe(false);
    });
  });

  describe("clearCaches contract", () => {
    it("returns engine to fresh state — cooldown false, rate-limit false", () => {
      engine.clearCaches();
      expect(engine.isInCooldown("any", "any")).toBe(false);
      expect(engine.isInCooldown("any", "any", 5)).toBe(false);
      expect(engine.isRateLimited("any", 100)).toBe(false);
    });

    it("is idempotent — multiple calls do not throw or change state", () => {
      engine.clearCaches();
      engine.clearCaches();
      engine.clearCaches();
      expect(engine.isInCooldown("any", "any")).toBe(false);
    });
  });
});
