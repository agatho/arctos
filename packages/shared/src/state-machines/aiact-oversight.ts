// AI-Act Logging + Human-Oversight + Transparency (Art. 12, 14, 26, 50)
//
// Reference: docs/assessment-plans/04-aiact-assessment-plan.md §4.1-4.3.

import {
  aiActNotice,
  aiActNoticeMessages,
  type AiActNotice,
} from "./aiact-system";

// ─── Art. 12 Auto-Logging Capabilities ────────────────────────

export type LogCategory =
  | "input_data"
  | "output_decision"
  | "user_interaction"
  | "performance_metric"
  | "incident"
  | "model_version_change";

export interface LoggingCapabilityContext {
  /** The system generates logs automatically */
  hasAutomaticLogging: boolean;
  /** Categories that are logged */
  loggedCategories: LogCategory[];
  /** Retention period for logs in days */
  logRetentionDays: number;
  /** Logs are tamper-evident (hash chain / WORM) */
  tamperEvidentStorage: boolean;
  /** Logs can be exported for authorities */
  logsExportable: boolean;
}

export interface LoggingCapabilityResult {
  coveragePercent: number;
  meetsMinimumRequirement: boolean;
  missingCategories: LogCategory[];
  /** English texts of `issueItems`. */
  issues: string[];
  issueItems: AiActNotice[];
}

const REQUIRED_LOG_CATEGORIES: LogCategory[] = [
  "input_data",
  "output_decision",
  "user_interaction",
  "performance_metric",
  "incident",
  "model_version_change",
];

const MIN_LOG_RETENTION_DAYS = 180; // 6 months minimum for high-risk

export function assessLoggingCapability(
  ctx: LoggingCapabilityContext,
): LoggingCapabilityResult {
  const missing = REQUIRED_LOG_CATEGORIES.filter(
    (c) => !ctx.loggedCategories.includes(c),
  );
  const coveragePercent = Math.round(
    ((REQUIRED_LOG_CATEGORIES.length - missing.length) /
      REQUIRED_LOG_CATEGORIES.length) *
      100,
  );

  const issueItems: AiActNotice[] = [];
  if (!ctx.hasAutomaticLogging)
    issueItems.push(
      aiActNotice(
        "logging_automatic_disabled",
        "Automatic logging disabled: Art. 12 violation.",
      ),
    );
  if (ctx.logRetentionDays < MIN_LOG_RETENTION_DAYS) {
    issueItems.push(
      aiActNotice(
        "logging_retention_too_short",
        `Retention ${ctx.logRetentionDays}d < ${MIN_LOG_RETENTION_DAYS}d minimum.`,
        { days: ctx.logRetentionDays, minimum: MIN_LOG_RETENTION_DAYS },
      ),
    );
  }
  if (!ctx.tamperEvidentStorage)
    issueItems.push(
      aiActNotice("logging_not_tamper_evident", "Logs not tamper-evident."),
    );
  if (!ctx.logsExportable)
    issueItems.push(
      aiActNotice(
        "logging_not_exportable",
        "Logs not exportable for authorities.",
      ),
    );
  if (missing.length > 0)
    issueItems.push(
      aiActNotice(
        "logging_missing_categories",
        `Missing log categories: ${missing.join(", ")}.`,
        { count: missing.length, categories: missing.join(", ") },
      ),
    );

  const meetsMinimumRequirement =
    ctx.hasAutomaticLogging &&
    ctx.logRetentionDays >= MIN_LOG_RETENTION_DAYS &&
    ctx.tamperEvidentStorage &&
    ctx.logsExportable &&
    missing.length === 0;

  return {
    coveragePercent,
    meetsMinimumRequirement,
    missingCategories: missing,
    issues: aiActNoticeMessages(issueItems),
    issueItems,
  };
}

// ─── Art. 14 Human-Oversight Design ───────────────────────────
//
// Art. 14 requires:
// - Understandable interpretation of outputs
// - Possibility to override
// - Stop function
// - Anti-automation-bias training for oversight personnel
// - Clear roles

