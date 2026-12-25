// AI-Act FRIA (Art. 27) + Post-Market Incident Reporting (Art. 73)
//
// Reference: docs/assessment-plans/04-aiact-assessment-plan.md §6.1-6.2.

// ─── Art. 27 FRIA Determination ───────────────────────────────
//
// A fundamental rights impact assessment is MANDATORY for:
// - public-sector deployers of high-risk systems
// - high-risk systems under Annex III points 5(b), 5(c): credit, life/health insurance
// - Annex III point 8: law enforcement
// For other high-risk systems: strongly recommended but not mandatory.

export type DeployerType = "public_sector" | "private_sector";

export interface FriaDetermination {
  riskClassification: "high" | "limited" | "minimal" | "unacceptable";
  deployerType: DeployerType;
  annexIIICategory: string | null;
  isCreditScoring: boolean;
  isLifeHealthInsurance: boolean;
  isLawEnforcement: boolean;
}

export interface FriaRequirementResult {
  isFriaRequired: boolean;
  /** English text of `reasonCode`. */
  reason: string;
  reasonCode:
    | "not_high_risk"
    | "public_sector"
    | "credit_insurance"
    | "law_enforcement"
    | "outside_mandatory_scope";
  recommendationLevel: "mandatory" | "recommended" | "not_required";
}

export function determineFriaRequirement(
  ctx: FriaDetermination,
): FriaRequirementResult {
  if (ctx.riskClassification !== "high") {
    return {
      isFriaRequired: false,
      reasonCode: "not_high_risk",
      reason: "A FRIA is only needed for high-risk systems.",
      recommendationLevel: "not_required",
    };
  }

  if (ctx.deployerType === "public_sector") {
    return {
      isFriaRequired: true,
      reasonCode: "public_sector",
      reason:
        "Public-sector deployer + high risk = FRIA mandatory (Art. 27 (1) (a)).",
      recommendationLevel: "mandatory",
    };
  }

  if (ctx.isCreditScoring || ctx.isLifeHealthInsurance) {
    return {
      isFriaRequired: true,
      reasonCode: "credit_insurance",
      reason: "Annex III point 5(b)/5(c) (credit, insurance) = FRIA mandatory.",
      recommendationLevel: "mandatory",
    };
  }

  if (ctx.isLawEnforcement) {
    return {
      isFriaRequired: true,
      reasonCode: "law_enforcement",
      reason: "Annex III point 8 law enforcement = FRIA mandatory.",
      recommendationLevel: "mandatory",
    };
  }

  return {
    isFriaRequired: false,
    reasonCode: "outside_mandatory_scope",
    reason:
      "High risk, but outside the mandatory scope. A FRIA is recommended but not mandatory.",
    recommendationLevel: "recommended",
  };
}

// ─── FRIA Quality Assessment ──────────────────────────────────

export type FundamentalRight =
  | "dignity"
  | "equality_non_discrimination"
  | "privacy_data_protection"
  | "freedom_expression"
  | "freedom_assembly"
  | "freedom_movement"
  | "access_to_justice"
  | "workers_rights"
  | "consumer_protection"
  | "child_protection";

export interface FriaRightAssessment {
  right: FundamentalRight;
  impact: "high" | "medium" | "low" | "negligible";
  mitigation: string;
  residualRisk: "high" | "medium" | "low" | "negligible";
}

export interface FriaQualityInput {
  rightsAssessed: FriaRightAssessment[];
  hasDiscriminationAnalysis: boolean;
  hasDataProtectionImpact: boolean;
  hasAccessToJusticeAnalysis: boolean;
  hasAffectedPersonsConsultation: boolean;
  hasOverallImpactStatement: boolean;
  hasMitigationMeasuresDocumented: boolean;
}

export interface FriaQualityResult {
  rightsCoverage: number; // % of 10 core rights
  qualityChecksPercent: number;
  hasHighResidualRisk: boolean;
  highResidualRights: FundamentalRight[];
  missing: string[];
  isApprovable: boolean;
}

const CORE_RIGHTS: FundamentalRight[] = [
  "dignity",
  "equality_non_discrimination",
  "privacy_data_protection",
  "freedom_expression",
  "freedom_assembly",
  "freedom_movement",
  "access_to_justice",
  "workers_rights",
  "consumer_protection",
  "child_protection",
];

export function assessFriaQuality(input: FriaQualityInput): FriaQualityResult {
  const assessedRights = new Set(input.rightsAssessed.map((r) => r.right));
  const rightsCoverage = Math.round(
    (assessedRights.size / CORE_RIGHTS.length) * 100,
  );

  const qualityChecks: Array<[boolean, string]> = [
    [input.hasDiscriminationAnalysis, "discrimination_analysis"],
    [input.hasDataProtectionImpact, "data_protection_impact"],
    [input.hasAccessToJusticeAnalysis, "access_to_justice_analysis"],
    [input.hasAffectedPersonsConsultation, "affected_persons_consultation"],
    [input.hasOverallImpactStatement, "overall_impact_statement"],
    [input.hasMitigationMeasuresDocumented, "mitigation_measures"],
  ];
  const passed = qualityChecks.filter(([v]) => v).length;
  const missing = qualityChecks.filter(([v]) => !v).map(([, k]) => k);
  const qualityChecksPercent = Math.round(
    (passed / qualityChecks.length) * 100,
  );

  const highResidualRights = input.rightsAssessed
    .filter((r) => r.residualRisk === "high")
    .map((r) => r.right);

  const hasHighResidualRisk = highResidualRights.length > 0;

  // Approvable = >=5 rights covered, all 6 quality-checks, no high residual risk
  const isApprovable =
    assessedRights.size >= 5 &&
    passed === qualityChecks.length &&
    !hasHighResidualRisk;

  return {
    rightsCoverage,
    qualityChecksPercent,
    hasHighResidualRisk,
    highResidualRights,
    missing,
    isApprovable,
  };
}

