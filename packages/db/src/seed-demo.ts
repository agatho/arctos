// packages/db/src/seed-demo.ts
//
// `npm run db:seed:demo` — applies the reference catalogs and the demo data
// set, in dependency order, through the same postgres client the rest of the
// package uses.
//
// [E2E-TRIAGE-2026-09-02] Why this exists
// ---------------------------------------
// `db:seed:demo` used to be `scripts/seed-demo.sh`, a psql loop with four
// independent defects, each of which alone was enough to leave the database
// empty while the command printed "Done.":
//
//   1. It listed ELEVEN of the sixteen `seed_demo_*.sql` files, and the one it
//      omitted first was `seed_demo_00_platform.sql` — the file whose own
//      header says it must run BEFORE all the others, because it creates the
//      two organisations (`c2446a5c…`, `ccc4cc1c…`) and the ten personas that
//      every other demo file references. Without it, every INSERT in the other
//      ten violated a foreign key. `_11_extended`, `_12_ai_act`,
//      `_13_programmes` and `_14_july_features` were missing too — `_12` is
//      the file that seeds the AI-Act register (AIS-001 … AIS-005) the
//      `ai-act-workflow` specs look for.
//   2. It never applied the REFERENCE seeds (control catalogs, module
//      definitions, work-item types). `seed_demo_01_assets_isms.sql` writes
//      `soa_entry` rows with a foreign key into `control_catalog_entry`, so
//      without the ISO 27001 Annex A catalog it fails — and takes the rest of
//      its transaction with it.
//   3. Every psql invocation ended in `>/dev/null 2>&1 || true`. Both the
//      "relation does not exist" and the foreign-key errors were discarded,
//      so the script could not report a failure even in principle.
//   4. It read `DB_HOST`/`DB_PORT`/`DB_USER`/`DB_PASS`/`DB_NAME` from `.env`
//      and defaulted to `localhost:5432`. `.env` in this repository defines
//      `DATABASE_URL` and nothing else, and the dev database listens on 5433.
//
// Measured consequence on the environment this triage ran against: after
// `db:seed && db:seed:demo`, `asset`, `control`, `audit`, `vendor`, `dpia`,
// `finding`, `kri` and the whole `ai_*` family held ZERO rows, and roughly
// half of the E2E suite failed looking for demo data that no command had ever
// managed to write.
//
// Each file is applied on its own; a failure is reported with its Postgres
// error, the connection is rolled back so the next file starts clean, and the
// process exits non-zero at the end. Ordering below is the one `seed-all.ts`
// established (processes before BCMS, documents before the modules that link
// them, assets before SoA), extended by the four files nothing ever ran.

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import postgres from "postgres";

const SQL_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "sql");

/**
 * Reference data the demo files depend on: control/risk catalogs, module
 * definitions, work-item types. Anything listed here that is absent from the
 * directory is skipped silently — the list spans several sprints and not every
 * checkout carries every framework.
 */
