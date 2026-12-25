// Sprint 40: ICS Advanced Types

/** [OP-483] A connector as the API answers it; the credential stays sealed. */
export interface CCMConnector {
  id: string;
  orgId: string;
  name: string;
  connectorType: "custom_api";
  config: { url: string; authHeaderName?: string };
  hasCredential: boolean;
  targetControlIds: string[];
  schedule: "hourly" | "daily" | "weekly";
  evaluationRules: Array<{
    field: string;
    operator: "gte" | "lte" | "eq" | "ne" | "contains" | "not_contains";
    expectedValue: string | number | boolean;
  }>;
  isActive: boolean;
  lastRunAt: string | null;
  lastRunStatus: string | null;
  createdAt: string;
}

export interface CCMEvidence {
  id: string;
  connectorId: string;
  controlId: string;
  collectedAt: string;
  rawData: Record<string, unknown>;
  evaluationResult: "pass" | "fail" | "degraded" | "error";
  evaluationDetail?: string;
  score?: number;
}

export interface CCMDashboardData {
  totalMonitored: number;
  passCount: number;
  failCount: number;
  degradedCount: number;
  errorCount: number;
  /** [OP-472] Targeted by an active connector, no evidence collected yet. */
  pendingCount: number;
  /** [OP-472] Latest evidence older than its connector's schedule allows. */
  staleCount: number;
  connectors: {
    total: number;
    active: number;
    /** Last run ended in an error. */
    failing: number;
    /** Active, but the last run is older than twice its schedule. */
    overdue: number;
  };
  controls: Array<{
    controlId: string;
    controlTitle: string;
    /** pass | fail | degraded | error | pending */
    latestResult: string;
    latestScore: number;
    trendDirection: "improving" | "stable" | "declining";
    collectedAt: string | null;
    isStale: boolean;
  }>;
}

export interface SOXScope {
  id: string;
  fiscalYear: number;
  status: "draft" | "finalized" | "approved";
  inScopeProcessIds: string[];
  inScopeAccounts: Array<{
    name: string;
    significance: string;
    balance?: number;
  }>;
}

export interface SOXWalkthrough {
  id: string;
  controlId: string;
  fiscalYear: number;
  narrative: string;
  controlDesignEffective?: boolean;
  performedBy?: string;
  reviewedBy?: string;
}

export interface ControlDeficiency {
  id: string;
  controlId: string;
  title: string;
  classification: "deficiency" | "significant_deficiency" | "material_weakness";
  remediationStatus:
    "open" | "in_progress" | "remediated" | "retesting" | "closed" | "accepted";
  rootCauseMethod?: string;
  rootCause?: string;
  remediationDeadline?: string;
  retestResult?: "pass" | "fail";
}

export interface ControlLibraryEntry {
  id: string;
  controlRef: string;
  title: Record<string, string>;
  description: Record<string, string>;
  category: string;
  controlType: string;
  frequency?: string;
  automatable: boolean;
  frameworkMappings: Array<{ framework: string; controlRef: string }>;
}

export interface ThreeLinesDashboard {
  firstLine: { controlCount: number; processCount: number; riskCount: number };
  secondLine: { controlCount: number; processCount: number; riskCount: number };
  thirdLine: { controlCount: number; processCount: number; riskCount: number };
  unassigned: { controlCount: number; processCount: number; riskCount: number };
  coverageGaps: Array<{
    entityType: string;
    entityId: string;
    entityTitle: string;
    gapType: string;
  }>;
}

export interface SOXTestingPlan {
  fiscalYear: number;
  controls: Array<{
    controlId: string;
    controlTitle: string;
    frequency: string;
    sampleSize: number;
    walkthroughComplete: boolean;
    testingComplete: boolean;
  }>;
}
