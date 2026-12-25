// [ARCTOS-FULL-2026-08-31 / WP11 · S11-09]
// Was one `it("returns expected result shape")` asserting
// `expect(r).toBeDefined()`. This job persists a governance score that ends up
// on a management dashboard, so the score arithmetic and the per-org error
// isolation are what a test has to hold.
//
// [OP-385] The job used the constant 80 for integration complexity and
// single points of failure and scored a factor without data as 100; an empty
// landscape came out as 94. The score now comes from computeArchitectureHealth
// (packages/db): unmeasured factors are null, the overall score is the mean
// over the measured ones with renormalised weights, and an organisation with
// nothing measured gets no snapshot — neither "perfect" nor "zero".

import { describe, it, expect, beforeEach, vi } from "vitest";
import { chainable, makeMockDb, type MockDb } from "../helpers/mock-db";

let mockDb: MockDb;
const reportJobError = vi.fn();

vi.mock("@grc/db", async () => {
  const health = await vi.importActual<
    typeof import("../../../../packages/db/src/architecture-health")
  >("../../../../packages/db/src/architecture-health");
  return {
    get db() {
      return mockDb;
    },
    organization: { id: "x" },
    architectureHealthSnapshot: {},
    computeArchitectureHealth: health.computeArchitectureHealth,
  };
});

vi.mock("../../src/lib/job-runtime", () => ({
  reportJobError: (...args: unknown[]) => reportJobError(...args),
}));

async function run() {
  const { processArchitectureHealthSnapshot } =
    await import("../../src/crons/architecture-health-snapshot");
  return processArchitectureHealthSnapshot();
}

/** Queues the org list plus one org's four metric queries. */
function queueOrg(
  orgs: { id: string }[],
  metrics: {
    apps: { total: number; healthy: number };
    tech: { total: number; current: number };
    violations: number;
    flows: { personalTotal: number; compliant: number };
  },
) {
  mockDb.select
    .mockReturnValueOnce(chainable(orgs))
    .mockReturnValueOnce(chainable([metrics.apps]))
    .mockReturnValueOnce(chainable([metrics.tech]))
    .mockReturnValueOnce(chainable([{ count: metrics.violations }]))
    .mockReturnValueOnce(chainable([metrics.flows]));
}

function insertPayload(index = 0): Record<string, number | string | null> {
  return (
    mockDb.insert.mock.results[index]!.value as {
      values: ReturnType<typeof vi.fn>;
    }
  ).values.mock.calls[0]![0] as Record<string, number | string | null>;
}

describe("processArchitectureHealthSnapshot", () => {
  beforeEach(() => {
    mockDb = makeMockDb();
    reportJobError.mockReset();
  });

  it("writes no snapshot when there is no organisation", async () => {
    mockDb.select.mockReturnValue(chainable([]));
    const r = await run();
    expect(r).toEqual({ orgsProcessed: 0, skipped: 0 });
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("writes no snapshot for an empty landscape instead of calling it perfect", async () => {
    queueOrg([{ id: "org-1" }], {
      apps: { total: 0, healthy: 0 },
      tech: { total: 0, current: 0 },
      violations: 0,
      flows: { personalTotal: 0, compliant: 0 },
    });

    const r = await run();
    // Was a snapshot with 100 for every factor and 94 overall.
    expect(r).toEqual({ orgsProcessed: 0, skipped: 1 });
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("derives each factor from its own metric and invents none", async () => {
    queueOrg([{ id: "org-1" }], {
      apps: { total: 10, healthy: 6 }, // 60 %
      tech: { total: 4, current: 1 }, // 25 %
      violations: 3, // 100 - 15 = 85
      flows: { personalTotal: 4, compliant: 3 }, // 75 %
    });

    await run();
    const p = insertPayload();
    expect(p.portfolioAgeScore).toBe(60);
    expect(p.technologyCurrencyScore).toBe(25);
    expect(p.ruleViolations).toBe(3);
    expect(p.dataFlowComplianceScore).toBe(75);
    expect(p.integrationComplexityScore).toBeNull();
    expect(p.spofCount).toBeNull();
    // (60*.2 + 25*.2 + 85*.15 + 75*.15) / .7 = 58.6
    expect(p.overallScore).toBe(59);
  });

  it("floors rule compliance at zero instead of going negative", async () => {
    queueOrg([{ id: "org-1" }], {
      apps: { total: 1, healthy: 1 },
      tech: { total: 1, current: 1 },
      violations: 100, // 100 - 500 → must clamp to 0
      flows: { personalTotal: 1, compliant: 1 },
    });

    await run();
    const p = insertPayload();
    // (100*.2 + 100*.2 + 0*.15 + 100*.15) / .7 = 78.6
    expect(p.overallScore).toBe(79);
    expect(p.ruleViolations).toBe(100);
  });

  it("isolates a failing org and reports it instead of swallowing it (S10-11)", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([{ id: "org-1" }, { id: "org-2" }]))
      // org-1: first metric query blows up
      .mockImplementationOnce(() => {
        throw new Error("statement timeout");
      })
      // org-2: complete metric set
      .mockReturnValueOnce(chainable([{ total: 2, healthy: 2 }]))
      .mockReturnValueOnce(chainable([{ total: 0, current: 0 }]))
      .mockReturnValueOnce(chainable([{ count: 0 }]))
      .mockReturnValueOnce(chainable([{ personalTotal: 0, compliant: 0 }]));

    const r = await run();
    expect(r).toEqual({ orgsProcessed: 1, skipped: 0 });
    expect(mockDb.insert).toHaveBeenCalledTimes(1);
    expect(reportJobError).toHaveBeenCalledTimes(1);
    expect(reportJobError.mock.calls[0]![0]).toMatchObject({
      job: "architecture-health-snapshot",
    });
  });
});
