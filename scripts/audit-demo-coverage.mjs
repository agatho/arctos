#!/usr/bin/env node
// Demo-data coverage (OP-317).
//
// The question this answers: how many tables does the product read that NO
// seed ever writes? A tester who opens such a surface sees an empty mask and
// concludes the feature is empty -- and for them it is.
//
// It is deliberately a ratchet, not a one-off inventory. OP-317 asks for a
// gate that keeps the coverage measurable rather than establishing it once,
// because the data set has fallen behind the feature set before: the later
// waves and the July extensions added modules and fields without the demo
// seeds following.
//
// Three sets, each measured from the repository and never from a database:
//
//   declared  every `export const X = pgTable("name")` in packages/db/src/schema
//   seeded    every table a seed or a migration writes -- the SQL seeds, the
//             TypeScript seeds (Drizzle `.insert(X)` and raw SQL alike) and
//             packages/db/drizzle, which ships reference rows as DDL
//   named     every table whose exported identifier appears in application
//             code (apps/web, apps/worker, the packages except db)
//
// The gap is `named && !seeded`, minus RUNTIME_TABLES below. Measuring from
// the repository rather than from a live database is on purpose: a database
// holds whatever somebody clicked together, so it cannot answer what a FRESH
// install hands a tester.
//
// Usage:
//   node scripts/audit-demo-coverage.mjs                  report only
//   node scripts/audit-demo-coverage.mjs --list            name every gap
//   node scripts/audit-demo-coverage.mjs --max-empty N     fail above N
//   node scripts/audit-demo-coverage.mjs --json            machine readable

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// Tables that a fresh install leaves empty BY DESIGN, so counting them as a
// demo-data gap would be wrong. Every entry carries a reason; "it is empty and
// that looks bad" is not one. What belongs here is what a user action, a cron
// or an append-only path writes -- it fills by using the product, which is
// exactly what a tester is going to do.
const RUNTIME_TABLES = new Map([
  // Auth.js owns these; rows appear when somebody signs in.
  ["session", "written by Auth.js on sign-in"],
  ["account", "written by Auth.js on sign-in"],
  ["verification_token", "written by Auth.js on sign-in"],
  ["account_token", "issued per invitation or password reset (project B)"],
  ["registration_request", "written by /register (OP-318)"],
  // Append-only logs and their anchor. A seeded row here would be a forged
  // link in a hash chain whose entire purpose is that nothing forges it
  // (ADR-011).
  ["audit_log", "append-only hash chain; a seeded row would be a forged link"],
  ["access_log", "append-only, written by the request path"],
  ["data_export_log", "append-only, written when an export runs"],
  [
    "external_auditor_activity",
    "written when an external auditor opens a shared record (OP-401); a seeded row would claim a view that did not happen",
  ],
  [
    "wb_ombudsperson_activity",
    "written when an ombudsperson opens or handles a case (OP-399); a seeded row would claim an access that did not happen",
  ],
  ["audit_anchor", "timestamping anchor over the audit chain"],
  ["abac_access_log", "written by the policy evaluation path"],
  ["ai_prompt_log", "written when a model is called"],
  ["api_usage_log", "written per API request"],
  // Credentials. A seeded row here does not demonstrate a feature, it ships a
  // working key with the product.
  ["api_key", "credential; a seeded key would ship as a usable one"],
  ["api_key_scope", "belongs to api_key"],
  ["connector_credential", "credential for an external system"],
  // Job and run records: they exist because something ran.
  ["import_job", "written when an import runs"],
  ["job_run", "written by the worker on every run"],
  [
    "vendor_scorecard_history",
    "one row per scorecard computation (POST /tprm/scorecards, OP-371)",
  ],
  [
    "dd_clarification_request",
    "written when a reviewer sends a submitted questionnaire back (POST /dd-sessions/:id/request-clarification, OP-491); a seeded row would claim a request nobody made",
  ],
  // Classified table by table on 2026-12-23, when the whole gap was sorted
  // into "has a page that needs data", runtime, configuration and "no page".
  // Each row names what writes it.
  [
    "maturity_roadmap_action",
    "written by the AI roadmap generator (POST /isms/maturity/ai-roadmap)",
  ],
  [
    "onboarding_session",
    "written when a user starts the onboarding wizard (POST /onboarding)",
  ],
  [
    "onboarding_step",
    "created with the session when the onboarding wizard starts",
  ],
  ["risk_propagation_result", "computed by POST /erm/propagation/simulate"],
  ["scim_sync_log", "written by the SCIM provisioning routes (/scim/v2/Users)"],
  [
    "simulation_run",
    "written by the Run button of a scenario (POST /simulations/runs)",
  ],
  [
    "simulation_run_result",
    "computed by the simulation-runner worker for a run a user started",
  ],
  [
    "threat_feed_item",
    "fetched by the threat-feed-sync worker from external feeds",
  ],
  [
    "wb_anonymous_mailbox",
    "created by the whistleblowing intake together with a report",
  ],
  [
    "wb_case_evidence",
    "uploaded by the reporter through the anonymous mailbox",
  ],
  [
    "wb_investigation_log",
    "written by the investigation routes on every change; a seeded row would claim a handling step nobody took",
  ],
  [
    "copilot_conversation",
    "AI chat history, written when a user talks to the copilot",
  ],
  [
    "copilot_message",
    "AI chat history, written when a user talks to the copilot",
  ],
  ["copilot_feedback", "written when a user rates a copilot answer"],
  ["copilot_rag_source", "indexed by the copilot-rag-indexer worker"],
  ["control_embedding", "computed by the control-embedding-sync worker"],
  ["eam_ai_suggestion_log", "written by /eam/ai/generate-suggestions"],
  ["eam_chat_session", "AI chat history of the EAM assistant"],
  [
    "eam_governance_log",
    "written by lib/eam-governance.ts on bulk changes and publishing",
  ],
  [
    "policy_quiz_response",
    "written when a user submits the quiz of a policy acknowledgement",
  ],
  [
    "programme_approval_event",
    "append-only trail written by the journey approval route",
  ],
  [
    "process_conformance_result",
    "computed by the process-mining-conformance worker from an event log",
  ],
  [
    "process_event_transition_map",
    "computed by the process-mining-conformance worker from an event log",
  ],
  ["risk_prediction", "computed by POST /predictive-risk/models/:id/predict"],
  ["risk_prediction_alert", "written by the risk-prediction-weekly worker"],
  [
    "control_test_execution",
    "written by the Run button of a test script and by control-test-scheduler",
  ],
  ["agent_execution_log", "written by POST /agents/:id/run"],
  ["agent_recommendation", "written by POST /agents/:id/run"],
  ["event_log", "written by the event bus (packages/events)"],
  [
    "incident_correlation",
    "computed by the Correlate button (POST /isms/incidents/correlate)",
  ],
  [
    "marketplace_security_scan",
    "queued by POST /marketplace/security-scans, processed by a worker",
  ],
  [
    "push_notification",
    "written by POST /mobile/push, one row per registered device",
  ],
  [
    "device_registration",
    "written when a mobile device registers (POST /mobile/devices)",
  ],
  ["attack_path_result", "computed by POST /isms/attack-paths"],
  [
    "fair_simulation_result",
    "computed by the Simulate button of a risk (POST /erm/risks/:id/fair/simulate); invented results would be fake",
  ],
  [
    "framework_gap_analysis",
    "computed by the Run button (POST /framework-mappings/gap-analysis)",
  ],
  ["webhook_delivery_log", "written by the webhook delivery worker"],
  [
    "audit_analytics_result",
    "computed by POST /audit-mgmt/analytics/imports/:id/analyze",
  ],
  [
    "automation_rule_execution",
    "written by the automation rule engine when a rule fires",
  ],
  [
    "sovereignty_audit_log",
    "written by the replication-monitor and sovereignty-compliance-checker workers",
  ],
  ["usage_record", "metering, written by POST /usage"],
  ["billing_invoice", "generated by the invoice-generation worker"],
  ["benchmark_pool", "aggregated by the benchmark-aggregator worker"],
  [
    "email_suppression",
    "written by the mail provider webhook (/webhooks/resend)",
  ],
  ["report_generation_log", "written when a report is generated"],
  ["translation_status", "bookkeeping of the translation import"],
  [
    "portal_session",
    "holds portal access tokens; a seeded row would ship a usable one",
  ],
  [
    "developer_app",
    "holds OAuth client credentials; a seeded row would ship a usable one",
  ],
]);

