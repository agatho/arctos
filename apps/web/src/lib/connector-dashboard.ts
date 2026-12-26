// Figures of the DevOps and identity connector dashboards.
//
// Both dashboards used to compute their figures over the newest 100 (or 50)
// result rows as they came: every run of the same check counted again. Two
// runs with the same three stale accounts showed six, and a repository
// whose branch protection had been repaired still pulled the rate down with
// its old failure. A figure describes the present state, so only the latest
// result per checked thing counts.

/** The first row per key; rows must be ordered newest first. */
function latestPer<T>(rows: readonly T[], key: (row: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const row of rows) {
    const k = key(row);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(row);
  }
  return out;
}

const rate = (passed: number, total: number) =>
  total > 0 ? Math.round((passed / total) * 100) : 0;

interface DevopsRow {
  configId: string;
  testCategory: string;
  resourceType: string | null;
  resourceName: string | null;
  status: string;
  severity: string | null;
}

/** DevOps dashboard figures from results ordered newest first. */
export function devopsDashboardFigures(rows: readonly DevopsRow[]) {
  const latest = latestPer(
    rows,
    (r) =>
      `${r.configId}|${r.resourceType ?? ""}|${r.resourceName ?? ""}|${r.testCategory}`,
  );
  const repos = latest.filter((r) => r.resourceType === "repository");
  const of = (category: string) =>
    repos.filter((r) => r.testCategory === category);
  const passed = (list: DevopsRow[]) =>
    list.filter((r) => r.status === "pass").length;
  const branchProtection = of("branch_protection");
  const codeReview = of("code_review");
  return {
    repositoriesMonitored: new Set(
      repos.map((r) => `${r.configId}|${r.resourceName ?? ""}`),
    ).size,
    branchProtectionRate: rate(
      passed(branchProtection),
      branchProtection.length,
    ),
    codeReviewCoverage: rate(passed(codeReview), codeReview.length),
    secretScanningEnabled: passed(of("secret_scanning")),
    criticalFindings: latest.filter(
      (r) => r.severity === "critical" && r.status === "fail",
    ).length,
  };
}

interface IdentityRow {
  configId: string;
  testCategory: string;
  totalUsers: number;
  nonCompliantUsers: number;
  complianceRate: string | number | null;
}

/** Identity dashboard figures from results ordered newest first. */
export function identityDashboardFigures(rows: readonly IdentityRow[]) {
  const latest = latestPer(rows, (r) => `${r.configId}|${r.testCategory}`);
  const mfa = latest.filter((r) => r.testCategory === "mfa_enforcement");
  const stale = latest.filter((r) => r.testCategory === "stale_accounts");
  // A check may look at a subset (privileged roles, guests): the directory
  // size of a source is the largest population any of its checks covered.
  const usersPerConfig = new Map<string, number>();
  for (const r of latest) {
    usersPerConfig.set(
      r.configId,
      Math.max(usersPerConfig.get(r.configId) ?? 0, r.totalUsers),
    );
  }
  return {
    totalUsers: [...usersPerConfig.values()].reduce((s, n) => s + n, 0),
    mfaComplianceRate:
      mfa.length > 0
        ? Math.round(
            mfa.reduce((s, r) => s + Number(r.complianceRate ?? 0), 0) /
              mfa.length,
          )
        : 0,
    staleAccounts: stale.reduce((s, r) => s + r.nonCompliantUsers, 0),
  };
}