const REFERENCE_SEEDS = [
  "seed_module_definitions_sprint4_9.sql",
  "seed_work_item_types_sprint5_9.sql",
  "seed_catalog_iso27001_annex_a.sql",
  "seed_catalog_iso27002_2022.sql",
  "seed_catalog_bsi_threats.sql",
  "seed_catalog_bsi_grundschutz.sql",
  "seed_catalog_nist_csf2.sql",
  "seed_catalog_cambridge_v2.sql",
  "seed_catalog_wef_global_risks.sql",
  "seed_catalog_cis_controls_v8.sql",
  "seed_catalog_gdpr.sql",
  "seed_catalog_gdpr_data_categories.sql",
  "seed_catalog_gdpr_legal_bases.sql",
  "seed_catalog_nis2.sql",
  "seed_catalog_dora.sql",
  "seed_catalog_ai_act.sql",
  "seed_catalog_iso22301.sql",
  "seed_catalog_mitre_attack.sql",
  "seed_catalog_tisax.sql",
  "seed_catalog_cobit2019.sql",
  "seed_catalog_coso_erm.sql",
  "seed_catalog_coso_icif.sql",
  "seed_catalog_idw_ps.sql",
  "seed_catalog_iia_standards.sql",
  "seed_catalog_isae3402_soc2.sql",
  "seed_catalog_toms.sql",
  "seed_catalog_owasp_asvs.sql",
  "seed_catalog_esrs.sql",
  "seed_catalog_issb_ifrs.sql",
  "seed_catalog_gri_2021.sql",
  "seed_catalog_tcfd.sql",
  "seed_catalog_eu_taxonomy.sql",
  "seed_catalog_cdp.sql",
  "seed_esrs_datapoints.sql",
  "seed_emission_factors_eu.sql",
  "seed_fachliche_stammdaten.sql",
  "seed_cross_framework_mappings.sql",
  // [OP-269] v2 to v5 were missing here too — 854 of the 943 mappings. The
  // order is binding: v1 defines `insert_mapping()`, v2 to v5 use it and do
  // not define it.
  "seed_cross_framework_mappings_v2.sql",
  "seed_cross_framework_mappings_v3.sql",
  "seed_cross_framework_mappings_v4.sql",
  "seed_cross_framework_mappings_v5.sql",
  "seed_tag_definitions.sql",
  // [OP-268] The tenant-independent half of the former `fix_soa_annex_a.sql`.
  // It belongs here; the remaining SoA rows stay in DEMO_SEEDS — see the
  // comment there and `seed_control_catalog_annex_a.sql`.
  "seed_control_catalog_annex_a.sql",
];

/**
 * Demo data, in dependency order. `00_platform` FIRST — it creates the orgs,
 * personas and roles the rest reference.
 */