// Derived tables: a scheduled worker job recomputes them for EVERY
// organisation on every run, from data the seeds do provide. Seeding them
// would be redundant and overwritten by the next run. Each entry names its
// job, and the job is checked below to still exist and still be registered
// -- an exemption whose job was removed is an error, not a quiet pass.
//
// Deliberately NOT here: tables a job writes only when its inputs exist
// (escalations, deletion requests, test executions, snapshots over cloud
// connectors or gap analyses). On a fresh install those inputs are empty, so
// the job writes nothing and the table is a real gap.
//
// Caveat for a freshly seeded instance: these stay empty until the job's
// first run -- daily for all of them except compliance culture, which
// aggregates on the first of the month.
const DERIVED_TABLES = new Map([
  ["control_effectiveness_score", "ces-recompute"],
  ["executive_kpi_snapshot", "executive-kpi-snapshot"],
  ["security_posture_snapshot", "posture-snapshot"],
  ["resilience_score_snapshot", "resilience-score-snapshot"],
  ["assurance_score_snapshot", "assurance-snapshot"],
  ["certification_readiness_snapshot", "cert-readiness-snapshot"],
  ["architecture_health_snapshot", "architecture-health-snapshot"],
  ["compliance_culture_snapshot", "cci-monthly-aggregation"],
  ["grc_roi_calculation", "roi-calculation"],
]);

