-- =============================================================================
-- ARCTOS demo data seed 68 -- evidence connectors, their test results, health
-- checks and artifacts, DevOps / identity / cloud posture results, and the
-- rule-based evidence review (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   connector_test_result      results per connector  (connectors/[id])
--   connector_health_check     reachability history   (GET connectors/[id]/health)
--   evidence_artifact          collected artifacts    (connectors: artifact tile)
--   devops_test_result         repository checks      (connectors/devops)
--   identity_test_result       identity checks        (connectors/identity)
--   cloud_compliance_snapshot  posture per provider   (connectors/cloud)
--   evidence_review_job        review runs            (evidence-review)
--   evidence_review_result     graded evidence        (evidence-review/[id])
--   evidence_review_gap        gaps per control       (evidence-review, [id])
--
-- Parents created here, because no earlier seed has them: five
-- evidence_connector rows, one devops_connector_config, one
-- identity_connector_config, two cloud_test_suite rows (the cloud dashboard
-- lists a provider only when it has a suite) and ten evidence rows on demo
-- controls (the review grades rows of the evidence table).
-- connector_test_definition is a global catalogue with generated ids and is
-- resolved by test_key.
--
-- CONNECTOR RESULTS ARE ILLUSTRATIVE. This build has no provider client:
-- POST connectors/[id]/test-run and POST identity-connectors/sync answer 501
-- and the schedule runner records nothing, so connector_test_result,
-- identity_test_result, evidence_artifact and the cloud figures have no
-- writer to copy. The rows show what a collected run looks like, with the
-- vocabulary of the Zod schemas (status, test category, resource type) and
-- of the schema comments (artifact type, health status). Within the seed
-- they agree with each other: a cloud suite lists exactly the tests that
-- have a result, the latest snapshot of a provider is the pass count of
-- those results, the identity and DevOps rows carry the same numbers as the
-- connector results of the same run.
--
-- Nothing here makes a worker send anything:
--   * The four active connectors have NO base_url on purpose.
--     connector-health-monitor requests the base URL of every active
--     connector every four hours and overwrites health_status with the
--     answer; a demo host would turn all of them unhealthy, a real host
--     would be contacted from every demo instance. Without a base URL the
--     monitor skips them. The seeded health history therefore names its
--     endpoint only in details (shape of the real writer: baseUrl,
--     httpStatus, credentialsTested), all of them reserved .example hosts.
--   * The fifth connector has a base URL and is disabled, so it is skipped
--     as well.
--   * No connector_schedule and no connector_credential rows: a due schedule
--     would only be marked failed by the runner, and credentials are sealed
--     secrets that a seed must not invent.
--   * cloud-compliance-snapshot will add one snapshot per day and cloud
--     connector from the suite totals; that is the product working, and the
--     figures stay the seeded ones.
--
-- Artifacts are metadata only: no object exists under storage_path, and
-- checksum_sha256 is the digest of the file name, not of a file. No route
-- downloads an artifact.
--
-- The evidence review is computed, not chosen. evidence-review-processor
-- grades every evidence row of the controls in scope by the rules of
-- packages/shared/src/evidence-review-rules.ts:
--
--   completeness  file name 50, size 25, type 25
--   freshness     age within the review period 100, within two periods 50,
--                 older 0 (period 31 days up to monthly controls, 92 for
--                 quarterly, 366 otherwise)
--   quality       description of 20+ characters 50, category 50
--   class         no file or freshness 0: non_compliant; completeness 100,
--                 freshness 100 and quality >= 50: compliant; else partially
--   gaps          control in scope without evidence: missing_evidence/high;
--                 all of its evidence at freshness 0: outdated/medium
--
-- The result rows below apply these rules in SQL to the seeded evidence, with
-- the start of the job as "now", and store what the processor stores
-- (confidence 100, model rules-v1, the decision log). The texts are the
-- German wording of the rule output; the processor itself writes English.
-- Which evidence belongs to which run is fixed (evidence that existed when
-- the job started, on a control in its scope), and the counters of the jobs
-- are the counts of those rows. Evidence rows are references (kind
-- "reference", a location in file_path), as POST /evidence writes them from
-- JSON: no stored file is claimed.
--
-- No job is left "pending": the processor would pick it up within five
-- minutes and review every control of the tenant, which adds some twenty
-- English gap rows to a German demo.
--
-- NOT seeded: connector_schedule, connector_credential (see above),
-- cloud_test_execution and saas_compliance_check (not in scope of this seed).
--
-- Depends on: seed_demo_00_platform (org, personas), seed_demo_data
--             (controls), connector test definitions (migration seed).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', true);

-- ── Evidence connectors (parent rows) ───────────────────────────────────────
-- Four active connectors without a base URL and one disabled connector. The
-- health columns repeat the latest health check below. capabilities are test
-- keys of the catalogue.
INSERT INTO evidence_connector
  (id, org_id, name, description, connector_type, provider_key, version, status, auth_method,
   base_url, config, capabilities, last_health_check, health_status, error_message,
   created_by, created_at, updated_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.name, v.description,
       v.connector_type, v.provider_key, '1.0.0', v.status, v.auth_method, v.base_url,
       v.config::jsonb, v.capabilities::jsonb, v.last_health_check::timestamptz,
       v.health_status, v.error_message, v.created_by::uuid, v.created_at::timestamptz,
       v.last_health_check::timestamptz
FROM (VALUES
  ('68000000-0000-4000-8001-000000000001', 'AWS Produktivkonto (eu-central-1)',
   'Liest Konfigurationsnachweise aus dem produktiven AWS-Konto: IAM, CloudTrail, S3, RDS und Security Groups. Zugriff über eine Rolle mit reinen Leserechten.',
   'aws', 'aws_iam', 'active', 'service_account', NULL,
   '{"region": "eu-central-1", "accountAlias": "demo-produktion", "readOnly": true}',
   '["aws_iam_root_mfa", "aws_iam_user_mfa", "aws_iam_access_keys_rotation", "aws_cloudtrail_enabled", "aws_s3_public_access", "aws_s3_encryption", "aws_rds_backup", "aws_sg_unrestricted_ssh"]',
   '2026-12-21 04:00:04+00', 'healthy', NULL,
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '2026-09-14 10:20:00+02'),
  ('68000000-0000-4000-8001-000000000002', 'Azure-Abonnement Produktion',
   'Liest Konfigurationsnachweise aus dem produktiven Azure-Abonnement: Entra ID, Speicherkonten, Netzwerksicherheitsgruppen, Key Vault, SQL und Diagnoseeinstellungen.',
   'azure', 'azure_ad', 'active', 'service_account', NULL,
   '{"region": "germanywestcentral", "subscriptionName": "Produktion", "readOnly": true}',
   '["azure_ad_mfa_all_users", "azure_storage_public_access", "azure_nsg_rdp_restricted", "azure_keyvault_purge_protection", "azure_sql_auditing", "azure_diagnostic_settings"]',
   '2026-12-21 04:00:09+00', 'degraded', NULL,
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '2026-09-14 11:05:00+02'),
  ('68000000-0000-4000-8001-000000000003', 'Microsoft Entra ID (Mandant der Gruppe)',
   'Prüft Identitätskontrollen im zentralen Verzeichnis: MFA-Abdeckung, inaktive Konten, bedingten Zugriff, privilegierte Rollen und Zugriffsüberprüfungen.',
   'entra_id', 'entra_id', 'active', 'oauth2', NULL,
   '{"domain": "demo-gmbh.example", "scopes": ["Reports.Read.All", "Policy.Read.All", "RoleManagement.Read.Directory"]}',
   '["entra_mfa_enforcement", "entra_stale_accounts", "entra_conditional_access", "entra_privileged_pim", "entra_access_reviews"]',
   '2026-12-21 04:00:11+00', 'healthy', NULL,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-09-21 09:30:00+02'),
  ('68000000-0000-4000-8001-000000000004', 'GitLab (selbst betrieben)',
   'Prüft die Entwicklungsplattform: Branch-Schutz, Code-Review-Abdeckung, Secret-Scanning, SAST und Abhängigkeitsprüfung in den Repositories der Gruppe „plattform“.',
   'git_platform', 'git_platform', 'active', 'api_key', NULL,
   '{"group": "plattform", "selfManaged": true}',
   '["git_branch_protection", "git_code_review_coverage", "git_secret_scanning", "git_sast_enabled", "git_dependency_scanning", "git_signed_commits"]',
   '2026-12-21 04:00:12+00', 'healthy', NULL,
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '2026-10-02 14:10:00+02'),
  ('68000000-0000-4000-8001-000000000005', 'Jira Service Management (alt)',
   'Sollte SLA-Einhaltung und Bearbeitungszeiten von Sicherheitstickets liefern. Der Host wurde im November abgeschaltet; der Konnektor ist deaktiviert, bis das Nachfolgesystem angebunden ist.',
   'issue_tracker', 'issue_tracker', 'disabled', 'basic_auth', 'https://jira.intern.example',
   '{"project": "SEC"}',
   '["issue_sla_response", "issue_sla_resolution"]',
   '2026-11-27 08:00:10+00', 'unhealthy', 'getaddrinfo ENOTFOUND jira.intern.example',
   'd4e5f6a7-b8c9-0123-def0-456789abcdef', '2026-08-03 15:45:00+02')
) AS v(id, name, description, connector_type, provider_key, status, auth_method, base_url,
       config, capabilities, last_health_check, health_status, error_message, created_by,
       created_at)
ON CONFLICT (id) DO NOTHING;

-- ── DevOps connector config (parent row) ────────────────────────────────────
-- The four repositories are the resources of the DevOps results below.
INSERT INTO devops_connector_config
  (id, org_id, connector_id, platform, platform_category, branch_protection_check,
   code_review_check, sast_enabled, secret_scanning_check, sla_compliance_check,
   docs_freshness_check, docs_freshness_max_days, endpoint_compliance_check,
   firewall_rule_check, repositories, projects, spaces, config, last_sync_at, sync_status,
   created_at, updated_at)
VALUES
  ('68000000-0000-4000-8002-000000000001', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   '68000000-0000-4000-8001-000000000004', 'gitlab', 'git_platform', true, true, true, true,
   false, false, 180, false, false,
   '["kundenportal-web", "abrechnung-service", "infrastruktur-iac", "datenplattform-etl"]'::jsonb,
   '[]'::jsonb, '[]'::jsonb,
   '{"defaultBranch": "main", "requiredApprovals": 2, "reviewWindowDays": 90}'::jsonb,
   '2026-12-21 00:42:10+01', 'synced', '2026-10-02 14:25:00+02', '2026-12-21 00:42:10+01')
ON CONFLICT (id) DO NOTHING;

-- ── Identity connector config (parent row) ──────────────────────────────────
-- tenant_id is a placeholder, not a directory id.
INSERT INTO identity_connector_config
  (id, org_id, connector_id, identity_provider, tenant_id, domain, sync_enabled,
   sync_interval, mfa_check_enabled, stale_account_days, password_policy_check,
   access_review_enabled, privileged_account_monitoring, guest_access_check,
   conditional_access_check, dlp_enabled, retention_policy_check, onboarding_check,
   offboarding_check, last_sync_at, sync_status, config, created_at, updated_at)
VALUES
  ('68000000-0000-4000-8002-000000000002', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   '68000000-0000-4000-8001-000000000003', 'entra_id',
   '00000000-0000-4000-8000-000000000068', 'demo-gmbh.example', true, 'daily', true, 90,
   true, true, true, true, true, false, false, false, false,
   '2026-12-21 00:31:40+01', 'synced',
   '{"excludeServiceAccounts": true, "breakGlassAccounts": 2}'::jsonb,
   '2026-09-21 09:40:00+02', '2026-12-21 00:31:40+01')
ON CONFLICT (id) DO NOTHING;

-- ── Cloud test suites (parent rows) ─────────────────────────────────────────
-- total_tests is the number of test keys, as POST cloud-connectors/suites
-- sets it; the pass counts are those of the connector results below.
INSERT INTO cloud_test_suite
  (id, org_id, connector_id, provider, suite_name, description, test_keys, is_enabled,
   last_run_at, last_pass_rate, total_tests, passing_tests, failing_tests, created_at,
   updated_at)
VALUES
  ('68000000-0000-4000-8002-000000000011', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   '68000000-0000-4000-8001-000000000001', 'aws', 'AWS-Basisabsicherung Produktivkonto',
   'Acht Basisprüfungen für das produktive AWS-Konto: Identitäten, Protokollierung, Datenschutz der Speicher, Verschlüsselung und Netzwerkfreigaben.',
   '["aws_iam_root_mfa", "aws_iam_user_mfa", "aws_iam_access_keys_rotation", "aws_cloudtrail_enabled", "aws_s3_public_access", "aws_s3_encryption", "aws_rds_backup", "aws_sg_unrestricted_ssh"]'::jsonb,
   true, '2026-12-21 00:10:48+01', 75.00, 8, 6, 2, '2026-09-14 10:40:00+02',
   '2026-12-21 00:10:48+01'),
  ('68000000-0000-4000-8002-000000000012', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   '68000000-0000-4000-8001-000000000002', 'azure', 'Azure-Basisabsicherung Produktion',
   'Sechs Basisprüfungen für das produktive Azure-Abonnement: MFA, öffentliche Speicher, RDP-Freigaben, Key Vault, SQL-Überwachung und Diagnoseeinstellungen.',
   '["azure_ad_mfa_all_users", "azure_storage_public_access", "azure_nsg_rdp_restricted", "azure_keyvault_purge_protection", "azure_sql_auditing", "azure_diagnostic_settings"]'::jsonb,
   true, '2026-12-21 00:20:39+01', 66.67, 6, 4, 2, '2026-09-14 11:20:00+02',
   '2026-12-21 00:20:39+01')
ON CONFLICT (id) DO NOTHING;

-- ── Connector test results ──────────────────────────────────────────────────
-- One run per connector in the night of 21 December 2026. The test
-- definition is resolved by test_key; a missing key yields no row. Name,
-- category and severity shown on connectors/[id] come from the definition.
-- artifact_ids point to evidence_artifact rows of this seed.
INSERT INTO connector_test_result
  (id, org_id, connector_id, test_definition_id, schedule_id, status, result, findings,
   resources_scanned, resources_failed, duration_ms, artifact_ids, error_message,
   executed_at, created_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.connector_id::uuid, d.id, NULL,
       v.status, v.result::jsonb, v.findings::jsonb, v.scanned, v.failed, v.duration_ms,
       v.artifact_ids::jsonb, NULL, v.executed_at::timestamptz, v.executed_at::timestamptz
FROM (VALUES
  -- AWS
  ('68000000-0000-4000-8003-000000000001', '68000000-0000-4000-8001-000000000001',
   'aws_iam_root_mfa', 'pass', 1, 0, 412, '2026-12-21 00:10:05+01',
   '{"summary": "Für das Root-Konto ist ein MFA-Gerät registriert."}', '[]',
   '["68000000-0000-4000-8005-000000000001"]'),
  ('68000000-0000-4000-8003-000000000002', '68000000-0000-4000-8001-000000000001',
   'aws_iam_user_mfa', 'fail', 42, 3, 1873, '2026-12-21 00:10:09+01',
   '{"summary": "3 von 42 IAM-Benutzern mit Konsolenzugang haben kein MFA-Gerät."}',
   '[{"resourceType": "iam_user", "resourceId": "svc-reporting-export", "severity": "high", "message": "Konsolenzugang ohne MFA-Gerät"}, {"resourceType": "iam_user", "resourceId": "ext-berater-01", "severity": "high", "message": "Konsolenzugang ohne MFA-Gerät"}, {"resourceType": "iam_user", "resourceId": "ext-berater-02", "severity": "high", "message": "Konsolenzugang ohne MFA-Gerät"}]',
   '["68000000-0000-4000-8005-000000000001"]'),
  ('68000000-0000-4000-8003-000000000003', '68000000-0000-4000-8001-000000000001',
   'aws_iam_access_keys_rotation', 'pass', 17, 0, 1204, '2026-12-21 00:10:14+01',
   '{"summary": "Alle 17 aktiven Zugriffsschlüssel sind jünger als 90 Tage."}', '[]',
   '["68000000-0000-4000-8005-000000000001"]'),
  ('68000000-0000-4000-8003-000000000004', '68000000-0000-4000-8001-000000000001',
   'aws_cloudtrail_enabled', 'pass', 1, 0, 655, '2026-12-21 00:10:19+01',
   '{"summary": "Ein regionsübergreifender Trail protokolliert Verwaltungsereignisse in allen Regionen."}',
   '[]', '["68000000-0000-4000-8005-000000000002"]'),
  ('68000000-0000-4000-8003-000000000005', '68000000-0000-4000-8001-000000000001',
   'aws_s3_public_access', 'pass', 23, 0, 2980, '2026-12-21 00:10:26+01',
   '{"summary": "Der Public Access Block ist auf Kontoebene und für alle 23 Buckets aktiv."}',
   '[]', '[]'),
  ('68000000-0000-4000-8003-000000000006', '68000000-0000-4000-8001-000000000001',
   'aws_s3_encryption', 'pass', 23, 0, 2711, '2026-12-21 00:10:32+01',
   '{"summary": "Alle 23 Buckets haben eine Standardverschlüsselung."}', '[]', '[]'),
  ('68000000-0000-4000-8003-000000000007', '68000000-0000-4000-8001-000000000001',
   'aws_rds_backup', 'pass', 6, 0, 934, '2026-12-21 00:10:38+01',
   '{"summary": "Alle 6 Datenbankinstanzen haben automatische Sicherungen mit mindestens 7 Tagen Aufbewahrung."}',
   '[]', '[]'),
  ('68000000-0000-4000-8003-000000000008', '68000000-0000-4000-8001-000000000001',
   'aws_sg_unrestricted_ssh', 'fail', 37, 2, 1522, '2026-12-21 00:10:44+01',
   '{"summary": "2 von 37 Security Groups erlauben SSH (Port 22) aus 0.0.0.0/0."}',
   '[{"resourceType": "security_group", "resourceId": "sg-demo-bastion-alt", "severity": "critical", "message": "Eingehende Regel 0.0.0.0/0 auf Port 22"}, {"resourceType": "security_group", "resourceId": "sg-demo-etl-test", "severity": "critical", "message": "Eingehende Regel 0.0.0.0/0 auf Port 22"}]',
   '["68000000-0000-4000-8005-000000000003"]'),
  -- Azure
  ('68000000-0000-4000-8003-000000000011', '68000000-0000-4000-8001-000000000002',
   'azure_ad_mfa_all_users', 'pass', 3, 0, 801, '2026-12-21 00:20:04+01',
   '{"summary": "Eine Richtlinie für bedingten Zugriff verlangt MFA für alle Benutzer; zwei Notfallkonten sind dokumentiert ausgenommen."}',
   '[]', '[]'),
  ('68000000-0000-4000-8003-000000000012', '68000000-0000-4000-8001-000000000002',
   'azure_storage_public_access', 'pass', 14, 0, 1630, '2026-12-21 00:20:10+01',
   '{"summary": "Kein Speicherkonto erlaubt anonymen Blob-Zugriff."}', '[]', '[]'),
  ('68000000-0000-4000-8003-000000000013', '68000000-0000-4000-8001-000000000002',
   'azure_nsg_rdp_restricted', 'pass', 19, 0, 1412, '2026-12-21 00:20:16+01',
   '{"summary": "Keine der 19 Netzwerksicherheitsgruppen erlaubt RDP aus dem Internet."}',
   '[]', '["68000000-0000-4000-8005-000000000004"]'),
  ('68000000-0000-4000-8003-000000000014', '68000000-0000-4000-8001-000000000002',
   'azure_keyvault_purge_protection', 'fail', 5, 1, 720, '2026-12-21 00:20:22+01',
   '{"summary": "1 von 5 Schlüsseltresoren hat keinen Löschschutz."}',
   '[{"resourceType": "key_vault", "resourceId": "kv-demo-integration", "severity": "high", "message": "Löschschutz (Purge Protection) ist nicht aktiviert"}]',
   '["68000000-0000-4000-8005-000000000004"]'),
  ('68000000-0000-4000-8003-000000000015', '68000000-0000-4000-8001-000000000002',
   'azure_sql_auditing', 'pass', 4, 0, 688, '2026-12-21 00:20:28+01',
   '{"summary": "Die Überwachung ist auf allen 4 SQL-Servern aktiv."}', '[]', '[]'),
  ('68000000-0000-4000-8003-000000000016', '68000000-0000-4000-8001-000000000002',
   'azure_diagnostic_settings', 'fail', 61, 4, 3344, '2026-12-21 00:20:35+01',
   '{"summary": "4 von 61 Ressourcen senden keine Diagnoseprotokolle an den zentralen Log-Analytics-Arbeitsbereich."}',
   '[{"resourceType": "app_service", "resourceId": "app-demo-partnerportal", "severity": "medium", "message": "Keine Diagnoseeinstellung vorhanden"}, {"resourceType": "app_service", "resourceId": "app-demo-partnerportal-staging", "severity": "medium", "message": "Keine Diagnoseeinstellung vorhanden"}, {"resourceType": "storage_account", "resourceId": "stdemopartnerdaten", "severity": "medium", "message": "Keine Diagnoseeinstellung vorhanden"}, {"resourceType": "key_vault", "resourceId": "kv-demo-integration", "severity": "medium", "message": "Keine Diagnoseeinstellung vorhanden"}]',
   '[]'),
  -- Entra ID (same figures as the identity results below)
  ('68000000-0000-4000-8003-000000000021', '68000000-0000-4000-8001-000000000003',
   'entra_conditional_access', 'pass', 11, 0, 590, '2026-12-21 00:30:06+01',
   '{"summary": "11 aktive Richtlinien für bedingten Zugriff, keine im reinen Berichtsmodus."}',
   '[]', '["68000000-0000-4000-8005-000000000006"]'),
  ('68000000-0000-4000-8003-000000000022', '68000000-0000-4000-8001-000000000003',
   'entra_privileged_pim', 'fail', 14, 3, 1105, '2026-12-21 00:30:12+01',
   '{"summary": "3 von 14 privilegierten Rollenzuweisungen sind dauerhaft statt zeitlich begrenzt über PIM."}',
   '[{"resourceType": "role_assignment", "resourceId": "adm-verzeichnis-03", "severity": "critical", "message": "Rolle „Globaler Administrator“ dauerhaft zugewiesen"}, {"resourceType": "role_assignment", "resourceId": "adm-exchange-01", "severity": "high", "message": "Rolle „Exchange-Administrator“ dauerhaft zugewiesen"}, {"resourceType": "role_assignment", "resourceId": "svc-sync-verzeichnis", "severity": "high", "message": "Rolle „Benutzeradministrator“ dauerhaft zugewiesen"}]',
   '[]'),
  ('68000000-0000-4000-8003-000000000023', '68000000-0000-4000-8001-000000000003',
   'entra_access_reviews', 'warning', 412, 32, 940, '2026-12-21 00:30:18+01',
   '{"summary": "Für 32 von 412 Konten ist die quartalsweise Zugriffsüberprüfung noch nicht abgeschlossen."}',
   '[{"resourceType": "access_review", "resourceId": "Rezertifizierung Q4 – Vertrieb", "severity": "medium", "message": "21 Konten ohne Entscheidung, Frist 31.12.2026"}, {"resourceType": "access_review", "resourceId": "Rezertifizierung Q4 – Externe", "severity": "medium", "message": "11 Konten ohne Entscheidung, Frist 31.12.2026"}]',
   '[]'),
  ('68000000-0000-4000-8003-000000000024', '68000000-0000-4000-8001-000000000003',
   'entra_stale_accounts', 'fail', 412, 9, 2260, '2026-12-21 00:30:25+01',
   '{"summary": "9 aktive Konten ohne Anmeldung seit mehr als 90 Tagen."}',
   '[{"resourceType": "user", "resourceId": "ext-0412@demo-gmbh.example", "severity": "high", "message": "Letzte Anmeldung vor 143 Tagen"}, {"resourceType": "user", "resourceId": "ext-0388@demo-gmbh.example", "severity": "high", "message": "Letzte Anmeldung vor 127 Tagen"}, {"resourceType": "user", "resourceId": "praktikum-07@demo-gmbh.example", "severity": "high", "message": "Letzte Anmeldung vor 118 Tagen"}]',
   '[]'),
  ('68000000-0000-4000-8003-000000000025', '68000000-0000-4000-8001-000000000003',
   'entra_mfa_enforcement', 'warning', 412, 13, 1988, '2026-12-21 00:30:31+01',
   '{"summary": "399 von 412 Konten haben eine MFA-Methode registriert (96,84 %)."}',
   '[{"resourceType": "user_group", "resourceId": "Neueintritte Dezember", "severity": "medium", "message": "8 Konten in der 14-tägigen Registrierungsfrist"}, {"resourceType": "user_group", "resourceId": "Externe Dienstleister", "severity": "high", "message": "5 Konten ohne MFA-Methode nach Ablauf der Frist"}]',
   '["68000000-0000-4000-8005-000000000005"]'),
  -- GitLab (same figures as the DevOps results below)
  ('68000000-0000-4000-8003-000000000031', '68000000-0000-4000-8001-000000000004',
   'git_branch_protection', 'fail', 4, 1, 733, '2026-12-21 00:40:05+01',
   '{"summary": "In 1 von 4 Repositories ist der Standard-Branch nicht geschützt."}',
   '[{"resourceType": "repository", "resourceId": "datenplattform-etl", "severity": "high", "message": "Force-Push auf main erlaubt, keine Pflichtfreigabe"}]',
   '["68000000-0000-4000-8005-000000000007"]'),
  ('68000000-0000-4000-8003-000000000032', '68000000-0000-4000-8001-000000000004',
   'git_code_review_coverage', 'warning', 4, 1, 4120, '2026-12-21 00:40:14+01',
   '{"summary": "In 1 von 4 Repositories liegt die Review-Abdeckung der letzten 90 Tage unter 95 %."}',
   '[{"resourceType": "repository", "resourceId": "datenplattform-etl", "severity": "medium", "message": "83 von 96 Merge Requests mit Freigabe durch eine zweite Person (86,46 %)"}]',
   '[]'),
  ('68000000-0000-4000-8003-000000000033', '68000000-0000-4000-8001-000000000004',
   'git_secret_scanning', 'fail', 4, 1, 1270, '2026-12-21 00:40:22+01',
   '{"summary": "In 1 von 4 Repositories ist die Secret-Erkennung nicht aktiv."}',
   '[{"resourceType": "repository", "resourceId": "datenplattform-etl", "severity": "critical", "message": "Secret-Erkennung in der Pipeline deaktiviert, Push-Schutz aus"}]',
   '["68000000-0000-4000-8005-000000000008"]'),
  ('68000000-0000-4000-8003-000000000034', '68000000-0000-4000-8001-000000000004',
   'git_sast_enabled', 'pass', 4, 0, 905, '2026-12-21 00:40:28+01',
   '{"summary": "Alle 4 Repositories führen SAST in der Pipeline des Standard-Branches aus."}',
   '[]', '[]'),
  ('68000000-0000-4000-8003-000000000035', '68000000-0000-4000-8001-000000000004',
   'git_dependency_scanning', 'pass', 4, 0, 1011, '2026-12-21 00:40:33+01',
   '{"summary": "Alle 4 Repositories prüfen ihre Abhängigkeiten bei jedem Merge Request."}',
   '[]', '[]'),
  ('68000000-0000-4000-8003-000000000036', '68000000-0000-4000-8001-000000000004',
   'git_signed_commits', 'warning', 4, 2, 640, '2026-12-21 00:40:38+01',
   '{"summary": "2 von 4 Repositories verlangen keine signierten Commits."}',
   '[{"resourceType": "repository", "resourceId": "datenplattform-etl", "severity": "medium", "message": "Push-Regel „signierte Commits“ nicht gesetzt"}, {"resourceType": "repository", "resourceId": "kundenportal-web", "severity": "medium", "message": "Push-Regel „signierte Commits“ nicht gesetzt"}]',
   '[]')
) AS v(id, connector_id, test_key, status, scanned, failed, duration_ms, executed_at, result,
       findings, artifact_ids)
JOIN connector_test_definition d ON d.test_key = v.test_key
ON CONFLICT (id) DO NOTHING;

-- ── Connector health checks ─────────────────────────────────────────────────
-- Shape of the writer (connector-health-monitor and POST connectors/[id]/
-- health): check type "reachability", details with base URL, HTTP status and
-- credentialsTested false. 401 counts as reachable; more than 3000 ms is
-- "degraded"; no answer is "unhealthy". The hosts are reserved names.
INSERT INTO connector_health_check
  (id, org_id, connector_id, status, response_time_ms, check_type, error_message, details,
   checked_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.connector_id::uuid, v.status,
       v.response_time_ms, 'reachability', v.error_message,
       jsonb_build_object('baseUrl', v.base_url, 'httpStatus', v.http_status,
                          'credentialsTested', false),
       v.checked_at::timestamptz
FROM (VALUES
  ('68000000-0000-4000-8004-000000000001', '68000000-0000-4000-8001-000000000001', 'healthy',
   212, NULL, 'https://aws-eu-central-1.cloud.example', 403, '2026-12-20 20:00:04+00'),
  ('68000000-0000-4000-8004-000000000002', '68000000-0000-4000-8001-000000000001', 'healthy',
   198, NULL, 'https://aws-eu-central-1.cloud.example', 403, '2026-12-21 00:00:03+00'),
  ('68000000-0000-4000-8004-000000000003', '68000000-0000-4000-8001-000000000001', 'healthy',
   240, NULL, 'https://aws-eu-central-1.cloud.example', 403, '2026-12-21 04:00:04+00'),
  ('68000000-0000-4000-8004-000000000004', '68000000-0000-4000-8001-000000000002', 'healthy',
   431, NULL, 'https://azure-management.cloud.example', 401, '2026-12-20 20:00:06+00'),
  ('68000000-0000-4000-8004-000000000005', '68000000-0000-4000-8001-000000000002', 'healthy',
   467, NULL, 'https://azure-management.cloud.example', 401, '2026-12-21 00:00:05+00'),
  ('68000000-0000-4000-8004-000000000006', '68000000-0000-4000-8001-000000000002', 'degraded',
   3480, NULL, 'https://azure-management.cloud.example', 401, '2026-12-21 04:00:09+00'),
  ('68000000-0000-4000-8004-000000000007', '68000000-0000-4000-8001-000000000003', 'healthy',
   305, NULL, 'https://verzeichnis-graph.cloud.example', 401, '2026-12-21 00:00:07+00'),
  ('68000000-0000-4000-8004-000000000008', '68000000-0000-4000-8001-000000000003', 'healthy',
   288, NULL, 'https://verzeichnis-graph.cloud.example', 401, '2026-12-21 04:00:11+00'),
  ('68000000-0000-4000-8004-000000000009', '68000000-0000-4000-8001-000000000004', 'healthy',
   87, NULL, 'https://gitlab.intern.example', 200, '2026-12-21 00:00:08+00'),
  ('68000000-0000-4000-8004-000000000010', '68000000-0000-4000-8001-000000000004', 'healthy',
   93, NULL, 'https://gitlab.intern.example', 200, '2026-12-21 04:00:12+00'),
  -- The retired host: last answers before the connector was disabled
  ('68000000-0000-4000-8004-000000000011', '68000000-0000-4000-8001-000000000005', 'unhealthy',
   41, 'getaddrinfo ENOTFOUND jira.intern.example', 'https://jira.intern.example', NULL,
   '2026-11-27 04:00:09+00'),
  ('68000000-0000-4000-8004-000000000012', '68000000-0000-4000-8001-000000000005', 'unhealthy',
   38, 'getaddrinfo ENOTFOUND jira.intern.example', 'https://jira.intern.example', NULL,
   '2026-11-27 08:00:10+00')
) AS v(id, connector_id, status, response_time_ms, error_message, base_url, http_status,
       checked_at)
ON CONFLICT (id) DO NOTHING;

-- ── Evidence artifacts ──────────────────────────────────────────────────────
-- Metadata of what the run of 21 December collected. No object is stored;
-- the checksum is the SHA-256 of the file name. expires_at is collected_at
-- plus the retention.
INSERT INTO evidence_artifact
  (id, org_id, connector_id, test_result_id, artifact_type, file_name, storage_path,
   file_size, mime_type, checksum_sha256, metadata, retention_days, expires_at,
   collected_at, created_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.connector_id::uuid,
       v.test_result_id::uuid, v.artifact_type, v.file_name,
       'connectors/ccc4cc1c-4b09-499c-8420-ebd8da655cd7/' || v.connector_id || '/2026/12/21/' || v.file_name,
       v.file_size, v.mime_type,
       encode(sha256(convert_to(v.file_name, 'UTF8')), 'hex'),
       v.metadata::jsonb, v.retention_days,
       v.collected_at::timestamptz + make_interval(days => v.retention_days),
       v.collected_at::timestamptz, v.collected_at::timestamptz
FROM (VALUES
  ('68000000-0000-4000-8005-000000000001', '68000000-0000-4000-8001-000000000001',
   '68000000-0000-4000-8003-000000000002', 'csv_export',
   'aws-iam-anmeldeinformationsbericht-2026-12-21.csv', 18432, 'text/csv',
   '{"source": "IAM-Anmeldeinformationsbericht", "region": "eu-central-1", "rows": 42, "testKeys": ["aws_iam_root_mfa", "aws_iam_user_mfa", "aws_iam_access_keys_rotation"]}',
   365, '2026-12-21 00:10:09+01'),
  ('68000000-0000-4000-8005-000000000002', '68000000-0000-4000-8001-000000000001',
   '68000000-0000-4000-8003-000000000004', 'config_snapshot',
   'aws-cloudtrail-konfiguration-2026-12-21.json', 6240, 'application/json',
   '{"source": "CloudTrail-Trailbeschreibung", "region": "eu-central-1", "testKeys": ["aws_cloudtrail_enabled"]}',
   365, '2026-12-21 00:10:19+01'),
  ('68000000-0000-4000-8005-000000000003', '68000000-0000-4000-8001-000000000001',
   '68000000-0000-4000-8003-000000000008', 'json_export',
   'aws-security-groups-eingehend-2026-12-21.json', 94380, 'application/json',
   '{"source": "Security-Group-Regeln (eingehend)", "region": "eu-central-1", "resources": 37, "testKeys": ["aws_sg_unrestricted_ssh"]}',
   365, '2026-12-21 00:10:44+01'),
  ('68000000-0000-4000-8005-000000000004', '68000000-0000-4000-8001-000000000002',
   '68000000-0000-4000-8003-000000000014', 'json_export',
   'azure-netzwerk-und-schluesseltresore-2026-12-21.json', 71296, 'application/json',
   '{"source": "Ressourcenabfrage Netzwerksicherheitsgruppen und Schlüsseltresore", "region": "germanywestcentral", "resources": 24, "testKeys": ["azure_nsg_rdp_restricted", "azure_keyvault_purge_protection"]}',
   365, '2026-12-21 00:20:22+01'),
  ('68000000-0000-4000-8005-000000000005', '68000000-0000-4000-8001-000000000003',
   '68000000-0000-4000-8003-000000000025', 'csv_export',
   'entra-mfa-registrierung-2026-12-21.csv', 52117, 'text/csv',
   '{"source": "Bericht Registrierungsdetails der Authentifizierungsmethoden", "rows": 412, "pseudonymised": true, "testKeys": ["entra_mfa_enforcement"]}',
   180, '2026-12-21 00:30:31+01'),
  ('68000000-0000-4000-8005-000000000006', '68000000-0000-4000-8001-000000000003',
   '68000000-0000-4000-8003-000000000021', 'config_snapshot',
   'entra-richtlinien-bedingter-zugriff-2026-12-21.json', 38904, 'application/json',
   '{"source": "Richtlinien für bedingten Zugriff", "policies": 11, "testKeys": ["entra_conditional_access"]}',
   365, '2026-12-21 00:30:06+01'),
  ('68000000-0000-4000-8005-000000000007', '68000000-0000-4000-8001-000000000004',
   '68000000-0000-4000-8003-000000000031', 'api_response',
   'gitlab-branch-schutz-plattform-2026-12-21.json', 9871, 'application/json',
   '{"source": "Geschützte Branches der Gruppe plattform", "repositories": 4, "testKeys": ["git_branch_protection"]}',
   365, '2026-12-21 00:40:05+01'),
  ('68000000-0000-4000-8005-000000000008', '68000000-0000-4000-8001-000000000004',
   '68000000-0000-4000-8003-000000000033', 'pdf_report',
   'gitlab-secret-erkennung-bericht-2026-12-21.pdf', 148225, 'application/pdf',
   '{"source": "Sicherheitsbericht der Gruppe plattform", "repositories": 4, "testKeys": ["git_secret_scanning"]}',
   365, '2026-12-21 00:40:22+01')
) AS v(id, connector_id, test_result_id, artifact_type, file_name, file_size, mime_type,
       metadata, retention_days, collected_at)
ON CONFLICT (id) DO NOTHING;

-- ── DevOps test results ─────────────────────────────────────────────────────
-- Three categories on the four repositories of the config. The dashboard
-- counts "pass" per category over the repositories and critical failures:
-- branch protection 3 of 4, code review 3 of 4, secret scanning 3, one
-- critical finding.
INSERT INTO devops_test_result
  (id, org_id, connector_id, config_id, test_category, test_name, resource_type,
   resource_name, status, severity, details, findings, metrics, compliance_rate,
   remediation_steps, executed_at, created_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
       '68000000-0000-4000-8001-000000000004', '68000000-0000-4000-8002-000000000001',
       v.test_category, v.test_name, 'repository', v.resource_name, v.status, v.severity,
       v.details::jsonb, v.findings::jsonb, v.metrics::jsonb, v.compliance_rate,
       v.remediation_steps, v.executed_at::timestamptz, v.executed_at::timestamptz
FROM (VALUES
  ('68000000-0000-4000-8006-000000000001', 'branch_protection',
   'Branch-Schutz auf dem Standard-Branch', 'kundenportal-web', 'pass', 'high',
   '{"branch": "main", "forcePushAllowed": false, "requiredApprovals": 2}', '[]',
   '{"protectedBranches": 3}', 100.00, NULL, '2026-12-21 00:40:05+01'),
  ('68000000-0000-4000-8006-000000000002', 'branch_protection',
   'Branch-Schutz auf dem Standard-Branch', 'abrechnung-service', 'pass', 'high',
   '{"branch": "main", "forcePushAllowed": false, "requiredApprovals": 2}', '[]',
   '{"protectedBranches": 2}', 100.00, NULL, '2026-12-21 00:40:06+01'),
  ('68000000-0000-4000-8006-000000000003', 'branch_protection',
   'Branch-Schutz auf dem Standard-Branch', 'infrastruktur-iac', 'pass', 'high',
   '{"branch": "main", "forcePushAllowed": false, "requiredApprovals": 2}', '[]',
   '{"protectedBranches": 2}', 100.00, NULL, '2026-12-21 00:40:07+01'),
  ('68000000-0000-4000-8006-000000000004', 'branch_protection',
   'Branch-Schutz auf dem Standard-Branch', 'datenplattform-etl', 'fail', 'high',
   '{"branch": "main", "forcePushAllowed": true, "requiredApprovals": 0}',
   '[{"severity": "high", "message": "Force-Push auf main ist erlaubt"}, {"severity": "high", "message": "Merge ohne Freigabe einer zweiten Person möglich"}]',
   '{"protectedBranches": 0}', 0.00,
   'Den Branch main schützen: Force-Push sperren, Merge nur über Merge Request mit zwei Freigaben zulassen und die Regel auf Gruppenebene vererben, damit neue Repositories sie automatisch erhalten.',
   '2026-12-21 00:40:08+01'),
  ('68000000-0000-4000-8006-000000000005', 'code_review',
   'Review-Abdeckung der Merge Requests (90 Tage)', 'kundenportal-web', 'pass', 'high',
   '{"windowDays": 90, "threshold": 95}', '[]',
   '{"mergeRequests": 214, "reviewed": 214}', 100.00, NULL, '2026-12-21 00:40:14+01'),
  ('68000000-0000-4000-8006-000000000006', 'code_review',
   'Review-Abdeckung der Merge Requests (90 Tage)', 'abrechnung-service', 'pass', 'high',
   '{"windowDays": 90, "threshold": 95}', '[]',
   '{"mergeRequests": 127, "reviewed": 125}', 98.43, NULL, '2026-12-21 00:40:15+01'),
  ('68000000-0000-4000-8006-000000000007', 'code_review',
   'Review-Abdeckung der Merge Requests (90 Tage)', 'infrastruktur-iac', 'pass', 'high',
   '{"windowDays": 90, "threshold": 95}', '[]',
   '{"mergeRequests": 58, "reviewed": 58}', 100.00, NULL, '2026-12-21 00:40:16+01'),
  ('68000000-0000-4000-8006-000000000008', 'code_review',
   'Review-Abdeckung der Merge Requests (90 Tage)', 'datenplattform-etl', 'warning', 'medium',
   '{"windowDays": 90, "threshold": 95}',
   '[{"severity": "medium", "message": "13 Merge Requests wurden vom Autor selbst zusammengeführt"}]',
   '{"mergeRequests": 96, "reviewed": 83}', 86.46,
   'Selbstfreigaben im Projekt unterbinden („Autor darf nicht freigeben“) und die 13 betroffenen Merge Requests nachträglich durch eine zweite Person sichten lassen.',
   '2026-12-21 00:40:17+01'),
  ('68000000-0000-4000-8006-000000000009', 'secret_scanning',
   'Secret-Erkennung und Push-Schutz', 'kundenportal-web', 'pass', 'critical',
   '{"pipelineJob": true, "pushProtection": true}', '[]',
   '{"openDetections": 0}', 100.00, NULL, '2026-12-21 00:40:22+01'),
  ('68000000-0000-4000-8006-000000000010', 'secret_scanning',
   'Secret-Erkennung und Push-Schutz', 'abrechnung-service', 'pass', 'critical',
   '{"pipelineJob": true, "pushProtection": true}', '[]',
   '{"openDetections": 0}', 100.00, NULL, '2026-12-21 00:40:23+01'),
  ('68000000-0000-4000-8006-000000000011', 'secret_scanning',
   'Secret-Erkennung und Push-Schutz', 'infrastruktur-iac', 'pass', 'critical',
   '{"pipelineJob": true, "pushProtection": true}', '[]',
   '{"openDetections": 0}', 100.00, NULL, '2026-12-21 00:40:24+01'),
  ('68000000-0000-4000-8006-000000000012', 'secret_scanning',
   'Secret-Erkennung und Push-Schutz', 'datenplattform-etl', 'fail', 'critical',
   '{"pipelineJob": false, "pushProtection": false}',
   '[{"severity": "critical", "message": "Secret-Erkennung ist in der Pipeline deaktiviert"}, {"severity": "high", "message": "Push-Schutz ist für das Projekt ausgeschaltet"}]',
   '{"openDetections": null}', 0.00,
   'Secret-Erkennung in der Pipeline wieder einschalten, Push-Schutz aktivieren und die Historie des Repositories einmalig vollständig prüfen. Gefundene Zugangsdaten gelten als kompromittiert und sind zu erneuern.',
   '2026-12-21 00:40:25+01')
) AS v(id, test_category, test_name, resource_name, status, severity, details, findings,
       metrics, compliance_rate, remediation_steps, executed_at)
ON CONFLICT (id) DO NOTHING;

-- ── Identity test results ───────────────────────────────────────────────────
-- One run over seven categories on 21 December and the MFA result of the week
-- before. The dashboard takes total users from the newest row (the MFA row,
-- executed last), averages the MFA rate over the rows it reads and sums the
-- non-compliant users of the stale-account rows.
INSERT INTO identity_test_result
  (id, org_id, connector_id, config_id, test_category, test_name, status, severity,
   total_users, compliant_users, non_compliant_users, compliance_rate, findings, evidence,
   remediation_steps, executed_at, created_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
       '68000000-0000-4000-8001-000000000003', '68000000-0000-4000-8002-000000000002',
       v.test_category, v.test_name, v.status, v.severity, v.total_users, v.compliant_users,
       v.total_users - v.compliant_users,
       round(v.compliant_users * 100.0 / v.total_users, 2),
       v.findings::jsonb, v.evidence::jsonb, v.remediation_steps,
       v.executed_at::timestamptz, v.executed_at::timestamptz
FROM (VALUES
  ('68000000-0000-4000-8007-000000000001', 'mfa_enforcement',
   'MFA-Registrierung aller Benutzerkonten', 'warning', 'critical', 409, 385,
   '[{"group": "Externe Dienstleister", "count": 11, "message": "Konten ohne MFA-Methode"}, {"group": "Neueintritte", "count": 13, "message": "Konten in der Registrierungsfrist"}]',
   '{"report": "Registrierungsdetails der Authentifizierungsmethoden", "excludedServiceAccounts": 38}',
   'Externe Konten ohne MFA-Methode nach Ablauf der 14-tägigen Frist sperren; Neueintritte am ersten Arbeitstag durch die Registrierung führen.',
   '2026-12-14 00:30:29+01'),
  ('68000000-0000-4000-8007-000000000002', 'conditional_access',
   'Richtlinien für bedingten Zugriff decken alle Konten ab', 'pass', 'high', 412, 412,
   '[]',
   '{"policies": 11, "reportOnly": 0, "artifactId": "68000000-0000-4000-8005-000000000006"}',
   NULL, '2026-12-21 00:30:06+01'),
  ('68000000-0000-4000-8007-000000000003', 'password_policy',
   'Kennwortrichtlinie und Sperrliste', 'pass', 'medium', 412, 412,
   '[]', '{"minLength": 14, "bannedPasswordList": true, "smartLockout": true}',
   NULL, '2026-12-21 00:30:09+01'),
  ('68000000-0000-4000-8007-000000000004', 'privileged_accounts',
   'Privilegierte Rollen nur zeitlich begrenzt (PIM)', 'fail', 'critical', 14, 11,
   '[{"account": "adm-verzeichnis-03", "role": "Globaler Administrator", "message": "Dauerhafte Zuweisung"}, {"account": "adm-exchange-01", "role": "Exchange-Administrator", "message": "Dauerhafte Zuweisung"}, {"account": "svc-sync-verzeichnis", "role": "Benutzeradministrator", "message": "Dauerhafte Zuweisung"}]',
   '{"eligibleAssignments": 11, "permanentAssignments": 3, "breakGlassAccounts": 2}',
   'Die drei dauerhaften Zuweisungen in berechtigte Zuweisungen mit Aktivierung über PIM umwandeln (maximal 8 Stunden, Begründung und MFA bei Aktivierung). Das Dienstkonto auf eine eigene Rolle mit minimalen Rechten umstellen.',
   '2026-12-21 00:30:12+01'),
  ('68000000-0000-4000-8007-000000000005', 'guest_access',
   'Gastkonten mit Sponsor und aktueller Nutzung', 'warning', 'medium', 37, 31,
   '[{"count": 4, "message": "Gastkonten ohne eingetragenen Sponsor"}, {"count": 2, "message": "Gastkonten ohne Anmeldung seit mehr als 180 Tagen"}]',
   '{"guestInviteRestriction": "nur Administratoren und Gasteinladende"}',
   'Für die vier Gastkonten einen Sponsor eintragen lassen und die beiden ungenutzten Gastkonten entfernen.',
   '2026-12-21 00:30:15+01'),
  ('68000000-0000-4000-8007-000000000006', 'access_review',
   'Quartalsweise Zugriffsüberprüfung abgeschlossen', 'warning', 'high', 412, 380,
   '[{"review": "Rezertifizierung Q4 – Vertrieb", "count": 21, "message": "Konten ohne Entscheidung"}, {"review": "Rezertifizierung Q4 – Externe", "count": 11, "message": "Konten ohne Entscheidung"}]',
   '{"reviews": 6, "completedReviews": 4, "dueDate": "2026-12-31"}',
   'Die Prüfer der beiden offenen Überprüfungen erinnern; nicht entschiedene Zugriffe werden zum Fristende automatisch entzogen.',
   '2026-12-21 00:30:18+01'),
  ('68000000-0000-4000-8007-000000000007', 'stale_accounts',
   'Aktive Konten ohne Anmeldung seit mehr als 90 Tagen', 'fail', 'high', 412, 403,
   '[{"account": "ext-0412@demo-gmbh.example", "daysInactive": 143}, {"account": "ext-0388@demo-gmbh.example", "daysInactive": 127}, {"account": "praktikum-07@demo-gmbh.example", "daysInactive": 118}, {"count": 6, "message": "weitere Konten zwischen 91 und 110 Tagen"}]',
   '{"thresholdDays": 90, "excludedServiceAccounts": 38}',
   'Die neun Konten sperren und nach 30 Tagen ohne Rückmeldung der Führungskraft löschen. Für externe Konten ein Ablaufdatum bei der Anlage verpflichtend machen.',
   '2026-12-21 00:30:25+01'),
  ('68000000-0000-4000-8007-000000000008', 'mfa_enforcement',
   'MFA-Registrierung aller Benutzerkonten', 'warning', 'critical', 412, 399,
   '[{"group": "Externe Dienstleister", "count": 5, "message": "Konten ohne MFA-Methode nach Ablauf der Frist"}, {"group": "Neueintritte Dezember", "count": 8, "message": "Konten in der Registrierungsfrist"}]',
   '{"report": "Registrierungsdetails der Authentifizierungsmethoden", "excludedServiceAccounts": 38, "artifactId": "68000000-0000-4000-8005-000000000005"}',
   'Die fünf externen Konten ohne MFA-Methode sperren, bis die Registrierung nachgeholt ist.',
   '2026-12-21 00:30:31+01')
) AS v(id, test_category, test_name, status, severity, total_users, compliant_users, findings,
       evidence, remediation_steps, executed_at)
ON CONFLICT (id) DO NOTHING;

-- ── Cloud compliance snapshots ──────────────────────────────────────────────
-- Six weekly snapshots per provider. Score is passing / total of the suite
-- (8 checks for AWS, 6 for Azure), as cloud-compliance-snapshot computes it;
-- failing checks are split by the severity of their test definition, the
-- category scores are the pass rate per test category, and the trend is the
-- change against the snapshot before. The newest row of each provider equals
-- the suite and the connector results above.
INSERT INTO cloud_compliance_snapshot
  (id, org_id, connector_id, provider, snapshot_date, overall_score, category_scores,
   total_checks, passing_checks, failing_checks, critical_findings, high_findings,
   medium_findings, low_findings, trend_direction, trend_delta, created_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.connector_id::uuid, v.provider,
       v.snapshot_date::timestamptz, round(v.passing * 100.0 / v.total, 2),
       v.category_scores::jsonb, v.total, v.passing, v.total - v.passing, v.critical, v.high,
       v.medium, 0, v.trend_direction, v.trend_delta, v.snapshot_date::timestamptz
FROM (VALUES
  ('68000000-0000-4000-8008-000000000001', '68000000-0000-4000-8001-000000000001', 'aws',
   '2026-11-16 01:00:00+01', 8, 4, 2, 2, 0, 'stable', 0.00,
   '{"iam": 66.67, "logging": 100, "data_protection": 0, "encryption": 100, "network": 0}'),
  ('68000000-0000-4000-8008-000000000002', '68000000-0000-4000-8001-000000000001', 'aws',
   '2026-11-23 01:00:00+01', 8, 5, 1, 2, 0, 'up', 12.50,
   '{"iam": 66.67, "logging": 100, "data_protection": 50, "encryption": 100, "network": 0}'),
  ('68000000-0000-4000-8008-000000000003', '68000000-0000-4000-8001-000000000001', 'aws',
   '2026-11-30 01:00:00+01', 8, 5, 1, 2, 0, 'stable', 0.00,
   '{"iam": 66.67, "logging": 100, "data_protection": 50, "encryption": 100, "network": 0}'),
  ('68000000-0000-4000-8008-000000000004', '68000000-0000-4000-8001-000000000001', 'aws',
   '2026-12-07 01:00:00+01', 8, 6, 1, 1, 0, 'up', 12.50,
   '{"iam": 66.67, "logging": 100, "data_protection": 100, "encryption": 100, "network": 0}'),
  ('68000000-0000-4000-8008-000000000005', '68000000-0000-4000-8001-000000000001', 'aws',
   '2026-12-14 01:00:00+01', 8, 6, 1, 1, 0, 'stable', 0.00,
   '{"iam": 66.67, "logging": 100, "data_protection": 100, "encryption": 100, "network": 0}'),
  ('68000000-0000-4000-8008-000000000006', '68000000-0000-4000-8001-000000000001', 'aws',
   '2026-12-21 01:00:00+01', 8, 6, 1, 1, 0, 'stable', 0.00,
   '{"iam": 66.67, "logging": 100, "data_protection": 100, "encryption": 100, "network": 0}'),
  ('68000000-0000-4000-8008-000000000011', '68000000-0000-4000-8001-000000000002', 'azure',
   '2026-11-16 01:00:00+01', 6, 3, 1, 1, 1, 'stable', 0.00,
   '{"iam": 100, "data_protection": 0, "network": 100, "encryption": 0, "logging": 50}'),
  ('68000000-0000-4000-8008-000000000012', '68000000-0000-4000-8001-000000000002', 'azure',
   '2026-11-23 01:00:00+01', 6, 3, 1, 1, 1, 'stable', 0.00,
   '{"iam": 100, "data_protection": 0, "network": 100, "encryption": 0, "logging": 50}'),
  ('68000000-0000-4000-8008-000000000013', '68000000-0000-4000-8001-000000000002', 'azure',
   '2026-11-30 01:00:00+01', 6, 4, 0, 1, 1, 'up', 16.67,
   '{"iam": 100, "data_protection": 100, "network": 100, "encryption": 0, "logging": 50}'),
  ('68000000-0000-4000-8008-000000000014', '68000000-0000-4000-8001-000000000002', 'azure',
   '2026-12-07 01:00:00+01', 6, 5, 0, 1, 0, 'up', 16.66,
   '{"iam": 100, "data_protection": 100, "network": 100, "encryption": 0, "logging": 100}'),
  ('68000000-0000-4000-8008-000000000015', '68000000-0000-4000-8001-000000000002', 'azure',
   '2026-12-14 01:00:00+01', 6, 4, 0, 1, 1, 'down', -16.66,
   '{"iam": 100, "data_protection": 100, "network": 100, "encryption": 0, "logging": 50}'),
  ('68000000-0000-4000-8008-000000000016', '68000000-0000-4000-8001-000000000002', 'azure',
   '2026-12-21 01:00:00+01', 6, 4, 0, 1, 1, 'stable', 0.00,
   '{"iam": 100, "data_protection": 100, "network": 100, "encryption": 0, "logging": 50}')
) AS v(id, connector_id, provider, snapshot_date, total, passing, critical, high, medium,
       trend_direction, trend_delta, category_scores)
ON CONFLICT (id) DO NOTHING;

-- ── Evidence on demo controls (parent rows of the review) ───────────────────
-- References to documents kept in the document store, as POST /evidence
-- records them from JSON. The fifth row has neither size nor type and a
-- short description, so the review grades it as incomplete. Controls 205 and
-- 208 of the ISMS core set and 1102 and 1103 get no evidence: they are the
-- missing-evidence gaps.
INSERT INTO evidence
  (id, org_id, entity_type, entity_id, category, file_name, file_path, file_size,
   mime_type, description, uploaded_by, created_at, kind)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'control', v.control_id::uuid,
       v.category::evidence_category, v.file_name, v.file_path, v.file_size, v.mime_type,
       v.description, v.uploaded_by::uuid, v.created_at::timestamptz, 'reference'
FROM (VALUES
  ('68000000-0000-4000-8009-000000000001', 'd0000000-0000-0000-0000-000000000201', 'document',
   'Informationssicherheitsleitlinie_v4.2_freigegeben.pdf',
   'DMS/ISMS/Richtlinien/2026/Informationssicherheitsleitlinie_v4.2_freigegeben.pdf',
   482133, 'application/pdf',
   'Von der Geschäftsführung am 09.02.2026 freigegebene Fassung 4.2 der Informationssicherheitsleitlinie mit Unterschriftenseite.',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-02-10 11:15:00+01'),
  ('68000000-0000-4000-8009-000000000002', 'd0000000-0000-0000-0000-000000000202', 'report',
   'Rezertifizierung_Berechtigungen_Q2-2026.xlsx',
   'DMS/ISMS/Nachweise/2026/Q2/Rezertifizierung_Berechtigungen_Q2-2026.xlsx',
   96412, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
   'Ergebnis der Berechtigungsrezertifizierung für das zweite Quartal 2026: 1.284 geprüfte Zuweisungen, 47 entzogen, je Fachbereich abgezeichnet.',
   'd4e5f6a7-b8c9-0123-def0-456789abcdef', '2026-06-30 10:00:00+02'),
  ('68000000-0000-4000-8009-000000000003', 'd0000000-0000-0000-0000-000000000202', 'report',
   'Rezertifizierung_Berechtigungen_Q4-2026_Zwischenstand.xlsx',
   'DMS/ISMS/Nachweise/2026/Q4/Rezertifizierung_Berechtigungen_Q4-2026_Zwischenstand.xlsx',
   88270, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
   'Zwischenstand der Berechtigungsrezertifizierung für das vierte Quartal 2026: vier von sechs Kampagnen abgeschlossen, 31 Zuweisungen entzogen.',
   'd4e5f6a7-b8c9-0123-def0-456789abcdef', '2026-11-20 16:30:00+01'),
  ('68000000-0000-4000-8009-000000000004', 'd0000000-0000-0000-0000-000000000203', 'log_export',
   'Sicherungsprotokoll_KW38-2026.csv',
   'DMS/ISMS/Nachweise/2026/Q3/Sicherungsprotokoll_KW38-2026.csv',
   23871, 'text/csv',
   'Protokoll der täglichen Sicherungsläufe der Kalenderwoche 38 für alle produktiven Systeme: 147 Läufe, davon 146 erfolgreich, ein Lauf wiederholt.',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '2026-09-20 08:45:00+02'),
  ('68000000-0000-4000-8009-000000000005', 'd0000000-0000-0000-0000-000000000203', 'document',
   'Wiederherstellungstest_2026-11.docx',
   'Netzlaufwerk IT-Betrieb/Wiederherstellungstests/Wiederherstellungstest_2026-11.docx',
   NULL, NULL, 'Restore-Test Nov.',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '2026-12-01 14:20:00+01'),
  ('68000000-0000-4000-8009-000000000006', 'd0000000-0000-0000-0000-000000000204', 'report',
   'Schwachstellenscan_intern_2026-12-07.pdf',
   'DMS/ISMS/Nachweise/2026/Q4/Schwachstellenscan_intern_2026-12-07.pdf',
   1284096, 'application/pdf',
   'Bericht des wöchentlichen internen Schwachstellenscans vom 07.12.2026: 312 Systeme, keine kritische, 14 hohe Schwachstellen mit zugewiesenen Tickets.',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '2026-12-08 09:10:00+01'),
  ('68000000-0000-4000-8009-000000000007', 'd0000000-0000-0000-0000-000000000206', 'config_export',
   'Verschluesselungsstatus_Endgeraete_2026-07.csv',
   'DMS/ISMS/Nachweise/2026/Q3/Verschluesselungsstatus_Endgeraete_2026-07.csv',
   41550, 'text/csv',
   'Export des Verschlüsselungsstatus aller verwalteten Endgeräte vom 15.07.2026: 631 von 638 Geräten vollständig verschlüsselt.',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '2026-07-15 13:00:00+02'),
  ('68000000-0000-4000-8009-000000000008', 'd0000000-0000-0000-0000-000000000207', 'report',
   'Teilnahmeliste_Awareness-Schulung_2026-11.pdf',
   'DMS/ISMS/Nachweise/2026/Q4/Teilnahmeliste_Awareness-Schulung_2026-11.pdf',
   73904, 'application/pdf',
   'Auswertung der Security-Awareness-Schulung im November 2026: 389 von 412 Beschäftigten haben das Modul „Phishing erkennen“ abgeschlossen.',
   'd4e5f6a7-b8c9-0123-def0-456789abcdef', '2026-11-28 15:40:00+01'),
  ('68000000-0000-4000-8009-000000000009', 'd0000000-0000-0000-0000-000000001101', 'report',
   'Patch-Compliance_Server_2026-12-10.pdf',
   'DMS/ISMS/Nachweise/2026/Q4/Patch-Compliance_Server_2026-12-10.pdf',
   356881, 'application/pdf',
   'Bericht zur Patch-Compliance der Server vom 10.12.2026: 97,4 % der Systeme innerhalb der Frist von 72 Stunden für kritische Aktualisierungen.',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '2026-12-10 10:05:00+01'),
  ('68000000-0000-4000-8009-000000000010', 'd0000000-0000-0000-0000-000000001104', 'report',
   'Externer_Schwachstellenscan_2026-10-29.pdf',
   'DMS/ISMS/Nachweise/2026/Q4/Externer_Schwachstellenscan_2026-10-29.pdf',
   918240, 'application/pdf',
   'Bericht des externen Schwachstellenscans vom 29.10.2026 über alle aus dem Internet erreichbaren Adressen: zwei mittlere Befunde, keine hohen.',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '2026-10-30 09:30:00+01')
) AS v(id, control_id, category, file_name, file_path, file_size, mime_type, description,
       uploaded_by, created_at)
WHERE EXISTS (SELECT 1 FROM control c WHERE c.id = v.control_id::uuid)
ON CONFLICT (id) DO NOTHING;

-- ── Evidence review jobs ────────────────────────────────────────────────────
-- Three completed runs carry the counters of the result and gap rows below
-- (model rules-v1, confidence 100, no tokens, as the processor stores them).
-- One run was cancelled while it was shown as running, one failed. The
-- scope filter is the shape of createEvidenceReviewJobSchema.
INSERT INTO evidence_review_job
  (id, org_id, name, description, scope, scope_filter, status, total_artifacts,
   reviewed_artifacts, compliant_artifacts, non_compliant_artifacts, gaps_identified,
   overall_confidence, model, total_tokens_used, duration_ms, error_message, started_at,
   completed_at, created_by, created_at, updated_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.name, v.description, v.scope,
       v.scope_filter::jsonb, v.status, v.total, v.total, v.compliant, v.non_compliant,
       v.gaps, v.confidence, v.model, 0, v.duration_ms, v.error_message,
       v.started_at::timestamptz, v.completed_at::timestamptz, v.created_by::uuid,
       v.created_at::timestamptz,
       coalesce(v.completed_at, v.updated_at)::timestamptz
FROM (VALUES
  ('68000000-0000-4000-8010-000000000001', 'Nachweisprüfung ISMS-Kernkontrollen Q3/2026',
   'Prüfung der Nachweise zu den acht ISMS-Kernkontrollen zum Ende des dritten Quartals, als Vorbereitung auf die Managementbewertung.',
   'control',
   '{"controlIds": ["d0000000-0000-0000-0000-000000000201", "d0000000-0000-0000-0000-000000000202", "d0000000-0000-0000-0000-000000000203", "d0000000-0000-0000-0000-000000000204", "d0000000-0000-0000-0000-000000000205", "d0000000-0000-0000-0000-000000000206", "d0000000-0000-0000-0000-000000000207", "d0000000-0000-0000-0000-000000000208"]}',
   'completed', 4, 2, 1, 5, 100.00, 'rules-v1', 388, NULL,
   '2026-10-05 09:05:02+02', '2026-10-05 09:05:02.388+02',
   'd4e5f6a7-b8c9-0123-def0-456789abcdef', '2026-10-05 09:02:17+02', NULL),
  ('68000000-0000-4000-8010-000000000002', 'Nachweisprüfung vor dem Stichtag (abgebrochen)',
   'Versehentlich ohne Eingrenzung gestartet; der Lauf blieb nach einem Neustart des Workers als laufend stehen und wurde abgebrochen.',
   'all', '{}',
   'cancelled', 0, 0, 0, 0, NULL, NULL, NULL, NULL,
   '2026-11-03 14:10:01+01', NULL,
   'd4e5f6a7-b8c9-0123-def0-456789abcdef', '2026-11-03 14:07:44+01', '2026-11-03 14:21:30+01'),
  ('68000000-0000-4000-8010-000000000003', 'Nachweisprüfung ISMS-Kernkontrollen Q4/2026',
   'Prüfung der Nachweise zu den acht ISMS-Kernkontrollen vor dem Überwachungsaudit im Januar 2027.',
   'control',
   '{"controlIds": ["d0000000-0000-0000-0000-000000000201", "d0000000-0000-0000-0000-000000000202", "d0000000-0000-0000-0000-000000000203", "d0000000-0000-0000-0000-000000000204", "d0000000-0000-0000-0000-000000000205", "d0000000-0000-0000-0000-000000000206", "d0000000-0000-0000-0000-000000000207", "d0000000-0000-0000-0000-000000000208"]}',
   'completed', 8, 4, 2, 3, 100.00, 'rules-v1', 512, NULL,
   '2026-12-14 08:35:01+01', '2026-12-14 08:35:01.512+01',
   'd4e5f6a7-b8c9-0123-def0-456789abcdef', '2026-12-14 08:31:40+01', NULL),
  ('68000000-0000-4000-8010-000000000004', 'Nachweisprüfung technische Kontrollen',
   'Patch-Management, privilegierte Zugriffe, Awareness-Training und externer Schwachstellenscan.',
   'control',
   '{"controlIds": ["d0000000-0000-0000-0000-000000001101", "d0000000-0000-0000-0000-000000001102", "d0000000-0000-0000-0000-000000001103", "d0000000-0000-0000-0000-000000001104"]}',
   'failed', 0, 0, 0, 0, NULL, NULL, NULL, 'Connection terminated unexpectedly',
   '2026-12-15 17:50:02+01', NULL,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-12-15 17:46:09+01', '2026-12-15 17:50:03+01'),
  ('68000000-0000-4000-8010-000000000005', 'Nachweisprüfung technische Kontrollen (Wiederholung)',
   'Wiederholung des fehlgeschlagenen Laufs vom Vortag: Patch-Management, privilegierte Zugriffe, Awareness-Training und externer Schwachstellenscan.',
   'control',
   '{"controlIds": ["d0000000-0000-0000-0000-000000001101", "d0000000-0000-0000-0000-000000001102", "d0000000-0000-0000-0000-000000001103", "d0000000-0000-0000-0000-000000001104"]}',
   'completed', 2, 1, 0, 2, 100.00, 'rules-v1', 291, NULL,
   '2026-12-16 09:15:01+01', '2026-12-16 09:15:01.291+01',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-12-16 09:12:55+01', NULL)
) AS v(id, name, description, scope, scope_filter, status, total, compliant, non_compliant,
       gaps, confidence, model, duration_ms, error_message, started_at, completed_at,
       created_by, created_at, updated_at)
ON CONFLICT (id) DO NOTHING;

-- ── Evidence review results ─────────────────────────────────────────────────
-- The rules of evidence-review-rules.ts, applied to the evidence rows above
-- with the start of the job as "now". The list says which evidence a run
-- saw: evidence that existed at that time on a control in scope.
INSERT INTO evidence_review_result
  (id, job_id, org_id, evidence_id, control_id, artifact_name, classification,
   confidence_score, reasoning, requirements, completeness_score, freshness_score,
   quality_score, suggested_improvements, ai_decision_log, reviewed_at, created_at)
SELECT m.id::uuid, j.id, j.org_id, e.id, c.id, e.file_name,
       CASE WHEN NOT f.has_file OR s.freshness = 0 THEN 'non_compliant'
            WHEN s.completeness = 100 AND s.freshness = 100 AND s.quality >= 50 THEN 'compliant'
            ELSE 'partially_compliant' END,
       100.00,
       CASE WHEN q.unmet IS NULL
            THEN format('Alle Regeln erfüllt: Datei angehängt, vor %s Tagen erhoben (Prüfzeitraum %s Tage), beschrieben und kategorisiert.',
                        f.age_days, f.period_days)
            ELSE format('Nicht erfüllte Regeln: %s. Vor %s Tagen erhoben, Prüfzeitraum %s Tage.',
                        array_to_string(q.unmet, '; '), f.age_days, f.period_days) END,
       q.requirements, s.completeness, s.freshness, s.quality,
       coalesce(to_jsonb(q.unmet), '[]'::jsonb),
       jsonb_build_object('method', 'rules-v1', 'ageDays', f.age_days,
                          'periodDays', f.period_days),
       j.completed_at, j.completed_at
FROM (VALUES
  -- Q3 run: four evidence rows existed
  ('68000000-0000-4000-8011-000000000001', '68000000-0000-4000-8010-000000000001', '68000000-0000-4000-8009-000000000001'),
  ('68000000-0000-4000-8011-000000000002', '68000000-0000-4000-8010-000000000001', '68000000-0000-4000-8009-000000000002'),
  ('68000000-0000-4000-8011-000000000003', '68000000-0000-4000-8010-000000000001', '68000000-0000-4000-8009-000000000004'),
  ('68000000-0000-4000-8011-000000000004', '68000000-0000-4000-8010-000000000001', '68000000-0000-4000-8009-000000000007'),
  -- Q4 run: all eight evidence rows of the ISMS core controls
  ('68000000-0000-4000-8011-000000000011', '68000000-0000-4000-8010-000000000003', '68000000-0000-4000-8009-000000000001'),
  ('68000000-0000-4000-8011-000000000012', '68000000-0000-4000-8010-000000000003', '68000000-0000-4000-8009-000000000002'),
  ('68000000-0000-4000-8011-000000000013', '68000000-0000-4000-8010-000000000003', '68000000-0000-4000-8009-000000000003'),
  ('68000000-0000-4000-8011-000000000014', '68000000-0000-4000-8010-000000000003', '68000000-0000-4000-8009-000000000004'),
  ('68000000-0000-4000-8011-000000000015', '68000000-0000-4000-8010-000000000003', '68000000-0000-4000-8009-000000000005'),
  ('68000000-0000-4000-8011-000000000016', '68000000-0000-4000-8010-000000000003', '68000000-0000-4000-8009-000000000006'),
  ('68000000-0000-4000-8011-000000000017', '68000000-0000-4000-8010-000000000003', '68000000-0000-4000-8009-000000000007'),
  ('68000000-0000-4000-8011-000000000018', '68000000-0000-4000-8010-000000000003', '68000000-0000-4000-8009-000000000008'),
  -- Technical controls
  ('68000000-0000-4000-8011-000000000021', '68000000-0000-4000-8010-000000000005', '68000000-0000-4000-8009-000000000009'),
  ('68000000-0000-4000-8011-000000000022', '68000000-0000-4000-8010-000000000005', '68000000-0000-4000-8009-000000000010')
) AS m(id, job_id, evidence_id)
JOIN evidence_review_job j ON j.id = m.job_id::uuid AND j.status = 'completed'
JOIN evidence e ON e.id = m.evidence_id::uuid AND e.entity_type = 'control'
               AND e.created_at <= j.started_at
JOIN control c ON c.id = e.entity_id
CROSS JOIN LATERAL (
  SELECT coalesce(btrim(e.file_name), '') <> ''             AS has_file,
         coalesce(e.file_size, 0) > 0                       AS has_size,
         coalesce(e.mime_type, '') <> ''                    AS has_type,
         length(btrim(coalesce(e.description, ''))) >= 20   AS has_description,
         e.category IS NOT NULL                             AS has_category,
         CASE WHEN c.frequency::text IN ('continuous', 'daily', 'weekly', 'monthly') THEN 31
              WHEN c.frequency::text = 'quarterly' THEN 92
              ELSE 366 END                                  AS period_days,
         floor(extract(epoch FROM (j.started_at - e.created_at)) / 86400)::int AS age_days,
         CASE c.frequency::text
              WHEN 'continuous' THEN 'laufend'      WHEN 'daily' THEN 'täglich'
              WHEN 'weekly' THEN 'wöchentlich'      WHEN 'monthly' THEN 'monatlich'
              WHEN 'quarterly' THEN 'quartalsweise' WHEN 'annually' THEN 'jährlich'
              WHEN 'event_driven' THEN 'anlassbezogen'
              ELSE 'ad hoc' END                             AS frequency_label
) f
CROSS JOIN LATERAL (
  SELECT (CASE WHEN f.has_file THEN 50 ELSE 0 END + CASE WHEN f.has_size THEN 25 ELSE 0 END
          + CASE WHEN f.has_type THEN 25 ELSE 0 END)::numeric(5,2)        AS completeness,
         (CASE WHEN f.age_days <= f.period_days THEN 100
               WHEN f.age_days <= 2 * f.period_days THEN 50
               ELSE 0 END)::numeric(5,2)                                  AS freshness,
         (CASE WHEN f.has_description THEN 50 ELSE 0 END
          + CASE WHEN f.has_category THEN 50 ELSE 0 END)::numeric(5,2)    AS quality
) s
CROSS JOIN LATERAL (
  SELECT jsonb_agg(jsonb_build_object('requirement', r.requirement, 'met', r.met)
                   ORDER BY r.ord)                                         AS requirements,
         array_agg(r.requirement ORDER BY r.ord) FILTER (WHERE NOT r.met)  AS unmet
  FROM (VALUES
    (1, 'Eine Nachweisdatei ist angehängt', f.has_file AND f.has_size),
    (2, format('Innerhalb des Prüfzeitraums erhoben (%s Tage, Kontrolle %s)',
               f.period_days, f.frequency_label), s.freshness = 100),
    (3, 'Die Beschreibung sagt, was der Nachweis belegt (mindestens 20 Zeichen)',
        f.has_description),
    (4, 'Eine Nachweiskategorie ist gesetzt', f.has_category)
  ) AS r(ord, requirement, met)
) q
ON CONFLICT (id) DO NOTHING;

-- ── Evidence review gaps ────────────────────────────────────────────────────
-- Controls in scope without evidence at the time of the run (high), or whose
-- evidence was all older than twice the review period (medium). Title and
-- period come from the control. The gaps of the Q3 run have been worked on:
-- a gap that left "open" has the person and time the PATCH route stamps.
-- Two of them (205, 208) are open again in the Q4 run.
INSERT INTO evidence_review_gap
  (id, job_id, org_id, control_id, gap_type, severity, title, description,
   affected_requirements, suggested_remediation, finding_id, status, acknowledged_by,
   acknowledged_at, created_at)
SELECT g.id::uuid, j.id, j.org_id, c.id, g.gap_type,
       CASE g.gap_type WHEN 'missing_evidence' THEN 'high' ELSE 'medium' END,
       CASE g.gap_type
            WHEN 'missing_evidence' THEN format('Kein Nachweis für „%s“', c.title)
            ELSE format('Veraltete Nachweise für „%s“', c.title) END,
       CASE g.gap_type
            WHEN 'missing_evidence'
            THEN format('Der Kontrolle ist kein Nachweis zugeordnet; ihr Prüfzeitraum beträgt %s Tage.', p.period_days)
            ELSE format('Alle Nachweise der Kontrolle (%s) sind älter als das Doppelte des Prüfzeitraums (%s Tage).',
                        g.evidence_count, p.period_days) END,
       '[]'::jsonb,
       CASE g.gap_type
            WHEN 'missing_evidence' THEN 'Einen Nachweis der letzten Durchführung der Kontrolle anhängen.'
            ELSE 'Einen Nachweis einer aktuellen Durchführung der Kontrolle erheben.' END,
       NULL, g.status, g.acknowledged_by::uuid, g.acknowledged_at::timestamptz,
       j.completed_at
FROM (VALUES
  -- Q3 run
  ('68000000-0000-4000-8012-000000000001', '68000000-0000-4000-8010-000000000001',
   'd0000000-0000-0000-0000-000000000204', 'missing_evidence', 0, 'remediated',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '2026-12-08 09:25:00+01'),
  ('68000000-0000-4000-8012-000000000002', '68000000-0000-4000-8010-000000000001',
   'd0000000-0000-0000-0000-000000000205', 'missing_evidence', 0, 'acknowledged',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-10-06 10:40:00+02'),
  ('68000000-0000-4000-8012-000000000003', '68000000-0000-4000-8010-000000000001',
   'd0000000-0000-0000-0000-000000000206', 'outdated', 1, 'acknowledged',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '2026-10-06 11:05:00+02'),
  ('68000000-0000-4000-8012-000000000004', '68000000-0000-4000-8010-000000000001',
   'd0000000-0000-0000-0000-000000000207', 'missing_evidence', 0, 'remediated',
   'd4e5f6a7-b8c9-0123-def0-456789abcdef', '2026-11-28 15:55:00+01'),
  ('68000000-0000-4000-8012-000000000005', '68000000-0000-4000-8010-000000000001',
   'd0000000-0000-0000-0000-000000000208', 'missing_evidence', 0, 'acknowledged',
   'd4e5f6a7-b8c9-0123-def0-456789abcdef', '2026-10-07 09:15:00+02'),
  -- Q4 run
  ('68000000-0000-4000-8012-000000000011', '68000000-0000-4000-8010-000000000003',
   'd0000000-0000-0000-0000-000000000205', 'missing_evidence', 0, 'open', NULL, NULL),
  ('68000000-0000-4000-8012-000000000012', '68000000-0000-4000-8010-000000000003',
   'd0000000-0000-0000-0000-000000000206', 'outdated', 1, 'open', NULL, NULL),
  ('68000000-0000-4000-8012-000000000013', '68000000-0000-4000-8010-000000000003',
   'd0000000-0000-0000-0000-000000000208', 'missing_evidence', 0, 'open', NULL, NULL),
  -- Technical controls
  ('68000000-0000-4000-8012-000000000021', '68000000-0000-4000-8010-000000000005',
   'd0000000-0000-0000-0000-000000001102', 'missing_evidence', 0, 'open', NULL, NULL),
  ('68000000-0000-4000-8012-000000000022', '68000000-0000-4000-8010-000000000005',
   'd0000000-0000-0000-0000-000000001103', 'missing_evidence', 0, 'open', NULL, NULL)
) AS g(id, job_id, control_id, gap_type, evidence_count, status, acknowledged_by,
       acknowledged_at)
JOIN evidence_review_job j ON j.id = g.job_id::uuid AND j.status = 'completed'
JOIN control c ON c.id = g.control_id::uuid
CROSS JOIN LATERAL (
  SELECT CASE WHEN c.frequency::text IN ('continuous', 'daily', 'weekly', 'monthly') THEN 31
              WHEN c.frequency::text = 'quarterly' THEN 92
              ELSE 366 END AS period_days
) p
ON CONFLICT (id) DO NOTHING;