const DEMO_SEEDS = [
  "seed_demo_00_platform.sql",
  // [WAVE-6C · 2026-09-07] Up to this point `fix_soa_annex_a.sql` sat in
  // REFERENCE_SEEDS, i.e. BEFORE `seed_demo_00_platform.sql` — and that was
  // reproducibly wrong on a database migrated from zero.
  //
  // The file does two things: steps 1/2 project the Annex A entries from
  // `catalog_entry` into `control_catalog_entry` (reference data,
  // tenant-independent), step 3 creates 93 `soa_entry` rows for the demo
  // organisation `c2446a5c-64f1-40a7-862a-8ab084f66f41` — and that
  // organisation only comes into being in `seed_demo_00_platform.sql`. Step 3
  // therefore violated `soa_entry_org_id_organization_id_fk`, and because the
  // runner executes every file in ONE transaction, steps 1 and 2 were rolled
  // back with it. Measured on 2026-09-07 against `grc_e2e6c` (429/429
  // migrations from zero):
  //
  //   FAIL  fix_soa_annex_a.sql: insert or update on table "soa_entry"
  //         violates foreign key constraint "soa_entry_org_id_organization_id_fk"
  //   FAIL  seed_demo_01_assets_isms.sql: null value in column
  //         "catalog_entry_id" of relation "soa_entry" violates not-null constraint
  //   FAIL  seed_demo_15_cve.sql: expected the CPE cross product to yield at
  //         least 40 matches, found 0 — did seed_demo_01_assets_isms.sql run?
  //
  // One error, three dead files: without `control_catalog_entry` the SoA
  // part of `demo_01` finds nothing, aborts the file and takes assets,
  // threats and vulnerabilities with it — after which `demo_15` can no
  // longer produce any CPE matches. On the owner's machine the file ran
  // through, because the demo organisation already existed there from an
  // EARLIER run. Exactly the class of error that only a database from zero
  // reveals.
  //
  // Moved here, not rewritten: in domain terms the file belongs after
  // 00_platform and before 01_assets_isms.
  //
  // [OP-268 · 2026-09-15] Rewritten after all, at the root: steps 1 and 2 now
  // live in `seed_control_catalog_annex_a.sql` and run as a reference seed;
  // only step 3 stays here. Moving the entry fixed THIS runner but not the
  // second one — `seed-all.ts` never had the file in any list, and it has no
  // `seed_demo_00_platform.sql` at all, so moving would not have been a fix
  // there. That is why `grc_platform` was missing assets, threats and
  // vulnerabilities again on 2026-09-14 (`assets 0`). Separate prerequisites,
  // separate files.
  "fix_soa_annex_a.sql",
  "seed_demo_data.sql", // budgets, risks, controls, treatments (base)
  "seed_demo_09_processes.sql", // processes — BCMS references them
  "seed_demo_08_documents.sql", // documents
  "seed_demo_01_assets_isms.sql", // assets, threats, vulns, SoA
  "seed_demo_02_dpms.sql", // RoPA, DPIA, DSR, breaches
  "seed_demo_03_audit.sql", // audit plans, checklists
  "seed_demo_04_tprm_contracts.sql", // vendors, contracts, SLA
  "seed_demo_05_bcms.sql", // BIA, crisis, strategies, exercises
  "seed_demo_06_kris.sql", // KRIs + measurements
  // 10 BEFORE 07: `finding.control_test_id` references `control_test`, which
  // only `seed_demo_10_control_tests.sql` creates. Both `seed-all.ts` and the
  // old shell script had 07 first, so the findings insert failed on
  // `finding_control_test_id_control_test_id_fk` every single time.
  "seed_demo_10_control_tests.sql", // control test runs
  "seed_demo_07_tasks_findings.sql", // tasks, findings
  "seed_demo_11_extended.sql", // additional risks, controls, findings
  "seed_demo_12_ai_act.sql", // EU AI Act register (AIS-001 …)
  "seed_demo_13_programmes.sql", // programme journeys
  "seed_demo_14_july_features.sql", // later feature demo rows
  // [E2E-TRIAGE-4 · 2026-09-02] CVE feed, asset CPEs, CVE/asset matches.
  // Measured before this file existed: `cve_feed_item`, `asset_cpe` and
  // `cve_asset_match` held ZERO rows on a fully seeded database, so the whole
  // vulnerability-intelligence surface had never been exercised and
  // `i-08-cve-flow` skipped itself on every run. AFTER 01, which creates the
  // assets the matches reference.
  "seed_demo_15_cve.sql",
  // [OP-317] Enterprise architecture: elements, application portfolio and
  // their relationships. scripts/audit-demo-coverage.mjs measured all three
  // tables as read by the product and written by no seed, so the whole EAM
  // surface opened empty. Needs only 00 (tenant and personas).
  "seed_demo_16_eam.sql",
  // [OP-317] Phases, steps, subtasks and history for the two journeys that
  // 13 creates and leaves empty -- one of them reported 42.5 % progress of
  // zero steps. Copied from each journey's template the way
  // lib/programme/instantiate.ts does it. AFTER 13; a no-op without it.
  "seed_demo_17_programme_journeys.sql",
  // [OP-317] ISMS assessment runs, control and risk evaluations, control
  // maturity, asset classification and overrides -- built on the tenant's
  // existing controls, assets and risk scenarios, so AFTER 01, data and 11.
  "seed_demo_18_isms.sql",
  // [OP-317] ESG metrics bound to ESRS datapoints by code, two years of
  // measurements, targets, a completed and an open double-materiality
  // assessment, annual reports. Needs seed_esrs_datapoints.sql (above).
  "seed_demo_19_esg.sql",
  // [OP-317] RCSA: a closed and an active campaign, assignments as the
  // launch route creates them, responses, and the result row the close
  // route would compute. Needs risks and controls with owners and the
  // control tests (10).
  "seed_demo_20_rcsa.sql",
  // [OP-317] Policy distributions in every state, acknowledgements with the
  // acknowledge route's own checksum, and document read confirmations.
  // Needs the documents and versions of 08 and 14.
  "seed_demo_21_policies.sql",
  // [OP-317] Three custom dashboards, one per visibility, built from the
  // widget catalogue that migration 0030 ships.
  "seed_demo_22_dashboards.sql",
  // [OP-317] Budget lines inside the five 2026 budgets and actual costs
  // booked against the controls and treatments they fund. Needs the
  // budgets of seed_demo_data.sql.
  "seed_demo_23_budget.sql",
  // [OP-317] The links between risks, controls, processes, steps, documents
  // and assets, plus review schedules and review comments. The tenant had
  // all of those entities and not one link, so the risk-control matrix
  // showed every risk as a gap. Needs data, 08, 09 and 14.
  "seed_demo_24_risk_process_links.sql",
  // [OP-317] Data protection: transfer impact assessments behind their work
  // items, retention schedules with a hold and a deletion request per state,
  // consent types with hashed records, processor agreements with the
  // Art. 28(3) checklist, privacy-by-design assessments. Needs 02 and 04.
  "seed_demo_25_dpms.sql",
  // [OP-317] Supplier due diligence: a published questionnaire template,
  // sessions in four states and their scored responses. The sessions carry
  // no token hash, so none can be opened through the portal. Needs 04.
  "seed_demo_26_tprm_questionnaires.sql",
  // [OP-317] Business continuity: exercise findings, the crisis teams and
  // the activated crisis's timeline, plan resources, BIA supplier
  // dependencies and the essential processes /finalize would derive.
  // Needs 01, 04 and 05.
  "seed_demo_27_bcms.sql",
  // [OP-317] DORA: ICT providers, ICT risks, incidents with the reporting
  // deadlines the create route computes, threat-led tests, information
  // sharing and the NIS2 cross-reference. Needs only 00.
  "seed_demo_28_dora.sql",
  // [OP-317, OP-349] The eight default report templates, GENERATED from
  // packages/reporting/src/default-templates.ts -- nothing installs them
  // otherwise. Regenerate with scripts/gen-demo-report-templates.ts.
  "seed_demo_29_report_templates.sql",
  // [OP-317] GRC Academy: three courses with lessons and quiz questions,
  // enrollments in every status. Certificates are not seeded: nothing in
  // the product issues one. Needs only 00.
  "seed_demo_30_academy.sql",
  // [OP-317] Tax CMS: the seven basic elements, tax risks, ICFR controls,
  // the GoBD archive register and tax audit preparation. Needs only 00.
  "seed_demo_31_tax_cms.sql",
  // [OP-317] EU AI Act: human oversight log, transparency entries and the
  // framework mapping for the AI systems of 12. Needs 12.
  "seed_demo_32_ai_act.sql",
  // [OP-317] Regulatory horizon: manual sources and the regulatory calendar.
  // Scan items come from the fetch job (OP-351) and are seeded in 36.
  "seed_demo_33_horizon.sql",
  // [OP-317] Enterprise architecture, second part: capability map (built
  // like POST /eam/capabilities), technology radar and its links,
  // application interfaces, data flows. Needs 02 and 16.
  "seed_demo_34_eam_capabilities.sql",
  // [OP-317] Certification wizard: an ISO 27001 readiness assessment
  // derived from the SoA the way /cert-wizard/templates derives it, its
  // evidence package and a draft mock audit. Needs 08 and 18.
  "seed_demo_35_cert_wizard.sql",
  // [OP-317] Regulatory horizon, second part: scan items in the shape the
  // fetch job writes them, from a paused rss source on example.org, and two
  // impact assessments. Needs only 00.
  "seed_demo_36_horizon_items.sql",
  // [OP-317] Business continuity, third part: contact trees, exercise
  // lessons and recovery procedures, each as its create route writes it.
  // The crisis communication log is not seeded (OP-353). Needs 01, 05, 09.
  "seed_demo_37_bcms_procedures.sql",
  // [OP-317] Third parties, second part: sub-processors, exit plans, SLA
  // definitions and measurements, the sign-off chain, contract amendments
  // and the concentration snapshot, every derived value computed like its
  // route. Needs 04.
  "seed_demo_38_tprm_lifecycle.sql",
  // [OP-317] Audit management, second part: auditor profiles, the audit
  // sign-off chain, a QA review with the route checklist and SOX
  // walkthroughs. Folders, allocations and working papers have no writer
  // (OP-354). Needs 03, seed_demo_data and 11.
  "seed_demo_39_audit_assurance.sql",
  // [OP-317] Processes, GRC layer: step BIA, sign-off chains, KPI
  // definitions, framework mappings and RoPA profiles, each as its route
  // writes it. RACI and lanes follow separately (see OP-355). Needs 02,
  // 05, 09, 14.
  "seed_demo_40_process_grc.sql",
  // [OP-317] Processes, roles: step RACI and segregation-of-duties rules on
  // the system roles every organisation has since migration 0498 (OP-355).
  // Needs 09.
  "seed_demo_41_raci_sod.sql",
  // [OP-317] Enterprise risk, second part: emerging risks, risk events,
  // interconnections, treatment links, framework mappings and appetite
  // thresholds, as their routes write them. Needs seed_demo_data and 11.
  "seed_demo_42_erm_relations.sql",
  // [OP-317] ESG, second part: emission sources and the materiality
  // assessment of 2026, as their routes write them. Collection campaigns
  // have no writer (OP-356). Needs only 00.
  "seed_demo_43_esg_sources.sql",
  // [OP-317] BI report builder: data sources, validated queries, two reports
  // with widgets, branding, a quarterly schedule with its queued run and a
  // share link. Executions stay queued: nothing renders them (OP-357).
  // Needs only 00.
  "seed_demo_44_bi_reporting.sql",
  // [OP-317] Maturity: module models consistent with the auto-calculator,
  // assessments, roadmap items and five-dimension process maturity with the
  // gap actions the route generates. The AI roadmap actions are not seeded.
  // Needs seed_demo_data and 14 (processes).
  "seed_demo_45_maturity.sql",
  // [OP-317] Continuous audit: three custom SQL rules with their recent runs
  // and the records each run flagged, plus one inactive built-in rule.
  // Needs seed_demo_data (findings, contracts, risks).
  "seed_demo_46_continuous_audit.sql",
  // [OP-317] Bow-tie analyses for two demo risks; every barrier names a demo
  // control, rated degraded where that control has an open finding.
  // Needs seed_demo_data (risks, controls).
  "seed_demo_47_bowtie.sql",
  // [OP-317] Manual compliance calendar events: recurring governance
  // meetings, trainings and deadlines. Needs seed_demo_00 only.
  "seed_demo_48_compliance_calendar.sql",
  // [OP-317] Process KPI measurements, status computed from the KPI's
  // thresholds as the measurement route does. Needs seed_demo_40.
  "seed_demo_49_kpi_measurements.sql",
  // [OP-317] Audit resource allocations and time entries, actual hours
  // recomputed as the time-entry route does. Needs seed_demo_03 and 39.
  "seed_demo_50_audit_resources.sql",
  // [OP-317] Working papers with review notes and replies, preparer,
  // reviewer and approver distinct as the transition route enforces.
  // Needs seed_demo_03.
  "seed_demo_51_working_papers.sql",
  // [OP-317] ESG data collection campaign with assignments in every status
  // the collection routes leave. Needs seed_demo_19.
  "seed_demo_52_esg_collection.sql",
  // [OP-317] Value stream maps, metrics computed with the route's formulas.
  // Needs seed_demo_data.
  "seed_demo_53_value_streams.sql",
  // [OP-317] Process template library (platform reference data, no org).
  "seed_demo_54_process_templates.sql",
  // [OP-317] Process mining event log with 40 cases. Needs seed_demo_data.
  "seed_demo_55_process_mining.sql",
  // [OP-317] Injects of the demo ransomware exercise. Needs seed 05 and
  // migration 0501.
  "seed_demo_56_exercise_injects.sql",
  // [OP-407] Finance controls with assertions, tests, walkthroughs, one
  // deficiency and the scope 2026 for the SOX / ICFR page.
  "seed_demo_57_sox_icfr.sql",
  // [OP-408] Exposure, crown jewels and connections of the seed 01 assets
  // for the attack path analysis.
  "seed_demo_58_attack_surface.sql",
  // [OP-472] CCM connector and evidence, evidence requests, monitoring rules,
  // audit samples, exception reports and root cause analyses. Needs
  // seed_demo_data (controls) and 03 (audit, findings).
  "seed_demo_59_ics_audit_operations.sql",
  // [OP-474] ESEF/XBRL, consolidation, board reports, placeholders,
  // narrative templates and attestation campaigns. Needs seeds 00 and 08.
  "seed_demo_60_financial_reporting.sql",
  // [OP-470, OP-471] Approvals, review cycles, content requests, reminder
  // rules and budget time entries. Needs seed 00 and seed_demo_data.
  "seed_demo_61_admin_workflows.sql",
  // [OP-317] Task comments, work item links, document approval steps,
  // report and export schedules (inactive), saved import mappings,
  // architecture contexts and regulatory deadlines. Needs seeds 00, 02, 07,
  // 29 and seed_demo_data.
  "seed_demo_62_collaboration_scheduling.sql",
  // [OP-317] Org units, data objects with CRUD matrix, catalogue entries
  // with lifecycle phases, architecture change requests with votes and two
  // DMN decisions. Needs seeds 00, 16 and 34 (architecture elements).
  "seed_demo_63_architecture_catalogues.sql",
  // [OP-317] A second security incident with timeline and NIS2 reports,
  // materiality IROs and stakeholder engagements, programme step links and
  // calendar completions. Needs seeds 02, 13, 17, 43 and 48. The programme
  // links insert nothing while no programme journey exists.
  "seed_demo_64_incidents_nis2_esg.sql",
  // [OP-317] FAIR parameters, prediction models, simulation scenarios with
  // parameters and comparisons, executive summaries, control test scripts
  // and checklists, organisation relationships. No computed results. Needs
  // seeds 00, 06 and seed_demo_data.
  "seed_demo_65_risk_quantification_simulation.sql",
  // [OP-317] Regulatory changes with impact assessments, regulatory
  // simulations computed from the framework catalogue and the controls at
  // seeding time, and two queued sensitivity analyses (computed by the
  // worker from the FAIR parameters of seed 65). Needs seeds 00, 65, the
  // catalogue seeds and seed_demo_data.
  "seed_demo_67_regulatory_change.sql",
  // [OP-317] Evidence connectors with their test results, health history and
  // artifacts, DevOps / identity / cloud posture results, and a rule-based
  // evidence review computed in SQL by the rules of the processor. The
  // connector results are illustrative: this build has no provider client.
  // Needs seed 00, seed_demo_data and seed 11 (controls).
  "seed_demo_68_connector_evidence.sql",
  // [OP-317] Marketplace (publishers, listings, versions, installations,
  // reviews), community contributions and four invented plugins in the
  // global extension catalogue. Needs seed 00.
  "seed_demo_69_marketplace.sql",
  // [OP-317] Audit analytics imports, audit evidence, shares with an external
  // auditor (a no-login persona created here) and risk anomalies. Needs
  // seed 00, seed_demo_data and seed 68 (evidence).
  "seed_demo_70_audit_analytics.sql",
  // [OP-317] One process with pools and lanes, RACI overrides, process
  // simulation parameters and two incident playbooks with their activations.
  // Needs seed 00, seed_demo_data and seed 64 (incident).
  "seed_demo_71_process_simulation_misc.sql",
];