export interface HumanOversightDesign {
  hasUnderstandableOutputs: boolean;
  hasOverrideCapability: boolean;
  hasStopFunction: boolean;
  hasAutomationBiasTraining: boolean;
  hasDefinedRoles: boolean;
  assignedOversightPersonnel: number; // how many people are qualified
  oversightFrequency: "continuous" | "periodic" | "on_demand" | "none";
}

export interface OversightAssessment {
  designCompleteness: number; // 0-100
  isAdequate: boolean;
  gaps: string[];
  /** English texts of `warningItems`. */
  warnings: string[];
  warningItems: AiActNotice[];
}

export function assessHumanOversight(
  design: HumanOversightDesign,
): OversightAssessment {
  const checks: Array<[boolean, string]> = [
    [design.hasUnderstandableOutputs, "understandable_outputs"],
    [design.hasOverrideCapability, "override_capability"],
    [design.hasStopFunction, "stop_function"],
    [design.hasAutomationBiasTraining, "automation_bias_training"],
    [design.hasDefinedRoles, "defined_roles"],
  ];
  const passed = checks.filter(([v]) => v).length;
  const gaps = checks.filter(([v]) => !v).map(([, k]) => k);
  const designCompleteness = Math.round((passed / checks.length) * 100);

  const warningItems: AiActNotice[] = [];
  if (design.assignedOversightPersonnel < 1) {
    warningItems.push(
      aiActNotice(
        "oversight_no_personnel",
        "At least one qualified oversight person is required.",
      ),
    );
  }
  if (design.assignedOversightPersonnel === 1) {
    warningItems.push(
      aiActNotice(
        "oversight_single_person",
        "Single-person oversight: no coverage when that person is absent. At least 2 are recommended.",
      ),
    );
  }
  if (design.oversightFrequency === "none") {
    warningItems.push(
      aiActNotice(
        "oversight_frequency_none",
        "oversightFrequency = none: Art. 14 violation for high-risk systems.",
      ),
    );
  }

  const isAdequate =
    passed === checks.length &&
    design.assignedOversightPersonnel >= 1 &&
    design.oversightFrequency !== "none";

  return {
    designCompleteness,
    isAdequate,
    gaps,
    warnings: aiActNoticeMessages(warningItems),
    warningItems,
  };
}

// ─── Art. 14 Oversight-Log-Quality ────────────────────────────

export interface OversightLogStats {
  totalLogs: number;
  overrideCount: number;
  interventionCount: number;
  monitoringCheckCount: number;
  highRiskLogsCount: number;
  daysSinceLastLog: number | null;
}

export interface OversightLogQuality {
  activityLevel: "dormant" | "low" | "regular" | "high";
  overrideRate: number; // overrides / total
  hasRecentActivity: boolean;
  /** English texts of `warningItems`. */
  warnings: string[];
  warningItems: AiActNotice[];
}

export function assessOversightLogQuality(
  stats: OversightLogStats,
): OversightLogQuality {
  const warningItems: AiActNotice[] = [];

  let activityLevel: OversightLogQuality["activityLevel"] = "dormant";
  if (stats.totalLogs === 0) {
    activityLevel = "dormant";
    warningItems.push(
      aiActNotice(
        "oversight_logs_none",
        "No oversight logs: the Art. 14 evidence is missing.",
      ),
    );
  } else if (stats.totalLogs < 5) {
    activityLevel = "low";
  } else if (stats.totalLogs < 30) {
    activityLevel = "regular";
  } else {
    activityLevel = "high";
  }

  const overrideRate =
    stats.totalLogs > 0 ? stats.overrideCount / stats.totalLogs : 0;
  if (overrideRate > 0.5) {
    warningItems.push(
      aiActNotice(
        "oversight_override_rate_high",
        "Override rate > 50 %: system outputs are corrected often. A model review is required.",
      ),
    );
  }

  const hasRecentActivity =
    stats.daysSinceLastLog !== null && stats.daysSinceLastLog <= 90;
  if (!hasRecentActivity && stats.totalLogs > 0) {
    warningItems.push(
      aiActNotice(
        "oversight_logs_stale",
        "Last oversight log is older than 90 days: is monitoring inactive?",
      ),
    );
  }

  return {
    activityLevel,
    overrideRate,
    hasRecentActivity,
    warnings: aiActNoticeMessages(warningItems),
    warningItems,
  };
}

