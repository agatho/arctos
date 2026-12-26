import { describe, expect, it } from "vitest";

import {
  devopsDashboardFigures,
  identityDashboardFigures,
} from "@/lib/connector-dashboard";

const devops = (
  resourceName: string,
  testCategory: string,
  status: string,
  severity = "medium",
) => ({
  configId: "c1",
  testCategory,
  resourceType: "repository",
  resourceName,
  status,
  severity,
});

describe("devopsDashboardFigures", () => {
  it("counts only the latest result per repository and check", () => {
    // Newest first: the repaired repository passes now, its old failure
    // from the previous run must not count.
    const figures = devopsDashboardFigures([
      devops("api", "branch_protection", "pass"),
      devops("web", "branch_protection", "pass"),
      devops("web", "secret_scanning", "fail", "critical"),
      devops("api", "branch_protection", "fail", "critical"),
      devops("web", "branch_protection", "pass"),
      devops("web", "secret_scanning", "fail", "critical"),
    ]);
    expect(figures.repositoriesMonitored).toBe(2);
    expect(figures.branchProtectionRate).toBe(100);
    expect(figures.secretScanningEnabled).toBe(0);
    expect(figures.criticalFindings).toBe(1);
  });

  it("is all zero without results", () => {
    expect(devopsDashboardFigures([])).toEqual({
      repositoriesMonitored: 0,
      branchProtectionRate: 0,
      codeReviewCoverage: 0,
      secretScanningEnabled: 0,
      criticalFindings: 0,
    });
  });
});

const identity = (
  testCategory: string,
  totalUsers: number,
  nonCompliantUsers: number,
  complianceRate: string,
  configId = "c1",
) => ({
  configId,
  testCategory,
  totalUsers,
  nonCompliantUsers,
  complianceRate,
});

describe("identityDashboardFigures", () => {
  it("does not add up the same accounts over several runs", () => {
    const figures = identityDashboardFigures([
      identity("privileged_accounts", 14, 1, "92.86"),
      identity("stale_accounts", 240, 3, "98.75"),
      identity("mfa_enforcement", 240, 12, "95.00"),
      identity("stale_accounts", 238, 3, "98.74"),
      identity("mfa_enforcement", 238, 40, "83.19"),
    ]);
    expect(figures.staleAccounts).toBe(3);
    expect(figures.mfaComplianceRate).toBe(95);
    // Not the 14 accounts of the newest row, a check of a subset.
    expect(figures.totalUsers).toBe(240);
  });

  it("adds up separate identity sources", () => {
    const figures = identityDashboardFigures([
      identity("stale_accounts", 100, 2, "98.00", "c1"),
      identity("stale_accounts", 50, 5, "90.00", "c2"),
    ]);
    expect(figures.staleAccounts).toBe(7);
    expect(figures.totalUsers).toBe(150);
  });
});
