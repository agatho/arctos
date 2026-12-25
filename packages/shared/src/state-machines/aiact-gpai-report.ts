// AI-Act GPAI (Art. 51-55) + Annual-Report-Aggregation
//
// Reference: docs/assessment-plans/04-aiact-assessment-plan.md §7.1-7.2.

// ─── Art. 51 GPAI Systemic-Risk Classification ───────────────
//
// A GPAI model counts as systemic-risk if:
// - training compute > 10^25 FLOPs (Art. 51 (2))
// - the Commission designates it
// - high-impact capabilities (benchmarks)

export interface GpaiSystemicRiskContext {
  trainingComputeFlops: number | null; // 10^25 threshold
  commissionDesignated: boolean;
  hasHighImpactCapabilities: boolean;
  parametersCount: number | null;
  hasAdvancedReasoning: boolean;
  hasMultimodalCapabilities: boolean;
}

export interface GpaiSystemicRiskResult {
  isSystemic: boolean;
  /** English text; a page renders it from `tierLevel` and `triggers`. */
  reasoning: string;
  /** Also the code of `reasoning`. */
  tierLevel: "systemic" | "high_capability" | "standard";
  triggers: string[];
}

const SYSTEMIC_FLOPS_THRESHOLD = 1e25;
const HIGH_CAPABILITY_FLOPS = 1e24;

export function classifyGpaiSystemicRisk(
  ctx: GpaiSystemicRiskContext,
): GpaiSystemicRiskResult {
  const triggers: string[] = [];

  if (ctx.commissionDesignated) {
    triggers.push("commission_designation");
  }
  if (
    ctx.trainingComputeFlops !== null &&
    ctx.trainingComputeFlops >= SYSTEMIC_FLOPS_THRESHOLD
  ) {
    triggers.push(
      `training_compute_gte_${SYSTEMIC_FLOPS_THRESHOLD.toExponential()}_flops`,
    );
  }
  if (ctx.hasHighImpactCapabilities) {
    triggers.push("high_impact_capabilities");
  }

  if (triggers.length > 0) {
    return {
      isSystemic: true,
      tierLevel: "systemic",
      reasoning: `Systemic risk due to: ${triggers.join(", ")}. Art. 55 applies.`,
      triggers,
    };
  }

  // Near-systemic: compute > 10^24 FLOPs or advanced reasoning + multimodal
  const nearSystemic =
    (ctx.trainingComputeFlops !== null &&
      ctx.trainingComputeFlops >= HIGH_CAPABILITY_FLOPS) ||
    (ctx.hasAdvancedReasoning && ctx.hasMultimodalCapabilities);

  if (nearSystemic) {
    return {
      isSystemic: false,
      tierLevel: "high_capability",
      reasoning:
        "High capability, but no systemic-risk criterion is met. Monitoring is recommended.",
      triggers,
    };
  }

  return {
    isSystemic: false,
    tierLevel: "standard",
    reasoning: "Standard GPAI without systemic-risk indicators.",
    triggers,
  };
}

// ─── Art. 53 GPAI Provider Obligations ────────────────────────

export interface GpaiObligationContext {
  hasTechnicalDocumentation: boolean;
  hasTrainingDataSummary: boolean; // Art. 53 (1) (d)
  respectsCopyrightDirective: boolean; // Art. 53 (1) (c)
  downstreamProviderInfoShared: boolean;
  hasEuRepresentative: boolean; // Art. 54 for non-EU providers
  isNonEuProvider: boolean;
  /** Systemic-Risk specific: */
  isSystemic: boolean;
  hasModelEvaluations: boolean; // Art. 55 (1) (a)
  hasAdversarialTesting: boolean; // Art. 55 (1) (a)
  hasSystemicRiskAssessment: boolean; // Art. 55 (1) (b)
  hasIncidentReporting: boolean; // Art. 55 (1) (c)
  hasCybersecurityMeasures: boolean; // Art. 55 (1) (d)
}

export interface GpaiObligationResult {
  standardObligationsMet: number; // of 4 standard Art. 53 items
  systemicObligationsMet: number; // of 5 Art. 55 items (0 if not systemic)
  standardPercent: number;
  systemicPercent: number | null;
  missing: string[];
  isFullyCompliant: boolean;
}

