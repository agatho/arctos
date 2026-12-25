// GRC Executive Dashboard Composite (Epic 6.3)
//
// Aggregates health scores from all 4 modules (ISMS, BCMS, DPMS, AI Act) into a
// single-pane report for the executive dashboard + board briefing.

export interface IsmsDashboardInput {
  assessmentsTotal: number;
  assessmentsCompleted: number;
  soaCoveragePercent: number;
  openFindingsCount: number;
  criticalFindingsCount: number;
  maturityAverage: number; // 0-100
  capOpenCount: number;
  capOverdueCount: number;
}

export interface BcmsDashboardInput {
  biaCompletedCount: number;
  biaTotalCount: number;
  bcpPublishedCount: number;
  bcpTotalCount: number;
  exercisesCompletedYtd: number;
  activeCrisisCount: number;
  rtoCoveragePercent: number; // % processes with a defined RTO
}

export interface DpmsDashboardInput {
  ropaActiveCount: number;
  dpiaApprovedCount: number;
  dpiaPendingCount: number;
  dsrOpenCount: number;
  dsrOverdueCount: number;
  breachesYtd: number;
  breachesOverdueNotifications: number;
  tiaReviewedCount: number;
  consentValidPercent: number;
}

export interface AiActDashboardInput {
  systemsTotal: number;
  systemsHighRisk: number;
  systemsUnacceptable: number;
  systemsCompliant: number;
  qmsAverageMaturity: number;
  friaRequired: number;
  friaCompleted: number;
  incidentsOverdueCount: number;
  gpaiSystemicCount: number;
}

export interface ExecutiveDashboardInput {
  isms: IsmsDashboardInput;
  bcms: BcmsDashboardInput;
  dpms: DpmsDashboardInput;
  aiAct: AiActDashboardInput;
  asOfDate: string; // ISO
  organizationName: string;
}

export type HealthStatus = "green" | "amber" | "red";

/**
 * A dashboard sentence as a stable code plus the values it interpolates.
 * Pages translate it by `code`; `text` is the English rendering (the API
 * language) for every other consumer.
 */
interface DashboardMessage {
  code: string;
  params: Record<string, string | number>;
  text: string;
}

export interface ModuleHealth {
  module: "isms" | "bcms" | "dpms" | "ai_act";
  score: number; // 0-100
  status: HealthStatus;
  driverMetrics: Record<string, number>;
  /** English texts of `topConcernItems`. */
  topConcerns: string[];
  topConcernItems: DashboardMessage[];
}

interface ExecutiveAction extends DashboardMessage {
  module: ModuleHealth["module"];
}

export interface ExecutiveDashboardResult {
  asOfDate: string;
  organizationName: string;
  overallScore: number;
  overallStatus: HealthStatus;
  modules: ModuleHealth[];
  criticalCount: number; // across all modules
  amberCount: number;
  /** English texts of `boardBriefingTalkingPointItems`. */
  boardBriefingTalkingPoints: string[];
  boardBriefingTalkingPointItems: DashboardMessage[];
  /** TOP-3 risks across modules for immediate attention (English texts) */
  topExecutiveActions: string[];
  topExecutiveActionItems: ExecutiveAction[];
}

// ─── Module Health Computations ──────────────────────────────

function classifyStatus(score: number): HealthStatus {
  if (score >= 80) return "green";
  if (score >= 60) return "amber";
  return "red";
}

function message(
  code: string,
  params: Record<string, string | number>,
  text: string,
): DashboardMessage {
  return { code, params, text };
}

/** The first three concerns, as items and as English texts. */
function concernFields(
  concerns: DashboardMessage[],
): Pick<ModuleHealth, "topConcerns" | "topConcernItems"> {
  const top = concerns.slice(0, 3);
  return { topConcerns: top.map((c) => c.text), topConcernItems: top };
}

