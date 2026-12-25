// AI-Act Conformity-Assessment + CE-Marking (Art. 43, 47, 48)
//
// Reference: docs/assessment-plans/04-aiact-assessment-plan.md §5.1-5.2.
//
// Art. 43 conformity assessment procedures:
// - Annex VI: internal control (self-assessment) -- default for many high-risk
// - Annex VII: third-party conformity with a notified body -- mandatory for
//   individual Annex III categories (biometrics etc.)

import {
  aiActNotice,
  aiActNoticeMessages,
  type AiActNotice,
} from "./aiact-system";

export type ConformityProcedure = "annex_vi" | "annex_vii";

export type AnnexIIICategory =
  | "biometric"
  | "critical_infra"
  | "education"
  | "employment"
  | "essential_services"
  | "law_enforcement"
  | "migration_border"
  | "justice";

/**
 * Decides which conformity procedure applies.
 * Biometric + law enforcement usually require Annex VII (notified body).
 * Other Annex III categories can use Annex VI.
 */
export function selectConformityProcedure(
  category: AnnexIIICategory,
  hasHarmonisedStandardCompliance: boolean,
): ConformityProcedure {
  // Biometrics stand-alone systems -> Annex VII mandatory
  if (category === "biometric") return "annex_vii";

  // Law enforcement with individual risk -> Annex VII
  if (category === "law_enforcement") return "annex_vii";

  // All others: if harmonised standards are fully implemented -> Annex VI suffices.
  return hasHarmonisedStandardCompliance ? "annex_vi" : "annex_vii";
}

// ─── Conformity-Requirement-Checklist ─────────────────────────

export interface ConformityRequirement {
  requirementId: string;
  description: string;
  status: "not_assessed" | "pass" | "fail" | "partial" | "not_applicable";
  evidence: string | null;
  notes: string | null;
}

export interface ConformityChecklistResult {
  totalRequirements: number;
  passCount: number;
  failCount: number;
  partialCount: number;
  naCount: number;
  notAssessedCount: number;
  coveragePercent: number;
  readyForDecision: boolean;
  overallResult: "pass" | "fail" | "conditional" | "pending";
}

export function evaluateConformityChecklist(
  requirements: ConformityRequirement[],
): ConformityChecklistResult {
  const total = requirements.length;
  const pass = requirements.filter((r) => r.status === "pass").length;
  const fail = requirements.filter((r) => r.status === "fail").length;
  const partial = requirements.filter((r) => r.status === "partial").length;
  const na = requirements.filter((r) => r.status === "not_applicable").length;
  const notAssessed = requirements.filter(
    (r) => r.status === "not_assessed",
  ).length;

  const applicable = total - na;
  const coveragePercent =
    applicable > 0
      ? Math.round(((pass + fail + partial) / applicable) * 100)
      : 100;

  const readyForDecision = notAssessed === 0;

  let overallResult: ConformityChecklistResult["overallResult"] = "pending";
  if (!readyForDecision) {
    overallResult = "pending";
  } else if (fail > 0) {
    overallResult = "fail";
  } else if (partial > 0) {
    overallResult = "conditional";
  } else {
    overallResult = "pass";
  }

  return {
    totalRequirements: total,
    passCount: pass,
    failCount: fail,
    partialCount: partial,
    naCount: na,
    notAssessedCount: notAssessed,
    coveragePercent,
    readyForDecision,
    overallResult,
  };
}

// ─── CE-Marking-Gate ──────────────────────────────────────────
//
// CE marking may only be affixed if:
// 1. Conformity assessment completed (overallResult = pass or conditional-with-plan)
// 2. Declaration of conformity signed
// 3. Technical documentation complete (Annex IV >= 9/9)
// 4. For Annex VII: notified body certificate present
// 5. System registered in the EU database
// 6. Post-market monitoring plan exists

export interface CeMarkingGateContext {
  conformityResult: "pass" | "fail" | "conditional" | "pending";
  procedure: ConformityProcedure;
  hasSignedDeclarationOfConformity: boolean;
  annexIvSectionsCompleted: number;
  hasNotifiedBodyCertificate: boolean;
  registeredInEuDatabase: boolean;
  hasPostMarketMonitoringPlan: boolean;
  certificateValidUntil: Date | null;
}

export interface CeMarkingGateResult {
  canAffixCeMarking: boolean;
  /** English texts of `blockerItems`. */
  blockers: string[];
  /** English texts of `warningItems`. */
  warnings: string[];
  blockerItems: AiActNotice[];
  warningItems: AiActNotice[];
  certificateExpiresInDays: number | null;
}