export function assessGpaiObligations(
  ctx: GpaiObligationContext,
): GpaiObligationResult {
  const standardChecks: Array<[boolean, string]> = [
    [ctx.hasTechnicalDocumentation, "technical_documentation"],
    [ctx.hasTrainingDataSummary, "training_data_summary"],
    [ctx.respectsCopyrightDirective, "copyright_compliance"],
    [ctx.downstreamProviderInfoShared, "downstream_provider_info"],
  ];

  // EU representative only if non-EU provider
  if (ctx.isNonEuProvider) {
    standardChecks.push([ctx.hasEuRepresentative, "eu_representative"]);
  }

  const systemicChecks: Array<[boolean, string]> = ctx.isSystemic
    ? [
        [ctx.hasModelEvaluations, "model_evaluations"],
        [ctx.hasAdversarialTesting, "adversarial_testing"],
        [ctx.hasSystemicRiskAssessment, "systemic_risk_assessment"],
        [ctx.hasIncidentReporting, "incident_reporting"],
        [ctx.hasCybersecurityMeasures, "cybersecurity_measures"],
      ]
    : [];

  const standardPassed = standardChecks.filter(([v]) => v).length;
  const systemicPassed = systemicChecks.filter(([v]) => v).length;
  const missing = [
    ...standardChecks.filter(([v]) => !v).map(([, k]) => k),
    ...systemicChecks.filter(([v]) => !v).map(([, k]) => k),
  ];

  const standardPercent = Math.round(
    (standardPassed / standardChecks.length) * 100,
  );
  const systemicPercent =
    systemicChecks.length > 0
      ? Math.round((systemicPassed / systemicChecks.length) * 100)
      : null;

  const isFullyCompliant = missing.length === 0;

  return {
    standardObligationsMet: standardPassed,
    systemicObligationsMet: systemicPassed,
    standardPercent,
    systemicPercent,
    missing,
    isFullyCompliant,
  };
}

// ─── Annual AI-Act Compliance Report Aggregate ────────────────

export interface AnnualReportInput {
  year: number;
  systems: {
    total: number;
    byRisk: {
      unacceptable: number;
      high: number;
      limited: number;
      minimal: number;
    };
    compliant: number;
    nonCompliant: number;
    inAssessment: number;
  };
  conformityAssessments: {
    completed: number;
    passed: number;
    failed: number;
    pending: number;
  };
  incidents: {
    totalReported: number;
    seriousIncidents: number;
    overdueNotifications: number;
    averageTimeToNotifyHours: number | null;
  };
  fria: {
    required: number;
    completed: number;
    approved: number;
  };
  qms: {
    avgMaturity: number;
    readyForCe: number;
    notReadyForCe: number;
  };
  gpai: {
    total: number;
    systemic: number;
  };
  correctiveActions: {
    open: number;
    closed: number;
    overdue: number;
  };
}

/**
 * [OP-497] A finding or highlight as a code with parameters, so a document
 * or page can render it in its reader's language.
 *
 * [OP-506] The codes are the only form: the German sentences this function
 * used to build alongside them (`criticalFindings`, `highlights`, section
 * `narrative`) are gone. Texts live in `serverOutput.documents.aiActAnnual` of the
 * message catalogue (`findings.<code>`, `narrative.<section>`).
 */
export interface AnnualReportItem {
  code:
    | "unacceptableSystems"
    | "failedConformity"
    | "overdueNotifications"
    | "friaCoverage"
    | "overdueCorrectiveActions"
    | "qmsMaturity"
    | "correctiveClosure";
  params: Record<string, number>;
}

/**
 * [OP-506] A section's health score and the figures its sentence names
 * (`serverOutput.documents.aiActAnnual.narrative.<section>`).
 */
export interface AnnualReportSection {
  healthScore: number;
  params: Record<string, number>;
}

export interface AnnualReportResult {
  year: number;
  overallComplianceScore: number; // 0-100 aggregated
  criticalFindingItems: AnnualReportItem[];
  highlightItems: AnnualReportItem[];
  readyForSubmission: boolean;
  sections: {
    systems: AnnualReportSection;
    conformity: AnnualReportSection;
    incidents: AnnualReportSection;
    fria: AnnualReportSection;
    qms: AnnualReportSection;
    gpai: AnnualReportSection;
  };
}