// ─── Art. 73 Post-Market Incident Reporting ───────────────────
//
// Art. 73 deadlines:
// - Serious incident: 15 days after becoming aware, to the market surveillance authority
// - Widespread infringement: 2 days
// - Serious + widespread: 2 days
// - Death / serious damage to health: IMMEDIATELY but <=2 days

export interface IncidentClassification {
  resultedInDeath: boolean;
  resultedInSeriousHealthDamage: boolean;
  isWidespreadInfringement: boolean; // affects several persons
  violatesUnionLaw: boolean;
  affectsCriticalInfrastructure: boolean;
  affectedPersonsCount: number;
}

export interface IncidentDeadlineResult {
  isSerious: boolean;
  notificationDeadlineDays: number;
  notificationDeadlineHours: number;
  /** Also the code of `reasoning`. */
  deadlineCategory:
    "immediate_2d" | "widespread_2d" | "serious_15d" | "not_reportable";
  /** English text of `deadlineCategory`. */
  reasoning: string;
}

export function classifyIncidentDeadline(
  incident: IncidentClassification,
  detectedAt: Date,
): IncidentDeadlineResult & { deadlineAt: Date } {
  // Immediate 2-day for death / serious damage
  if (incident.resultedInDeath || incident.resultedInSeriousHealthDamage) {
    const deadline = new Date(detectedAt.getTime() + 2 * 24 * 60 * 60 * 1000);
    return {
      isSerious: true,
      notificationDeadlineDays: 2,
      notificationDeadlineHours: 48,
      deadlineCategory: "immediate_2d",
      reasoning:
        "Death or serious damage to health: notify immediately, target <= 2 days.",
      deadlineAt: deadline,
    };
  }

  // Widespread infringement: 2 days
  if (
    incident.isWidespreadInfringement ||
    incident.affectedPersonsCount > 100
  ) {
    const deadline = new Date(detectedAt.getTime() + 2 * 24 * 60 * 60 * 1000);
    return {
      isSerious: true,
      notificationDeadlineDays: 2,
      notificationDeadlineHours: 48,
      deadlineCategory: "widespread_2d",
      reasoning:
        "Widespread infringement or > 100 affected persons: 2-day deadline.",
      deadlineAt: deadline,
    };
  }

  // Serious but not widespread: 15 days
  const isSerious =
    incident.violatesUnionLaw ||
    incident.affectsCriticalInfrastructure ||
    incident.affectedPersonsCount > 0;

  if (isSerious) {
    const deadline = new Date(detectedAt.getTime() + 15 * 24 * 60 * 60 * 1000);
    return {
      isSerious: true,
      notificationDeadlineDays: 15,
      notificationDeadlineHours: 360,
      deadlineCategory: "serious_15d",
      reasoning:
        "Serious incident: 15-day deadline to the market surveillance authority.",
      deadlineAt: deadline,
    };
  }

  return {
    isSerious: false,
    notificationDeadlineDays: 0,
    notificationDeadlineHours: 0,
    deadlineCategory: "not_reportable",
    reasoning:
      "Not classified as serious or widespread: no reporting obligation.",
    deadlineAt: detectedAt,
  };
}

// ─── Incident Overdue-Check ───────────────────────────────────

export interface AiActIncidentSnapshot {
  detectedAt: Date;
  authorityNotifiedAt: Date | null;
  deadlineAt: Date;
  isSerious: boolean;
}

export interface IncidentOverdueResult {
  isNotified: boolean;
  isOverdue: boolean;
  hoursUntilDeadline: number | null;
  hoursOverdue: number | null;
  escalationLevel: "none" | "approaching" | "overdue" | "critical_overdue";
}

export function checkIncidentOverdue(
  status: AiActIncidentSnapshot,
  now: Date = new Date(),
): IncidentOverdueResult {
  const isNotified = status.authorityNotifiedAt !== null;

  if (isNotified) {
    return {
      isNotified: true,
      isOverdue: false,
      hoursUntilDeadline: null,
      hoursOverdue: null,
      escalationLevel: "none",
    };
  }

  const msDiff = status.deadlineAt.getTime() - now.getTime();
  const hoursDiff = msDiff / (1000 * 60 * 60);

  if (hoursDiff > 24) {
    return {
      isNotified: false,
      isOverdue: false,
      hoursUntilDeadline: Math.round(hoursDiff),
      hoursOverdue: null,
      escalationLevel: "none",
    };
  }

  if (hoursDiff > 0) {
    return {
      isNotified: false,
      isOverdue: false,
      hoursUntilDeadline: Math.round(hoursDiff),
      hoursOverdue: null,
      escalationLevel: "approaching",
    };
  }

  const overdue = Math.round(-hoursDiff);
  return {
    isNotified: false,
    isOverdue: true,
    hoursUntilDeadline: 0,
    hoursOverdue: overdue,
    escalationLevel: overdue > 48 ? "critical_overdue" : "overdue",
  };
}