/**
 * The files this runner applies, in order. Exported so a test can assert that
 * no `seed_demo_*.sql` in the directory is silently left out again — the
 * omission of `00_platform` is what made the old script a no-op.
 */
export function demoSeedFiles(dir: string = SQL_DIR): string[] {
  const ordered = [...REFERENCE_SEEDS, ...DEMO_SEEDS].filter((f) =>
    existsSync(join(dir, f)),
  );
  // Anything matching seed_demo_*.sql that the explicit list forgot still runs,
  // after the ordered set, rather than being dropped without a word.
  const extras = readdirSync(dir)
    .filter(
      (f) =>
        f.startsWith("seed_demo_") &&
        f.endsWith(".sql") &&
        !ordered.includes(f),
    )
    .sort();
  return [...ordered, ...extras];
}

/**
 * [OP-358] The runtime image ships packages/db/sql but neither tsx nor this
 * file, so scripts/docker-entrypoint.sh cannot call demoSeedFiles(). It reads
 * this manifest instead. A plain `seed_demo_*.sql` glob is not an order: it
 * runs seed_demo_01..18 before seed_demo_data.sql, which sorts last and
 * creates the risks, controls, assets and processes they reference.
 */
const DEMO_SEED_ORDER_FILE = "demo-seed-order.txt";