export function computeAnnualReport(
  input: AnnualReportInput,
): AnnualReportResult {
  const criticalItems: AnnualReportItem[] = [];
  const highlightItems: AnnualReportItem[] = [];

  // Systems health
  const systemsTotal = input.systems.total || 1;
  const systemsHealth = Math.round(
    (input.systems.compliant / systemsTotal) * 100,
  );
  if (input.systems.byRisk.unacceptable > 0) {
    criticalItems.push({
      code: "unacceptableSystems",
      params: { count: input.systems.byRisk.unacceptable },
    });
  }

  // Conformity health
  const conformityTotal = input.conformityAssessments.completed || 1;
  const conformityHealth = Math.round(
    (input.conformityAssessments.passed / conformityTotal) * 100,
  );
  if (input.conformityAssessments.failed > 0) {
    criticalItems.push({
      code: "failedConformity",
      params: { count: input.conformityAssessments.failed },
    });
  }

  // Incidents health
  const incidentsHealth = input.incidents.overdueNotifications > 0 ? 30 : 100;
  if (input.incidents.overdueNotifications > 0) {
    criticalItems.push({
      code: "overdueNotifications",
      params: { count: input.incidents.overdueNotifications },
    });
  }

  // FRIA health
  const friaHealth =
    input.fria.required > 0
      ? Math.round((input.fria.completed / input.fria.required) * 100)
      : 100;
  if (friaHealth < 100 && input.fria.required > 0) {
    criticalItems.push({ code: "friaCoverage", params: { pct: friaHealth } });
  }

  // QMS health
  const qmsHealth = input.qms.avgMaturity;
  if (input.qms.avgMaturity >= 80) {
    highlightItems.push({
      code: "qmsMaturity",
      params: { pct: input.qms.avgMaturity },
    });
  }

  // GPAI health
  const gpaiHealth = input.gpai.total > 0 ? 90 : 100;

  // Overall compliance score = weighted average
  const weights = {
    systems: 0.25,
    conformity: 0.2,
    incidents: 0.15,
    fria: 0.15,
    qms: 0.15,
    gpai: 0.1,
  };
  const overallComplianceScore = Math.round(
    systemsHealth * weights.systems +
      conformityHealth * weights.conformity +
      incidentsHealth * weights.incidents +
      friaHealth * weights.fria +
      qmsHealth * weights.qms +
      gpaiHealth * weights.gpai,
  );

  if (input.correctiveActions.overdue > 0) {
    criticalItems.push({
      code: "overdueCorrectiveActions",
      params: { count: input.correctiveActions.overdue },
    });
  }
  if (input.correctiveActions.closed > input.correctiveActions.open * 2) {
    highlightItems.push({ code: "correctiveClosure", params: {} });
  }

  const readyForSubmission =
    criticalItems.length === 0 && overallComplianceScore >= 70;

  return {
    year: input.year,
    overallComplianceScore,
    criticalFindingItems: criticalItems,
    highlightItems,
    readyForSubmission,
    sections: {
      systems: {
        healthScore: systemsHealth,
        params: {
          total: input.systems.total,
          high: input.systems.byRisk.high,
          limited: input.systems.byRisk.limited,
          minimal: input.systems.byRisk.minimal,
          compliant: input.systems.compliant,
          nonCompliant: input.systems.nonCompliant,
        },
      },
      conformity: {
        healthScore: conformityHealth,
        params: { ...input.conformityAssessments },
      },
      incidents: {
        healthScore: incidentsHealth,
        params: {
          total: input.incidents.totalReported,
          serious: input.incidents.seriousIncidents,
          overdue: input.incidents.overdueNotifications,
        },
      },
      fria: { healthScore: friaHealth, params: { ...input.fria } },
      qms: {
        healthScore: qmsHealth,
        params: {
          avg: input.qms.avgMaturity,
          ready: input.qms.readyForCe,
          count: input.qms.readyForCe + input.qms.notReadyForCe,
        },
      },
      gpai: {
        healthScore: gpaiHealth,
        params: { total: input.gpai.total, systemic: input.gpai.systemic },
      },
    },
  };
}