export function computeIsmsHealth(input: IsmsDashboardInput): ModuleHealth {
  const assessmentCoverage =
    input.assessmentsTotal > 0
      ? (input.assessmentsCompleted / input.assessmentsTotal) * 100
      : 100;

  // Weighted:
  // 30% maturity, 25% SoA coverage, 20% assessment coverage,
  // 15% findings health (inverted), 10% CAP hygiene (inverted).
  const findingsHealth =
    input.openFindingsCount === 0
      ? 100
      : Math.max(
          0,
          100 - input.criticalFindingsCount * 20 - input.openFindingsCount * 2,
        );

  const capHealth =
    input.capOpenCount === 0
      ? 100
      : Math.max(0, 100 - input.capOverdueCount * 15);

  const score = Math.round(
    input.maturityAverage * 0.3 +
      input.soaCoveragePercent * 0.25 +
      assessmentCoverage * 0.2 +
      findingsHealth * 0.15 +
      capHealth * 0.1,
  );

  const concerns: DashboardMessage[] = [];
  if (input.criticalFindingsCount > 0) {
    concerns.push(
      message(
        "critical_findings_open",
        { count: input.criticalFindingsCount },
        `${input.criticalFindingsCount} critical finding(s) open.`,
      ),
    );
  }
  if (input.capOverdueCount > 0) {
    concerns.push(
      message(
        "corrective_actions_overdue",
        { count: input.capOverdueCount },
        `${input.capOverdueCount} corrective action(s) overdue.`,
      ),
    );
  }
  if (input.soaCoveragePercent < 80) {
    concerns.push(
      message(
        "soa_coverage_below_target",
        { percent: input.soaCoveragePercent },
        `SoA coverage ${input.soaCoveragePercent}% below the 80% target.`,
      ),
    );
  }
  if (input.maturityAverage < 60) {
    concerns.push(
      message(
        "maturity_below_minimum",
        { percent: input.maturityAverage },
        `Average maturity ${input.maturityAverage}% below the ERM minimum.`,
      ),
    );
  }

  return {
    module: "isms",
    score,
    status: classifyStatus(score),
    driverMetrics: {
      maturity: input.maturityAverage,
      soaCoverage: input.soaCoveragePercent,
      assessmentCoverage: Math.round(assessmentCoverage),
      findingsHealth: Math.round(findingsHealth),
      capHealth: Math.round(capHealth),
    },
    ...concernFields(concerns),
  };
}

export function computeBcmsHealth(input: BcmsDashboardInput): ModuleHealth {
  const biaCoverage =
    input.biaTotalCount > 0
      ? (input.biaCompletedCount / input.biaTotalCount) * 100
      : 0;
  const bcpCoverage =
    input.bcpTotalCount > 0
      ? (input.bcpPublishedCount / input.bcpTotalCount) * 100
      : 0;
  const exerciseHealth = input.exercisesCompletedYtd > 0 ? 100 : 40;
  const crisisPenalty = input.activeCrisisCount > 0 ? 50 : 100;

  const score = Math.round(
    biaCoverage * 0.25 +
      bcpCoverage * 0.3 +
      input.rtoCoveragePercent * 0.2 +
      exerciseHealth * 0.15 +
      crisisPenalty * 0.1,
  );

  const concerns: DashboardMessage[] = [];
  if (input.activeCrisisCount > 0) {
    concerns.push(
      message(
        "active_crises",
        { count: input.activeCrisisCount },
        `${input.activeCrisisCount} active crisis/crises -- full attention.`,
      ),
    );
  }
  if (bcpCoverage < 80) {
    concerns.push(
      message(
        "bcp_published_low",
        { percent: Math.round(bcpCoverage) },
        `Only ${Math.round(bcpCoverage)}% of BCPs published.`,
      ),
    );
  }
  if (input.exercisesCompletedYtd === 0) {
    concerns.push(
      message(
        "no_exercises_ytd",
        {},
        "No exercises YTD -- violates ISO 22301 clause 8.5.",
      ),
    );
  }
  if (input.rtoCoveragePercent < 70) {
    concerns.push(
      message(
        "rto_coverage_low",
        { percent: input.rtoCoveragePercent },
        `RTO coverage ${input.rtoCoveragePercent}% insufficient.`,
      ),
    );
  }

  return {
    module: "bcms",
    score,
    status: classifyStatus(score),
    driverMetrics: {
      biaCoverage: Math.round(biaCoverage),
      bcpCoverage: Math.round(bcpCoverage),
      rtoCoverage: input.rtoCoveragePercent,
      exerciseHealth,
      activeCrises: input.activeCrisisCount,
    },
    ...concernFields(concerns),
  };
}