// Per-organisation configuration. A fresh tenant has none, and that is its
// correct state: the page offers the setup instead of a list. Seeding these
// does not demonstrate a feature, it pre-configures the tenant -- and several
// of them have effects (a residency rule feeds the AI egress policy, an
// access policy changes who sees what).
const CONFIG_TABLES = new Map([
  [
    "plugin",
    "global plugin catalogue; a demo row would offer an install with no package behind it",
  ],
  [
    "plugin_installation",
    "installed plugins of the organisation; the page links to the marketplace when empty",
  ],
  ["plugin_setting", "settings of an installed plugin"],
  ["portal_config", "portal configuration of the organisation"],
  [
    "region_tenant_config",
    "one row per organisation; the data-sovereignty form is shown while unset",
  ],
  [
    "user_dashboard_layout",
    "personal or organisation-default dashboard layout",
  ],
  [
    "org_risk_methodology",
    "the settings form falls back to ISO 31000, 5x5, EUR while unset",
  ],
  [
    "evidence_connector",
    "connection to an external system, set up by an admin",
  ],
  ["cloud_test_suite", "belongs to an evidence connector"],
  ["sso_config", "single sign-on setup of the organisation"],
  ["webhook_registration", "outgoing webhook, set up by an admin"],
  ["messaging_integration", "chat integration, set up by an admin"],
  ["org_branding", "branding settings form of the organisation"],
  ["agent_registration", "agent configuration of the organisation"],
  ["eam_ai_config", "AI provider configuration of the EAM assistant"],
  ["org_subscription", "created when the organisation subscribes to a plan"],
  [
    "abac_policy",
    "attribute-based access policy; a seeded policy would change who may see what",
  ],
  [
    "cross_region_replication",
    "an active row is monitored and flagged as failed once its last sync is over an hour old",
  ],
  ["data_residency_rule", "an enforced rule feeds the AI egress policy"],
  ["data_region", "global region list, maintained by the platform admin"],
  [
    "community_edition_config",
    "edition configuration, one row per organisation",
  ],
  ["custom_field_definition", "custom fields an admin defines per entity type"],
]);