function demoSeedOrderManifest(dir: string = SQL_DIR): string {
  return [
    "# Generated by `npx tsx packages/db/src/seed-demo.ts --write-order`.",
    "# The order in which scripts/docker-entrypoint.sh applies the reference",
    "# and demo seeds; the same order seed-demo.ts uses. Do not edit by hand:",
    "# packages/db/tests/unit/seed-wiring.test.ts fails when it is stale.",
    ...demoSeedFiles(dir),
    "",
  ].join("\n");
}

/**
 * Demo seeds that cannot be a .sql file because their rows depend on the
 * installation. Each is a dependency-free script in packages/db/sql that
 * prints SQL; the container entrypoint pipes the same script into psql.
 *
 * seed_demo_66_whistleblowing.mjs: the whistleblowing texts are stored
 * encrypted under WB_ENCRYPTION_KEY, so they are encrypted here, with the
 * key of this installation.
 */
export const GENERATED_DEMO_SEEDS = ["seed_demo_66_whistleblowing.mjs"];

/** The SQL of a generated seed, or null when it has nothing to do here. */
async function generatedSeedSql(file: string): Promise<string | null> {
  const mod = (await import(pathToFileURL(join(SQL_DIR, file)).href)) as {
    wbSeedKey: () => Buffer | null;
    buildWhistleblowingSeedSql: (key: Buffer, keyId?: string) => string;
  };
  const key = mod.wbSeedKey();
  if (!key) return null;
  return mod.buildWhistleblowingSeedSql(
    key,
    process.env.WB_ENCRYPTION_KEY_ID?.trim() || "default",
  );
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set — seed-demo derives its connection from it. " +
        "(The shell script it replaces guessed localhost:5432 from DB_* " +
        "variables this repository does not define, and seeded nothing.)",
    );
  }

  // #SEC-F04: same guard as scripts/docker-entrypoint.sh — this creates demo
  // tenants and demo personas and must never touch a production instance.
  if (
    process.env.NODE_ENV === "production" &&
    process.env.ALLOW_DEMO_SEED_IN_PROD !== "true"
  ) {
    console.warn(
      "Refusing to seed demo data in production; set " +
        "ALLOW_DEMO_SEED_IN_PROD=true to override.",
    );
    return;
  }

  const files = demoSeedFiles();
  console.log(`Seeding reference + demo data (${files.length} files)...`);

  const sql = postgres(url, { max: 1, onnotice: () => {} });
  const failures: Array<{ file: string; message: string }> = [];
  try {
    for (const file of files) {
      const body = readFileSync(join(SQL_DIR, file), "utf8");
      try {
        await sql.unsafe(body);
        console.log(`  ok    ${file}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        failures.push({ file, message });
        console.error(`  FAIL  ${file}: ${message}`);
        // Several files open their own BEGIN. A statement that fails inside one
        // leaves the connection in "current transaction is aborted" and every
        // later file would report that instead of its own result. Reset it.
        await sql.unsafe("rollback").catch(() => undefined);
      }
    }
    // Seeds that are generated on the installation. They run last: they
    // reference rows of the files above.
    for (const file of GENERATED_DEMO_SEEDS) {
      try {
        const body = await generatedSeedSql(file);
        if (body === null) {
          console.log(`  skip  ${file} (WB_ENCRYPTION_KEY is not set)`);
          continue;
        }
        await sql.unsafe(body);
        console.log(`  ok    ${file}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        failures.push({ file, message });
        console.error(`  FAIL  ${file}: ${message}`);
        await sql.unsafe("rollback").catch(() => undefined);
      }
    }
  } finally {
    await sql.end();
  }

  if (failures.length > 0) {
    throw new Error(
      `${failures.length} of ${files.length} seed file(s) failed:\n` +
        failures.map((f) => `  - ${f.file}: ${f.message}`).join("\n"),
    );
  }
  console.log("Reference + demo data seeded.");
}

// Only run when invoked directly (`tsx src/seed-demo.ts`), not when imported by
// a test that wants `demoSeedFiles()`. `--write-order` regenerates the
// manifest the container entrypoint reads and needs no database.
if (process.argv[1]?.replace(/\\/g, "/").endsWith("/seed-demo.ts")) {
  if (process.argv.includes("--write-order")) {
    writeFileSync(join(SQL_DIR, DEMO_SEED_ORDER_FILE), demoSeedOrderManifest());
    console.log(`Wrote ${DEMO_SEED_ORDER_FILE}.`);
  } else {
    main().catch((err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    });
  }
}