export function computeDpmsHealth(input: DpmsDashboardInput): ModuleHealth {
  const ropaCoverage = input.ropaActiveCount > 0 ? 90 : 20;
  const dpiaHealth =
    input.dpiaPendingCount === 0
      ? 100
      : Math.max(0, 100 - input.dpiaPendingCount * 10);
  const dsrHealth =
    input.dsrOverdueCount === 0
      ? 100
      : Math.max(0, 100 - input.dsrOverdueCount * 20);
  const breachHealth =
    input.breachesOverdueNotifications === 0
      ? 100
      : Math.max(0, 100 - input.breachesOverdueNotifications * 30);
  const tiaHealth = input.tiaReviewedCount > 0 ? 100 : 50;
  const consentHealth = input.consentValidPercent;

  const score = Math.round(
    ropaCoverage * 0.15 +
      dpiaHealth * 0.2 +
      dsrHealth * 0.2 +
      breachHealth * 0.15 +
      tiaHealth * 0.1 +
      consentHealth * 0.2,
  );

  const concerns: DashboardMessage[] = [];
  if (input.breachesOverdueNotifications > 0) {
    concerns.push(
      message(
        "breach_notifications_overdue",
        { count: input.breachesOverdueNotifications },
        `${input.breachesOverdueNotifications} breach notification(s) past the 72h deadline (Art. 33 GDPR).`,
      ),
    );
  }
  if (input.dsrOverdueCount > 0) {
    concerns.push(
      message(
        "dsr_overdue",
        { count: input.dsrOverdueCount },
        `${input.dsrOverdueCount} DSR(s) overdue (Art. 12(3) one-month deadline).`,
      ),
    );
  }
  if (input.dpiaPendingCount > 5) {
    concerns.push(
      message(
        "dpia_pending",
        { count: input.dpiaPendingCount },
        `${input.dpiaPendingCount} DPIAs not yet approved.`,
      ),
    );
  }
  if (input.consentValidPercent < 90) {
    concerns.push(
      message(
        "consent_validity_low",
        { percent: input.consentValidPercent },
        `Consent validity ${input.consentValidPercent}% below 90%.`,
      ),
    );
  }

  return {
    module: "dpms",
    score,
    status: classifyStatus(score),
    driverMetrics: {
      ropaCoverage,
      dpiaHealth: Math.round(dpiaHealth),
      dsrHealth: Math.round(dsrHealth),
      breachHealth: Math.round(breachHealth),
      tiaHealth,
      consentHealth: Math.round(consentHealth),
    },
    ...concernFields(concerns),
  };
}

export function computeAiActHealth(input: AiActDashboardInput): ModuleHealth {
  // Unacceptable-Practices = automatic red if > 0
  if (input.systemsUnacceptable > 0) {
    return {
      module: "ai_act",
      score: 0,
      status: "red",
      driverMetrics: {
        systemsUnacceptable: input.systemsUnacceptable,
        qmsAverageMaturity: input.qmsAverageMaturity,
        friaCoverage:
          input.friaRequired > 0
            ? Math.round((input.friaCompleted / input.friaRequired) * 100)
            : 100,
      },
      ...concernFields([
        message(
          "unacceptable_ai_systems",
          { count: input.systemsUnacceptable },
          `HARD STOP: ${input.systemsUnacceptable} AI system(s) with unacceptable risk.`,
        ),
      ]),
    };
  }

  const complianceRate =
    input.systemsTotal > 0
      ? (input.systemsCompliant / input.systemsTotal) * 100
      : 100;
  const friaCoverage =
    input.friaRequired > 0
      ? (input.friaCompleted / input.friaRequired) * 100
      : 100;
  const incidentHealth = input.incidentsOverdueCount === 0 ? 100 : 30;
  const gpaiPenalty = input.gpaiSystemicCount > 0 ? 85 : 100; // More scrutiny

  const score = Math.round(
    complianceRate * 0.25 +
      input.qmsAverageMaturity * 0.25 +
      friaCoverage * 0.2 +
      incidentHealth * 0.15 +
      gpaiPenalty * 0.15,
  );

  const concerns: DashboardMessage[] = [];
  if (input.incidentsOverdueCount > 0) {
    concerns.push(
      message(
        "ai_incident_notifications_overdue",
        { count: input.incidentsOverdueCount },
        `${input.incidentsOverdueCount} AI incident notification(s) overdue (Art. 73).`,
      ),
    );
  }
  if (friaCoverage < 100 && input.friaRequired > 0) {
    concerns.push(
      message(
        "fria_coverage_low",
        { percent: Math.round(friaCoverage) },
        `FRIA coverage ${Math.round(friaCoverage)}% below 100%.`,
      ),
    );
  }
  if (input.qmsAverageMaturity < 70) {
    concerns.push(
      message(
        "qms_maturity_low",
        { percent: input.qmsAverageMaturity },
        `QMS maturity ${input.qmsAverageMaturity}% below CE readiness.`,
      ),
    );
  }
  if (input.systemsHighRisk > 0 && complianceRate < 80) {
    concerns.push(
      message(
        "high_risk_compliance_low",
        {
          count: input.systemsHighRisk,
          percent: Math.round(complianceRate),
        },
        `${input.systemsHighRisk} high-risk system(s), only ${Math.round(complianceRate)}% compliant.`,
      ),
    );
  }

  return {
    module: "ai_act",
    score,
    status: classifyStatus(score),
    driverMetrics: {
      complianceRate: Math.round(complianceRate),
      qmsMaturity: input.qmsAverageMaturity,
      friaCoverage: Math.round(friaCoverage),
      incidentHealth,
      gpaiSystemicCount: input.gpaiSystemicCount,
    },
    ...concernFields(concerns),
  };
}