// Named by application code, shown on no page. The gate counts a table as
// "read by the product" when its exported identifier appears as a word in
// application code. For these that is a false alarm, or it is an API route
// that no page calls. Demo rows would be invisible, so the honest finding is
// a missing surface, not missing data -- which is why this list is reported
// as its own figure instead of vanishing: every entry is a feature a tester
// cannot reach.
//
// An entry belongs here only while nothing outside apps/web/src/app/api calls
// its route. When a page starts to, remove the entry and seed the table.
const NO_PAGE_TABLES = new Map([
  [
    "stakeholder",
    "the identifier only matches comments, strings and ESG field names; the register has no API and no page",
  ],
  [
    "simulation_result",
    "the identifier only matches a React state name; simulations use simulation_run_result",
  ],
  [
    "portal_questionnaire_response",
    "/portals/questionnaires/:id has no caller, and nothing inserts a row",
  ],
  ["regulatory_digest", "/regulatory-changes/digests has no caller"],
  ["risk_evaluation_log", "/risks/:id/evaluation-log has no caller"],
  [
    "role_dashboard_config",
    "/role-dashboards/configs has no caller; the dashboards read /role-dashboards/data/*",
  ],
  [
    "role_dashboard_widget_preference",
    "/role-dashboards/preferences has no caller",
  ],
  ["academy_quiz_attempt", "/academy/quiz-attempts has no caller"],
  [
    "asset_type_risk_recommendation",
    "/isms/assets/:id/recommended-risks has no caller",
  ],
  ["benchmark_submission", "/maturity/benchmarks/submit has no caller"],
  ["cloud_service_catalog", "/eam/cloud/catalog has no caller"],
  [
    "cloud_test_execution",
    "/cloud-connectors/executions has no caller; its POST answers 501 on purpose",
  ],
  [
    "connector_instance",
    "only /admin/integrations reads it, which has no caller",
  ],
  ["connector_schedule", "/connectors/:id/schedules has no caller"],
  [
    "copilot_suggested_action",
    "/copilot/conversations/:id/actions has no caller",
  ],
  ["eam_bpmn_element_placement", "/eam/bpmn-placements has no caller"],
  ["eam_homepage_layout", "/eam/homepage has no caller"],
  ["eam_translation", "/eam/ai/translate has no caller"],
  ["eam_business_context", "/eam/business-contexts has no caller"],
  ["eam_context_attribute", "/eam/contexts/attributes has no caller"],
  ["it_infrastructure_check", "/devops-connectors/infra-checks has no caller"],
  ["devops_connector_config", "/devops-connectors/configs has no caller"],
  ["identity_connector_config", "/identity-connectors/configs has no caller"],
  ["evidence_freshness_config", "/connectors/freshness-config has no caller"],
  ["saas_compliance_check", "/identity-connectors/saas-checks has no caller"],
  [
    "offline_sync_state",
    "/mobile/sync is called by the mobile client only; no web page",
  ],
  ["portal_audit_trail", "/portals/audit-trail has no caller"],
  ["portal_branding", "/portals/branding has no caller"],
  [
    "portal_evidence_upload",
    "/portals/evidence has no caller; the due-diligence portal uses its own route",
  ],
  ["api_playground_snippet", "/playground/snippets has no caller"],
  ["control_library_entry", "/ics/control-library has no caller"],
  [
    "crisis_communication_log",
    "/bcms/crisis/:id/notify has no caller; the crisis page uses /log",
  ],
  [
    "entity_comment",
    "/risks/:id/comments and /controls/:id/comments have no caller",
  ],
  ["process_simulation_result", "/processes/:id/simulation/* has no caller"],
  ["architecture_rule", "/eam/rules has no caller"],
]);

// A table may carry one reason only; two would mean nobody decided.
{
  const lists = [
    ["RUNTIME_TABLES", RUNTIME_TABLES],
    ["DERIVED_TABLES", DERIVED_TABLES],
    ["CONFIG_TABLES", CONFIG_TABLES],
    ["NO_PAGE_TABLES", NO_PAGE_TABLES],
  ];
  const seen = new Map();
  for (const [name, list] of lists) {
    for (const table of list.keys()) {
      if (seen.has(table)) {
        console.error(
          "::error::" +
            table +
            " is listed in " +
            seen.get(table) +
            " and in " +
            name +
            ".",
        );
        process.exit(2);
      }
      seen.set(table, name);
    }
  }
}

const SKIP_DIRS = new Set([
  "node_modules",
  ".next",
  "dist",
  "coverage",
  "__tests__",
  "e2e",
]);

function walk(dir, exts, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walk(join(dir, e.name), exts, out);
    } else if (exts.has(extname(e.name))) {
      out.push(join(dir, e.name));
    }
  }
  return out;
}

function read(file) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