export function validateCeMarkingGate(
  ctx: CeMarkingGateContext,
): CeMarkingGateResult {
  const blockerItems: AiActNotice[] = [];
  const warningItems: AiActNotice[] = [];

  if (ctx.conformityResult === "fail") {
    blockerItems.push(
      aiActNotice(
        "ce_conformity_failed",
        "Conformity assessment result is fail: CE marking is not permitted.",
      ),
    );
  }
  if (ctx.conformityResult === "pending") {
    blockerItems.push(
      aiActNotice(
        "ce_conformity_pending",
        "The conformity assessment has not been completed yet.",
      ),
    );
  }
  if (ctx.conformityResult === "conditional") {
    warningItems.push(
      aiActNotice(
        "ce_conformity_conditional",
        "Conformity assessment is conditional: CE marking only with a completed action plan.",
      ),
    );
  }
  if (!ctx.hasSignedDeclarationOfConformity) {
    blockerItems.push(
      aiActNotice(
        "ce_declaration_unsigned",
        "Declaration of conformity not signed (Art. 47).",
      ),
    );
  }
  if (ctx.annexIvSectionsCompleted < 9) {
    blockerItems.push(
      aiActNotice(
        "ce_annex_iv_incomplete",
        `Annex IV only ${ctx.annexIvSectionsCompleted}/9 sections complete (Art. 11).`,
        { completed: ctx.annexIvSectionsCompleted },
      ),
    );
  }
  if (ctx.procedure === "annex_vii" && !ctx.hasNotifiedBodyCertificate) {
    blockerItems.push(
      aiActNotice(
        "ce_notified_body_certificate_missing",
        "The Annex VII procedure requires a notified body certificate.",
      ),
    );
  }
  if (!ctx.registeredInEuDatabase) {
    blockerItems.push(
      aiActNotice(
        "ce_not_registered_eu_database",
        "System not registered in the EU database (Art. 49).",
      ),
    );
  }
  if (!ctx.hasPostMarketMonitoringPlan) {
    blockerItems.push(
      aiActNotice(
        "ce_post_market_plan_missing",
        "Post-market monitoring plan missing (Art. 72).",
      ),
    );
  }

  let certificateExpiresInDays: number | null = null;
  if (ctx.certificateValidUntil) {
    certificateExpiresInDays = Math.floor(
      (ctx.certificateValidUntil.getTime() - Date.now()) /
        (1000 * 60 * 60 * 24),
    );
    if (certificateExpiresInDays < 0) {
      blockerItems.push(
        aiActNotice(
          "ce_certificate_expired",
          "The notified body certificate has expired.",
        ),
      );
    } else if (certificateExpiresInDays < 90) {
      warningItems.push(
        aiActNotice(
          "ce_certificate_expiring",
          `The notified body certificate expires in ${certificateExpiresInDays} days: start a re-assessment.`,
          { days: certificateExpiresInDays },
        ),
      );
    }
  }

  return {
    canAffixCeMarking:
      blockerItems.length === 0 && ctx.conformityResult !== "fail",
    blockers: aiActNoticeMessages(blockerItems),
    warnings: aiActNoticeMessages(warningItems),
    blockerItems,
    warningItems,
    certificateExpiresInDays,
  };
}

// ─── Post-Market-Monitoring-Plan-Quality ──────────────────────

export interface PostMarketPlanQuality {
  hasDataCollectionProcess: boolean;
  hasPerformanceMetricsTracking: boolean;
  hasDriftDetection: boolean;
  hasIncidentReportingChannel: boolean;
  hasCorrectiveActionProcess: boolean;
  hasProviderFeedbackLoop: boolean;
  reviewFrequencyDays: number;
}

export interface PostMarketPlanResult {
  completenessPercent: number;
  isAdequate: boolean;
  missing: string[];
  /** English texts of `warningItems`. */
  warnings: string[];
  warningItems: AiActNotice[];
}

export function assessPostMarketPlan(
  plan: PostMarketPlanQuality,
): PostMarketPlanResult {
  const checks: Array<[boolean, string]> = [
    [plan.hasDataCollectionProcess, "data_collection_process"],
    [plan.hasPerformanceMetricsTracking, "performance_metrics_tracking"],
    [plan.hasDriftDetection, "drift_detection"],
    [plan.hasIncidentReportingChannel, "incident_reporting_channel"],
    [plan.hasCorrectiveActionProcess, "corrective_action_process"],
    [plan.hasProviderFeedbackLoop, "provider_feedback_loop"],
  ];
  const passed = checks.filter(([v]) => v).length;
  const missing = checks.filter(([v]) => !v).map(([, k]) => k);
  const completenessPercent = Math.round((passed / checks.length) * 100);

  const warningItems: AiActNotice[] = [];
  if (plan.reviewFrequencyDays > 365) {
    warningItems.push(
      aiActNotice(
        "pmm_review_frequency_too_low",
        "Review frequency > 365d: annual reviews are the minimum.",
      ),
    );
  }
  if (plan.reviewFrequencyDays < 1) {
    warningItems.push(
      aiActNotice(
        "pmm_review_frequency_invalid",
        "Review frequency invalid (<1d).",
      ),
    );
  }

  // Adequate = all 6 processes present + review <= 365d
  const isAdequate =
    passed === checks.length &&
    plan.reviewFrequencyDays <= 365 &&
    plan.reviewFrequencyDays >= 1;

  return {
    completenessPercent,
    isAdequate,
    missing,
    warnings: aiActNoticeMessages(warningItems),
    warningItems,
  };
}
