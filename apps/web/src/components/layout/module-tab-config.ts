/**
 * Module Tab Configuration
 *
 * Defines horizontal tab groups for the condensed sidebar navigation.
 * Each tab group maps to one sidebar entry and contains 3-6 tabs
 * that link to related pages within the same functional area.
 */

export interface ModuleTab {
  /** i18n key for the tab label */
  labelKey: string;
  /** Route path */
  href: string;
  /** Match strategy: 'exact' matches only the exact path, 'prefix' matches any sub-path */
  match?: "exact" | "prefix";
  /** Set when the tab deliberately leads into another tab group */
  opensGroup?: string;
}

export interface ModuleTabGroup {
  /** Unique identifier */
  key: string;
  /** Tabs in this group */
  tabs: ModuleTab[];
}

// ──────────────────────────────────────────────────────────────
// Tab Group Definitions
// ──────────────────────────────────────────────────────────────

export const MODULE_TAB_GROUPS: ModuleTabGroup[] = [
  // ── ERM ──────────────────────────────────────────────────
  {
    key: "erm-risks",
    tabs: [
      { labelKey: "nav.tabs.register", href: "/risks", match: "exact" },
      { labelKey: "nav.tabs.kri", href: "/risks/kris" },
      { labelKey: "nav.tabs.riskGroups", href: "/risks/group" },
      {
        labelKey: "nav.tabs.riskAcceptances",
        href: "/risk-acceptances",
        match: "prefix",
      },
      {
        labelKey: "nav.tabs.heatmap",
        href: "/controls/heatmap",
        match: "exact",
      },
    ],
  },
  {
    key: "erm-assessment",
    tabs: [
      { labelKey: "nav.tabs.appetite", href: "/erm/risk-appetite" },
      { labelKey: "nav.tabs.fair", href: "/erm/fair", match: "prefix" },
      { labelKey: "nav.tabs.rcsa", href: "/rcsa", match: "prefix" },
      // [OP-488]
      {
        labelKey: "nav.grouped.rcsaMyAssessments",
        href: "/rcsa/my-assessments",
      },
      {
        labelKey: "nav.tabs.predictive",
        href: "/predictive-risk",
        match: "prefix",
      },
    ],
  },
  {
    key: "erm-budget",
    tabs: [
      { labelKey: "nav.tabs.budgetOverview", href: "/budget", match: "exact" },
      { labelKey: "nav.tabs.costs", href: "/budget/costs" },
      { labelKey: "nav.tabs.time", href: "/budget/time" },
      { labelKey: "nav.tabs.roi", href: "/budget/roi" },
    ],
  },

  // ── ISMS (specific sub-paths first, then /isms core) ────
  {
    key: "isms-threats",
    tabs: [
      { labelKey: "nav.tabs.threats", href: "/isms/threats", match: "prefix" },
      {
        labelKey: "nav.tabs.vulnerabilities",
        href: "/isms/vulnerabilities",
        match: "prefix",
      },
      {
        labelKey: "nav.tabs.incidents",
        href: "/isms/incidents",
        match: "prefix",
      },
      { labelKey: "nav.tabs.cve", href: "/isms/cve" },
      {
        labelKey: "nav.tabs.playbooks",
        href: "/isms/playbooks",
        match: "prefix",
      },
    ],
  },
  {
    key: "isms-assessments",
    tabs: [
      {
        labelKey: "nav.tabs.assessments",
        href: "/isms/assessments",
        match: "prefix",
      },
      {
        labelKey: "nav.tabs.maturity",
        href: "/isms/maturity",
        match: "prefix",
      },
      { labelKey: "nav.tabs.soa", href: "/isms/soa", match: "prefix" },
      { labelKey: "nav.tabs.reviews", href: "/isms/reviews", match: "prefix" },
      { labelKey: "nav.tabs.posture", href: "/isms/posture" },
      {
        labelKey: "nav.tabs.certifications",
        href: "/isms/certifications",
        match: "prefix",
      },
      { labelKey: "nav.tabs.cap", href: "/isms/cap", match: "prefix" },
      // [OP-488]
      { labelKey: "nav.grouped.ismsCapMonitor", href: "/isms/cap-monitor" },
    ],
  },
  // [OP-488] Must precede isms-regulatory: its "/ai-act" prefix tab used to
  // claim every AI Act page, so this group was never shown and half of the
  // AI Act pages were unreachable from the condensed sidebar.
  {
    key: "ai-act",
    tabs: [
      { labelKey: "nav.tabs.aiAct", href: "/ai-act", match: "exact" },
      { labelKey: "nav.tabs.aiActSystems", href: "/ai-act/systems" },
      { labelKey: "nav.tabs.aiActGpai", href: "/ai-act/gpai" },
      { labelKey: "nav.tabs.aiActFrias", href: "/ai-act/frias" },
      { labelKey: "nav.tabs.aiActIncidents", href: "/ai-act/incidents" },
      {
        labelKey: "nav.grouped.aiActIncidentsMonitor",
        href: "/ai-act/incidents/monitor",
      },
      { labelKey: "nav.tabs.aiActProhibited", href: "/ai-act/prohibited" },
      {
        labelKey: "nav.tabs.aiActConformity",
        href: "/ai-act/conformity-assessments",
      },
      { labelKey: "nav.tabs.aiActQms", href: "/ai-act/qms" },
      {
        labelKey: "nav.tabs.aiActCorrective",
        href: "/ai-act/corrective-actions",
      },
      { labelKey: "nav.tabs.aiActAuthority", href: "/ai-act/authority" },
      { labelKey: "nav.tabs.aiActPenalties", href: "/ai-act/penalties" },
      {
        labelKey: "nav.tabs.aiActOversightLogs",
        href: "/ai-act/oversight-logs",
      },
      {
        labelKey: "nav.tabs.aiActFrameworkMappings",
        href: "/ai-act/framework-mappings",
      },
      {
        labelKey: "nav.grouped.aiActAnnualReport",
        href: "/ai-act/annual-report",
      },
    ],
  },
  {
    key: "isms-regulatory",
    tabs: [
      { labelKey: "nav.tabs.nis2", href: "/isms/nis2", match: "prefix" },
      { labelKey: "nav.tabs.dora", href: "/dora", match: "prefix" },
      { labelKey: "nav.tabs.aiAct", href: "/ai-act", opensGroup: "ai-act" },
    ],
  },
  {
    key: "isms-core",
    tabs: [
      { labelKey: "nav.tabs.ismsOverview", href: "/isms", match: "exact" },
      { labelKey: "nav.tabs.ismsRisks", href: "/isms/risks", match: "prefix" },
      { labelKey: "nav.tabs.assets", href: "/isms/assets", match: "prefix" },
      { labelKey: "nav.tabs.protectionNeeds", href: "/isms/protection-needs" },
    ],
  },

  // ── ICS & AUDIT ──────────────────────────────────────────
  {
    key: "ics-controls",
    tabs: [
      { labelKey: "nav.tabs.controls", href: "/controls", match: "exact" },
      {
        labelKey: "nav.tabs.campaigns",
        href: "/controls/campaigns",
        match: "prefix",
      },
      {
        labelKey: "nav.tabs.findings",
        href: "/controls/findings",
        match: "prefix",
      },
      { labelKey: "nav.tabs.rcm", href: "/controls/rcm" },
      { labelKey: "nav.tabs.evidence", href: "/controls/evidence" },
      // [OP-407]
      { labelKey: "nav.tabs.sox", href: "/controls/sox" },
    ],
  },
  {
    key: "ics-audit",
    tabs: [
      { labelKey: "nav.tabs.auditMgmt", href: "/audit", match: "exact" },
      { labelKey: "nav.tabs.universe", href: "/audit/universe" },
      { labelKey: "nav.tabs.plans", href: "/audit/plans", match: "prefix" },
      {
        labelKey: "nav.tabs.executions",
        href: "/audit/executions",
        match: "prefix",
      },
      {
        labelKey: "nav.tabs.analytics",
        href: "/audit/analytics",
        match: "prefix",
      },
      // [OP-376, OP-362, OP-374, OP-375] These four pages were reachable only
      // by typing their address.
      { labelKey: "nav.tabs.workingPapers", href: "/audit/working-papers" },
      {
        labelKey: "nav.tabs.continuousAudit",
        href: "/audit/continuous-audit",
      },
      { labelKey: "nav.tabs.qaReview", href: "/audit/qa-review" },
      // [OP-401]
      { labelKey: "nav.tabs.externalPortal", href: "/audit/external-portal" },
      {
        labelKey: "nav.tabs.resourcePlanning",
        href: "/audit/resource-planning",
      },
    ],
  },

  // ── BCMS (resilience sub-paths first) ─────────────────────
  {
    key: "bcms-resilience",
    tabs: [
      { labelKey: "nav.tabs.strategies", href: "/bcms/strategies" },
      {
        labelKey: "nav.tabs.exercises",
        href: "/bcms/exercises",
        match: "prefix",
      },
      { labelKey: "nav.tabs.resilience", href: "/bcms/resilience" },
    ],
  },
  {
    key: "bcms-core",
    tabs: [
      { labelKey: "nav.tabs.bcmsOverview", href: "/bcms", match: "exact" },
      { labelKey: "nav.tabs.bia", href: "/bcms/bia", match: "prefix" },
      { labelKey: "nav.tabs.bcpPlans", href: "/bcms/plans", match: "prefix" },
      { labelKey: "nav.tabs.crisis", href: "/bcms/crisis", match: "prefix" },
      // [OP-488]
      {
        labelKey: "nav.grouped.bcmsReadiness",
        href: "/bcms/readiness-monitor",
      },
    ],
  },

  // ── DPMS (incidents sub-paths first) ──────────────────────
  {
    key: "dpms-incidents",
    tabs: [
      {
        labelKey: "nav.tabs.breaches",
        href: "/dpms/breaches",
        match: "prefix",
      },
      { labelKey: "nav.tabs.tia", href: "/dpms/tia" },
      { labelKey: "nav.tabs.consent", href: "/dpms/consent" },
      { labelKey: "nav.tabs.retention", href: "/dpms/retention" },
      // [OP-383] Deletion requests had no page.
      {
        labelKey: "nav.tabs.deletionRequests",
        href: "/dpms/deletion-requests",
      },
    ],
  },
  {
    key: "dpms-core",
    tabs: [
      { labelKey: "nav.tabs.dpmsOverview", href: "/dpms", match: "exact" },
      { labelKey: "nav.tabs.ropa", href: "/dpms/ropa", match: "prefix" },
      { labelKey: "nav.tabs.dpia", href: "/dpms/dpia", match: "prefix" },
      { labelKey: "nav.tabs.dsr", href: "/dpms/dsr", match: "prefix" },
      // [OP-488]
      {
        labelKey: "nav.grouped.dpmsDeadlineMonitor",
        href: "/dpms/deadline-monitor",
      },
    ],
  },

  // ── TPRM & CONTRACTS ────────────────────────────────────
  {
    key: "tprm-vendors",
    tabs: [
      { labelKey: "nav.tabs.tprmOverview", href: "/tprm", match: "exact" },
      { labelKey: "nav.tabs.tprmRisks", href: "/tprm/risks" },
      { labelKey: "nav.tabs.vendors", href: "/tprm/vendors", match: "prefix" },
      { labelKey: "nav.tabs.lksg", href: "/tprm/lksg" },
      { labelKey: "nav.tabs.scorecards", href: "/tprm/scorecards" },
      { labelKey: "nav.tabs.concentration", href: "/tprm/concentration" },
      // [OP-377] Reachable only by typing their address until now.
      { labelKey: "nav.tabs.slaMonitoring", href: "/tprm/sla-monitoring" },
      { labelKey: "nav.tabs.exitPlans", href: "/tprm/exit-plans" },
      { labelKey: "nav.tabs.subProcessors", href: "/tprm/sub-processors" },
    ],
  },
  {
    key: "tprm-contracts",
    tabs: [
      {
        labelKey: "nav.tabs.contractOverview",
        href: "/contracts",
        match: "exact",
      },
      { labelKey: "nav.tabs.contractList", href: "/contracts/list" },
      { labelKey: "nav.tabs.obligations", href: "/contracts/obligations" },
      { labelKey: "nav.tabs.sla", href: "/contracts/sla" },
    ],
  },

  // ── BPM & ARCHITECTURE ──────────────────────────────────
  {
    key: "bpm-processes",
    tabs: [
      {
        labelKey: "nav.tabs.processRegister",
        href: "/processes",
        match: "exact",
      },
      // Prozesslandkarte — label lives in the processMap namespace
      { labelKey: "processMap.tab", href: "/process-map", match: "prefix" },
      { labelKey: "nav.tabs.governance", href: "/processes/governance" },
      { labelKey: "nav.tabs.mining", href: "/bpm/mining" },
      { labelKey: "nav.tabs.kpis", href: "/bpm/kpis" },
      { labelKey: "nav.tabs.bpmMaturity", href: "/bpm/maturity" },
      // [OP-386] The value stream page had no tab.
      { labelKey: "nav.tabs.vsm", href: "/bpm/vsm" },
      { labelKey: "nav.tabs.processTemplates", href: "/bpm/templates" },
    ],
  },
  {
    key: "bpm-architecture",
    tabs: [
      { labelKey: "nav.tabs.eam", href: "/eam", match: "exact" },
      // [OP-393]
      { labelKey: "nav.tabs.eamCatalog", href: "/eam/catalog" },
      // [OP-395]
      { labelKey: "nav.tabs.eamImport", href: "/eam/import" },
      { labelKey: "nav.tabs.diagram", href: "/eam/diagram" },
      // [OP-392]
      {
        labelKey: "nav.tabs.eamItComponentDiagram",
        href: "/eam/diagrams/it-components",
      },
      {
        labelKey: "nav.tabs.eamDataObjectDiagram",
        href: "/eam/diagrams/data-objects",
      },
      { labelKey: "nav.tabs.capabilities", href: "/eam/capabilities" },
      { labelKey: "nav.tabs.applications", href: "/eam/applications" },
      { labelKey: "nav.tabs.techRadar", href: "/eam/tech-radar" },
      { labelKey: "nav.tabs.dataFlows", href: "/eam/data-flows" },
      // [OP-389, OP-385] Pages reachable only by their address until now.
      { labelKey: "nav.tabs.eamDataObjects", href: "/eam/data-objects" },
      { labelKey: "nav.tabs.eamOrgUnits", href: "/eam/org-units" },
      { labelKey: "nav.tabs.eamContexts", href: "/eam/contexts" },
      { labelKey: "nav.tabs.eamKeywords", href: "/eam/keywords" },
      { labelKey: "nav.tabs.eamHealth", href: "/eam/health" },
      // [OP-390] The four dashboards were not linked anywhere.
      {
        labelKey: "nav.tabs.eamRiskDashboard",
        href: "/eam/dashboards/risk-management",
      },
      {
        labelKey: "nav.tabs.eamVulnerabilityMonitor",
        href: "/eam/dashboards/vulnerability-monitor",
      },
      {
        labelKey: "nav.tabs.eamBusinessAlignment",
        href: "/eam/dashboards/business-alignment",
      },
      {
        labelKey: "nav.tabs.eamTechnicalAlignment",
        href: "/eam/dashboards/technical-alignment",
      },
      // [OP-391]
      { labelKey: "nav.tabs.eamRoadmap", href: "/eam/roadmap" },
      { labelKey: "nav.tabs.eamInsightGrid", href: "/eam/insight-grid" },
      // [OP-488]
      { labelKey: "nav.grouped.eamGovernance", href: "/eam/governance" },
    ],
  },
  {
    key: "bpm-documents",
    tabs: [
      { labelKey: "nav.tabs.documents", href: "/documents", match: "exact" },
      { labelKey: "nav.tabs.complianceDocs", href: "/documents/compliance" },
      // [OP-487]
      {
        labelKey: "nav.tabs.policyDistributions",
        href: "/policies/distributions",
      },
      {
        labelKey: "nav.tabs.attestationCampaigns",
        href: "/policies/attestation",
      },
    ],
  },
  {
    key: "my-confirmations",
    tabs: [
      // [OP-488]
      { labelKey: "nav.tabs.myProcesses", href: "/my-processes" },
      { labelKey: "nav.tabs.myPolicies", href: "/my-policies" },
      { labelKey: "nav.tabs.myAttestations", href: "/my-attestations" },
    ],
  },

  // ── ESG (emissions first — more specific prefix must match before /esg) ──
  {
    key: "esg-emissions",
    tabs: [
      {
        labelKey: "nav.tabs.emissions",
        href: "/esg/emissions",
        match: "exact",
      },
      { labelKey: "nav.tabs.scope3", href: "/esg/emissions/scope3" },
      { labelKey: "nav.tabs.supplyChain", href: "/esg/emissions/supply-chain" },
      { labelKey: "nav.tabs.climateScenarios", href: "/esg/climate-scenarios" },
      { labelKey: "nav.tabs.targets", href: "/esg/targets" },
      { labelKey: "nav.tabs.esgReport", href: "/esg/report", match: "prefix" },
    ],
  },
  {
    key: "esg-core",
    tabs: [
      { labelKey: "nav.tabs.esgOverview", href: "/esg", match: "exact" },
      {
        labelKey: "nav.tabs.materiality",
        href: "/esg/materiality",
        match: "prefix",
      },
      { labelKey: "nav.tabs.datapoints", href: "/esg/datapoints" },
      { labelKey: "nav.tabs.metrics", href: "/esg/metrics", match: "prefix" },
      // [OP-384] Data collection campaigns had no page and no tab.
      { labelKey: "nav.tabs.esgCollection", href: "/esg/collection" },
    ],
  },

  // ── PLATFORM ─────────────────────────────────────────────
  {
    key: "platform-dashboard",
    tabs: [
      { labelKey: "nav.tabs.dashboard", href: "/dashboard", match: "exact" },
      { labelKey: "nav.tabs.calendar", href: "/calendar" },
      { labelKey: "nav.tabs.reports", href: "/reports", match: "prefix" },
      { labelKey: "nav.tabs.executive", href: "/executive" },
      // [OP-488] The cross-module views were in the full menu only.
      { labelKey: "nav.grouped.grcComposite", href: "/grc-composite" },
      { labelKey: "nav.grouped.grcFindings", href: "/grc-findings" },
      { labelKey: "nav.grouped.grcRiskSync", href: "/grc-risk-sync" },
    ],
  },
  {
    key: "platform-tools",
    tabs: [
      { labelKey: "nav.tabs.copilot", href: "/copilot", match: "prefix" },
      {
        labelKey: "nav.tabs.marketplace",
        href: "/marketplace",
        match: "prefix",
      },
      { labelKey: "nav.tabs.extensions", href: "/extensions", match: "prefix" },
      { labelKey: "nav.tabs.academy", href: "/academy", match: "prefix" },
    ],
  },
  {
    key: "platform-data",
    tabs: [
      { labelKey: "nav.tabs.import", href: "/import", match: "prefix" },
      { labelKey: "nav.tabs.search", href: "/search" },
      { labelKey: "nav.tabs.graph", href: "/graph", match: "prefix" },
    ],
  },
  // [OP-488] Catalogs and the compliance views had no tab group.
  {
    key: "platform-catalogs",
    tabs: [
      { labelKey: "nav.grouped.catalogs", href: "/catalogs", match: "exact" },
      { labelKey: "nav.grouped.frameworkCoverage", href: "/catalogs/mappings" },
    ],
  },
  {
    key: "platform-compliance",
    tabs: [
      { labelKey: "nav.grouped.regulatory", href: "/compliance/regulatory" },
      {
        labelKey: "nav.grouped.regulatorySimulator",
        href: "/compliance/simulator",
      },
      {
        labelKey: "nav.grouped.complianceCulture",
        href: "/compliance/culture",
      },
      { labelKey: "nav.grouped.assurance", href: "/assurance" },
    ],
  },
  {
    key: "platform-admin",
    tabs: [
      { labelKey: "nav.tabs.settings", href: "/settings", match: "prefix" },
      {
        labelKey: "nav.tabs.organizations",
        href: "/organizations",
        match: "prefix",
      },
      { labelKey: "nav.tabs.users", href: "/users" },
      { labelKey: "nav.tabs.modules", href: "/admin/modules" },
      { labelKey: "nav.tabs.auditLog", href: "/audit-log" },
      // [OP-488]
      {
        labelKey: "nav.grouped.registrations",
        href: "/settings/registrations",
      },
      { labelKey: "nav.grouped.roles", href: "/admin/roles" },
      { labelKey: "nav.grouped.accessLog", href: "/access-log" },
    ],
  },
];