// -- declared --------------------------------------------------------------
const identOf = new Map(); // table -> exported identifier
const tableOf = new Map(); // exported identifier -> table
const fileOf = new Map(); // table -> schema file
for (const f of walk(join(ROOT, "packages/db/src/schema"), new Set([".ts"]))) {
  const re =
    /export\s+const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*pgTable\(\s*"([a-z0-9_]+)"/g;
  for (const m of read(f).matchAll(re)) {
    identOf.set(m[2], m[1]);
    tableOf.set(m[1], m[2]);
    fileOf.set(m[2], f.slice(ROOT.length + 1).replace(/\\/g, "/"));
  }
}

// -- seeded ----------------------------------------------------------------
const seeded = new Set();
const SQL_WRITE =
  /\b(?:insert\s+into|update)\s+(?:public\.)?"?([a-z0-9_]+)"?/gi;
const DRIZZLE_INSERT = /\.insert\(\s*([A-Za-z_][A-Za-z0-9_]*)/g;
const seedSources = [
  // .mjs: seeds that have to compute their rows on the installation, such
  // as the whistleblowing seed, whose text is encrypted under its key.
  ...walk(join(ROOT, "packages/db/sql"), new Set([".sql", ".mjs"])),
  ...walk(join(ROOT, "packages/db/drizzle"), new Set([".sql"])),
  ...walk(join(ROOT, "packages/db/src/seeds"), new Set([".ts"])),
  ...readdirSync(join(ROOT, "packages/db/src"))
    .filter((n) => /^seed.*\.ts$/.test(n))
    .map((n) => join(ROOT, "packages/db/src", n)),
];
for (const f of seedSources) {
  const src = read(f);
  for (const m of src.matchAll(SQL_WRITE)) seeded.add(m[1]);
  for (const m of src.matchAll(DRIZZLE_INSERT)) {
    const t = tableOf.get(m[1]);
    if (t) seeded.add(t);
  }
}

// -- named by application code ---------------------------------------------
// One alternation over every identifier and one pass per file. Searching each
// of the ~600 identifiers separately in each of the ~2500 files took minutes.
const idents = [...identOf.values()];
const namedIn = new Map(idents.map((i) => [i, 0]));
const alternation = new RegExp("\\b(" + idents.join("|") + ")\\b", "g");
const codeRoots = [join(ROOT, "apps/web/src"), join(ROOT, "apps/worker/src")];
for (const pkg of readdirSync(join(ROOT, "packages"), {
  withFileTypes: true,
})) {
  if (pkg.isDirectory() && pkg.name !== "db") {
    codeRoots.push(join(ROOT, "packages", pkg.name, "src"));
  }
}
for (const f of codeRoots.flatMap((r) => walk(r, new Set([".ts", ".tsx"])))) {
  const hits = new Set();
  for (const m of read(f).matchAll(alternation)) hits.add(m[1]);
  for (const h of hits) namedIn.set(h, namedIn.get(h) + 1);
}

// -- derived tables must still have their job ------------------------------
const registry = read(join(ROOT, "apps/worker/src/lib/job-registry.ts"));
const staleDerived = [];
for (const [table, job] of DERIVED_TABLES) {
  const file = join(ROOT, "apps/worker/src/crons", job + ".ts");
  if (!existsSync(file) || !registry.includes("../crons/" + job + '"')) {
    staleDerived.push(table + " -> " + job);
  }
}
if (staleDerived.length > 0) {
  console.error(
    "::error::DERIVED_TABLES names jobs that no longer exist or are no longer registered in apps/worker/src/lib/job-registry.ts: " +
      staleDerived.join(", ") +
      ". Without the job nothing fills the table -- seed it, or remove the exemption.",
  );
  process.exit(2);
}

// -- the gap ---------------------------------------------------------------
const gap = [];
for (const [table, ident] of identOf) {
  const files = namedIn.get(ident) ?? 0;
  if (
    files === 0 ||
    seeded.has(table) ||
    RUNTIME_TABLES.has(table) ||
    DERIVED_TABLES.has(table) ||
    CONFIG_TABLES.has(table) ||
    NO_PAGE_TABLES.has(table)
  )
    continue;
  gap.push({ table, files, schema: fileOf.get(table) });
}
gap.sort((a, b) => b.files - a.files || a.table.localeCompare(b.table));

const seededDeclared = [...seeded].filter((t) => identOf.has(t)).length;
const named = idents.filter((i) => (namedIn.get(i) ?? 0) > 0).length;

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const value = (n) => {
  const i = args.indexOf(n);
  return i === -1 ? null : args[i + 1];
};

if (flag("--json")) {
  console.log(
    JSON.stringify(
      { declared: identOf.size, seeded: seededDeclared, named, gap },
      null,
      1,
    ),
  );
} else {
  console.log("declared tables (pgTable)            : " + identOf.size);
  console.log("written by a seed or a migration     : " + seededDeclared);
  console.log("named by application code            : " + named);
  console.log("exempt as runtime-filled             : " + RUNTIME_TABLES.size);
  console.log("derived by a scheduled worker job    : " + DERIVED_TABLES.size);
  console.log("per-organisation configuration       : " + CONFIG_TABLES.size);
  console.log("named by code, shown on no page      : " + NO_PAGE_TABLES.size);
  console.log("read by the product, filled by nobody: " + gap.length);
  if (flag("--list")) {
    console.log("");
    for (const g of gap) {
      console.log(
        "  " +
          g.table.padEnd(42) +
          String(g.files).padStart(3) +
          " files  " +
          g.schema,
      );
    }
  }
}

const max = value("--max-empty");
if (max !== null) {
  const limit = Number(max);
  if (!Number.isInteger(limit)) {
    console.error(
      '::error::--max-empty needs a whole number, got "' + max + '"',
    );
    process.exit(2);
  }
  if (gap.length > limit) {
    console.error(
      "::error::" +
        gap.length +
        " tables are read by the product and written by no seed; the agreed ceiling is " +
        limit +
        ". Either seed them (packages/db/sql/seed_demo_*.sql) or, where they fill at runtime by design, add them to RUNTIME_TABLES in this script with a reason.",
    );
    process.exit(1);
  }
  console.log("\nratchet OK: " + gap.length + " <= " + limit);
}