// ─── Art. 26 Deployer-Duties ──────────────────────────────────
//
// Art. 26 requires of deployers:
// - Ensure Art. 14 human oversight
// - Use the system according to the instructions
// - Input data quality (as far as controllable)
// - Monitoring + risk reporting to the provider
// - Information of affected persons
// - DPIA (if relevant)
// - Log retention

export interface DeployerDutyContext {
  implementsHumanOversight: boolean;
  followsProviderInstructions: boolean;
  monitorsInputDataQuality: boolean;
  hasMonitoringProcess: boolean;
  hasReportingChannelToProvider: boolean;
  informsAffectedPersons: boolean;
  dpiaCompletedIfRequired: boolean;
  retainsLogs: boolean;
  dpiaRequired: boolean; // ctx-driven
}

export interface DeployerComplianceResult {
  compliancePercent: number;
  isCompliant: boolean;
  gaps: string[];
  criticalGaps: string[];
}

export function assessDeployerCompliance(
  ctx: DeployerDutyContext,
): DeployerComplianceResult {
  const checks: Array<[boolean, string, boolean]> = [
    [ctx.implementsHumanOversight, "human_oversight", true],
    [ctx.followsProviderInstructions, "follows_instructions", true],
    [ctx.monitorsInputDataQuality, "input_data_quality", false],
    [ctx.hasMonitoringProcess, "monitoring_process", true],
    [ctx.hasReportingChannelToProvider, "reporting_to_provider", false],
    [ctx.informsAffectedPersons, "affected_persons_info", false],
    [
      ctx.dpiaRequired ? ctx.dpiaCompletedIfRequired : true,
      "dpia_if_required",
      true,
    ],
    [ctx.retainsLogs, "retains_logs", true],
  ];

  const passed = checks.filter(([v]) => v).length;
  const gaps = checks.filter(([v]) => !v).map(([, k]) => k);
  const criticalGaps = checks
    .filter(([v, , critical]) => !v && critical)
    .map(([, k]) => k);

  return {
    compliancePercent: Math.round((passed / checks.length) * 100),
    isCompliant: gaps.length === 0,
    gaps,
    criticalGaps,
  };
}

// ─── Art. 50 Transparency-Disclosure (Chatbots, Deepfakes) ────

export type TransparencyObligationType =
  | "ai_interaction_disclosure" // the user must know they are interacting with AI
  | "emotion_recognition_disclosure"
  | "biometric_categorization_disclosure"
  | "deepfake_marking"
  | "ai_generated_content_marking";

export interface TransparencyContext {
  applicableObligations: TransparencyObligationType[];
  implementedDisclosures: TransparencyObligationType[];
  disclosureMethod:
    "pre_interaction" | "during_interaction" | "post_interaction" | null;
  userCanAcknowledge: boolean;
}

export interface TransparencyResult {
  covered: TransparencyObligationType[];
  missing: TransparencyObligationType[];
  coveragePercent: number;
  methodAppropriate: boolean;
  isCompliant: boolean;
}

export function assessTransparencyCoverage(
  ctx: TransparencyContext,
): TransparencyResult {
  const missing = ctx.applicableObligations.filter(
    (o) => !ctx.implementedDisclosures.includes(o),
  );
  const covered = ctx.applicableObligations.filter((o) =>
    ctx.implementedDisclosures.includes(o),
  );

  const coveragePercent =
    ctx.applicableObligations.length === 0
      ? 100
      : Math.round((covered.length / ctx.applicableObligations.length) * 100);

  // "pre_interaction" is the preferred moment; post_interaction comes too late
  const methodAppropriate =
    ctx.disclosureMethod === "pre_interaction" ||
    ctx.disclosureMethod === "during_interaction" ||
    ctx.applicableObligations.length === 0;

  const isCompliant = missing.length === 0 && methodAppropriate;

  return { covered, missing, coveragePercent, methodAppropriate, isCompliant };
}
