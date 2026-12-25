// [ARCTOS-FULL-2026-08-31 / WP9 · S14-02, S10-15]
//
// Replaces the previous single `resolves.toBeUndefined()` tautology.
//
// The job used to write `connector_health_check` rows with
// `status: "healthy"` for every active connector — from
// `const isHealthy = true;`, without a single packet leaving the
// container. The dashboard therefore showed perfect uptime for
// integrations that may have been broken for months.
//
// [OP-417] The job measures reachability now. What is recorded is the
// result of the request (mocked here), never a fixed "healthy"; connectors
// without a base URL are skipped and nothing is written for them.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { chainable, makeMockDb, type MockDb } from "../helpers/mock-db";

let mockDb: MockDb;
const reach = vi.hoisted(() => ({ check: vi.fn() }));

vi.mock("@grc/db", () => ({
  get db() {
    return mockDb;
  },
  get baseClient() {
    return undefined;
  },
  evidenceConnector: {
    id: "x",
    orgId: "x",
    status: "x",
    deletedAt: "x",
    baseUrl: "x",
  },
  connectorHealthCheck: {},
}));

vi.mock("@grc/shared/lib/connector-reachability", () => ({
  checkConnectorReachability: reach.check,
}));

describe("connectorHealthMonitor (S14-02, OP-417)", () => {
  beforeEach(() => {
    mockDb = makeMockDb();
    reach.check.mockReset();
  });

  it("does nothing when no connector is active", async () => {
    mockDb.select.mockReturnValue(chainable([]));
    const { connectorHealthMonitor } =
      await import("../../src/crons/connector-health-monitor");
    await expect(connectorHealthMonitor()).resolves.toEqual({
      activeConnectors: 0,
      checked: 0,
      unhealthy: 0,
      skipped: 0,
    });
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("skips a connector without a base URL and writes nothing for it", async () => {
    mockDb.select.mockReturnValue(
      chainable([{ id: "c1", orgId: "o1", baseUrl: null }]),
    );
    const { connectorHealthMonitor } =
      await import("../../src/crons/connector-health-monitor");
    await expect(connectorHealthMonitor()).resolves.toMatchObject({
      checked: 0,
      skipped: 1,
    });
    expect(reach.check).not.toHaveBeenCalled();
    expect(mockDb.insert).not.toHaveBeenCalled();
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("records the measured result, including an unhealthy one", async () => {
    mockDb.select.mockReturnValue(
      chainable([
        { id: "c1", orgId: "o1", baseUrl: "https://api.example.test" },
      ]),
    );
    reach.check.mockResolvedValue({
      status: "unhealthy",
      responseTimeMs: 10_000,
      httpStatus: null,
      error: "The operation was aborted due to timeout",
    });
    const { connectorHealthMonitor } =
      await import("../../src/crons/connector-health-monitor");
    await expect(connectorHealthMonitor()).resolves.toMatchObject({
      checked: 1,
      unhealthy: 1,
    });
    expect(reach.check).toHaveBeenCalledWith("https://api.example.test");
    expect(mockDb.insert).toHaveBeenCalledTimes(1);
    expect(mockDb.update).toHaveBeenCalledTimes(1);
  });
});