// ──────────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────────

/**
 * Find the tab group that contains the given pathname.
 * Returns null if no group matches.
 */
export function findTabGroupForPath(pathname: string): ModuleTabGroup | null {
  for (const group of MODULE_TAB_GROUPS) {
    for (const tab of group.tabs) {
      const isMatch =
        tab.match === "prefix"
          ? pathname.startsWith(tab.href)
          : pathname === tab.href || pathname.startsWith(tab.href + "/");
      if (isMatch) return group;
    }
  }
  return null;
}

/**
 * Check if a given pathname matches a specific tab.
 */
function isTabActive(tab: ModuleTab, pathname: string): boolean {
  if (tab.match === "prefix") {
    return pathname.startsWith(tab.href);
  }
  return pathname === tab.href || pathname.startsWith(tab.href + "/");
}

/**
 * The tab to highlight: the most specific one that matches. "/isms/cap"
 * (prefix) also matches "/isms/cap-monitor", which has its own tab.
 */
export function activeTabHref(
  group: ModuleTabGroup,
  pathname: string,
): string | null {
  let best: string | null = null;
  for (const tab of group.tabs) {
    if (!isTabActive(tab, pathname)) continue;
    if (best === null || tab.href.length > best.length) best = tab.href;
  }
  return best;
}