// ─── Composite Report ────────────────────────────────────────

export function computeExecutiveDashboard(
  input: ExecutiveDashboardInput,
): ExecutiveDashboardResult {
  const modules: ModuleHealth[] = [
    computeIsmsHealth(input.isms),
    computeBcmsHealth(input.bcms),
    computeDpmsHealth(input.dpms),
    computeAiActHealth(input.aiAct),
  ];

  // Equal weighting across modules (25% each)
  const overallScore = Math.round(
    modules.reduce((s, m) => s + m.score, 0) / modules.length,
  );
  const overallStatus = classifyStatus(overallScore);

  const criticalCount = modules.filter((m) => m.status === "red").length;
  const amberCount = modules.filter((m) => m.status === "amber").length;

  // Top-3 executive actions: prioritise red modules, then amber
  const actions: ExecutiveAction[] = [];
  const action = (m: ModuleHealth, c: DashboardMessage): ExecutiveAction => ({
    ...c,
    module: m.module,
    text: `[${m.module.toUpperCase()}] ${c.text}`,
  });
  for (const m of modules.filter((x) => x.status === "red")) {
    for (const c of m.topConcernItems) {
      actions.push(action(m, c));
      if (actions.length >= 3) break;
    }
    if (actions.length >= 3) break;
  }
  if (actions.length < 3) {
    for (const m of modules.filter((x) => x.status === "amber")) {
      for (const c of m.topConcernItems) {
        if (actions.length < 3) actions.push(action(m, c));
      }
      if (actions.length >= 3) break;
    }
  }

  const moduleStatus = modules.map((m) => `${m.module}=${m.status}`).join(", ");
  const talkingPoints: DashboardMessage[] = [
    message(
      "organization",
      { organization: input.organizationName, date: input.asOfDate },
      `Organization: ${input.organizationName}. As-of ${input.asOfDate}.`,
    ),
    message(
      "overall_health",
      { score: overallScore, status: overallStatus },
      `Overall GRC-Health: ${overallScore}/100 (${overallStatus.toUpperCase()}).`,
    ),
    message(
      "module_status",
      { modules: moduleStatus },
      `Module-Status: ${moduleStatus}.`,
    ),
  ];
  if (criticalCount > 0) {
    talkingPoints.push(
      message(
        "modules_red",
        { count: criticalCount },
        `${criticalCount} module(s) RED -- immediate attention.`,
      ),
    );
  }
  if (amberCount > 0 && criticalCount === 0) {
    talkingPoints.push(
      message(
        "modules_amber",
        { count: amberCount },
        `${amberCount} module(s) AMBER -- intensify monitoring.`,
      ),
    );
  }

  return {
    asOfDate: input.asOfDate,
    organizationName: input.organizationName,
    overallScore,
    overallStatus,
    modules,
    criticalCount,
    amberCount,
    boardBriefingTalkingPoints: talkingPoints.map((p) => p.text),
    boardBriefingTalkingPointItems: talkingPoints,
    topExecutiveActions: actions.map((a) => a.text),
    topExecutiveActionItems: actions,
  };
}
