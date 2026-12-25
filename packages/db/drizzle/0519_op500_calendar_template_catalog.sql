-- 0519_op500_calendar_template_catalog.sql
--
-- Migration: 0519_op500_calendar_template_catalog
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op500-calendar-template-catalog
--
-- [OP-500] The compliance calendar templates (0104) never reached a fresh
-- install. 0104 inserts its catalog with source 'arctos_default' and version
-- '1.0' — the pair 0103 (Default KRI Templates) had already taken — so the
-- catalog insert is skipped by ON CONFLICT (source, version), and the entry
-- insert, guarded by "catalog exists", writes nothing. Its texts were also
-- German with transliterated umlauts in the English columns (name,
-- description), with name_de and description_de left empty. 0103 and 0104 are
-- delivered migrations (ADR-014, forward-only), so the repair lives here.
--
-- States this migration brings to one result:
--   A. fresh install, or an instance where 0104 was skipped: no catalog
--      c1040000-…, no calendar entries. The catalog and its 15 entries are
--      created.
--   B. an instance where 0104 ran before 0103 could take the pair — the
--      original 0103 failed with 22P02 (sentinel id 'k1000000-…', repaired
--      in WP1), so 0104's catalog insert won: catalog c1040000-… exists under
--      'arctos_default'/'1.0', with or without its entries, and the KRI
--      catalog c1030000-… is missing. Because the migration ledger records
--      0103 as applied, the repaired 0103 never runs again there. The catalog
--      keeps its id (organisation activations and references stay valid) and
--      moves to its own source; existing entries are updated in place, missing
--      ones are added; and the KRI catalog the clash displaced is created with
--      the texts 0103 and 0517 produce on a fresh install.
--   C. calendar entries filed under another 'arctos_default' catalog. 0104
--      cannot produce this (it names the catalog by id), but any hand repair
--      of the clash would. Such entries are moved to the calendar catalog, or
--      removed where the calendar catalog already holds the code.
--
-- Texts: English in name/description, German with umlauts in name_de/
-- description_de. The descriptions now match the recurrence each template
-- carries in metadata (0104 called the annual Q1 review "quarterly" and the
-- quarterly tabletop "half-yearly"), and framework references that pointed at
-- the wrong article were corrected (NIS2 training is Art. 21(2)(g), not
-- 20(2)(g); NIS2 reporting is Art. 23(4), not 21(4)(d); DORA's annual testing
-- of critical systems is Art. 24(6), not the triennial TLPT of Art. 26; DORA
-- business continuity testing and the BIA are Art. 11(6) and 11(5)).
--
-- Idempotent: every statement skips rows that already hold the target state,
-- so a second run changes nothing (and the audit triggers record nothing).

-- ── 1. the calendar template catalog ──────────────────────────────────────

UPDATE catalog
SET name = 'Default Compliance Calendar Templates',
    description = 'Recurring compliance events recommended by the platform: management reviews, audit plan review, DPIA review, penetration tests, business impact analysis and regulatory reporting deadlines.',
    catalog_type = 'reference',
    scope = 'platform',
    source = 'arctos_default_calendar',
    version = '1.0',
    target_modules = ARRAY['erm', 'isms', 'dpms', 'bcms', 'audit', 'tprm', 'esg'],
    updated_at = now()
WHERE id = 'c1040000-0000-0000-0000-000000000000'
  AND (name, description, catalog_type, scope, source, version, target_modules)
      IS DISTINCT FROM (
        'Default Compliance Calendar Templates',
        'Recurring compliance events recommended by the platform: management reviews, audit plan review, DPIA review, penetration tests, business impact analysis and regulatory reporting deadlines.',
        'reference', 'platform', 'arctos_default_calendar', '1.0',
        ARRAY['erm', 'isms', 'dpms', 'bcms', 'audit', 'tprm', 'esg']::text[]);

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, language, is_active, target_modules)
VALUES (
  'c1040000-0000-0000-0000-000000000000',
  'Default Compliance Calendar Templates',
  'Recurring compliance events recommended by the platform: management reviews, audit plan review, DPIA review, penetration tests, business impact analysis and regulatory reporting deadlines.',
  'reference',
  'platform',
  'arctos_default_calendar',
  '1.0',
  'de',
  true,
  ARRAY['erm', 'isms', 'dpms', 'bcms', 'audit', 'tprm', 'esg']
)
ON CONFLICT DO NOTHING;

-- ── 2. calendar entries filed under another 'arctos_default' catalog ──────

UPDATE catalog_entry AS ce
SET catalog_id = 'c1040000-0000-0000-0000-000000000000'
FROM catalog AS c
WHERE c.id = ce.catalog_id
  AND c.source = 'arctos_default'
  AND c.id <> 'c1040000-0000-0000-0000-000000000000'
  AND ce.code IN ('MGMT_REVIEW_Q1', 'MGMT_REVIEW_Q3', 'INTERNAL_AUDIT_PLAN_REVIEW',
                  'DPIA_REVIEW', 'PENTEST_ANNUAL', 'BIA_REVIEW', 'BCP_EXERCISE',
                  'VENDOR_REVIEW_CRITICAL', 'SOA_REVIEW', 'RISK_APPETITE_REVIEW',
                  'NIS2_REPORT_Q', 'GDPR_BREACH_REGISTER_REVIEW',
                  'CSRD_DATA_COLLECTION', 'SECURITY_AWARENESS_TRAINING',
                  'VULN_SCAN_MONTHLY')
  AND NOT EXISTS (
    SELECT 1 FROM catalog_entry AS own
    WHERE own.catalog_id = 'c1040000-0000-0000-0000-000000000000'
      AND own.code = ce.code);

DELETE FROM catalog_entry AS ce
USING catalog AS c
WHERE c.id = ce.catalog_id
  AND c.source = 'arctos_default'
  AND c.id <> 'c1040000-0000-0000-0000-000000000000'
  AND ce.code IN ('MGMT_REVIEW_Q1', 'MGMT_REVIEW_Q3', 'INTERNAL_AUDIT_PLAN_REVIEW',
                  'DPIA_REVIEW', 'PENTEST_ANNUAL', 'BIA_REVIEW', 'BCP_EXERCISE',
                  'VENDOR_REVIEW_CRITICAL', 'SOA_REVIEW', 'RISK_APPETITE_REVIEW',
                  'NIS2_REPORT_Q', 'GDPR_BREACH_REGISTER_REVIEW',
                  'CSRD_DATA_COLLECTION', 'SECURITY_AWARENESS_TRAINING',
                  'VULN_SCAN_MONTHLY');

-- ── 3. the 15 templates, bilingual ────────────────────────────────────────
-- metadata: event_type (review|deadline|training|workshop), recurrence
-- (annually|quarterly|monthly), default_month 1-12, default_day 1-31,
-- duration_days, responsible_role, framework_refs, module_scope.

INSERT INTO catalog_entry AS ce
  (catalog_id, code, name, name_de, description, description_de, level, sort_order, status, metadata)
SELECT 'c1040000-0000-0000-0000-000000000000'::uuid, v.code, v.name, v.name_de,
       v.description, v.description_de, 0, v.sort_order, 'active', v.metadata::jsonb
FROM (VALUES
  ('MGMT_REVIEW_Q1',
   'ISMS management review (Q1)',
   'ISMS-Managementbewertung (Q1)',
   'First of two ISMS management reviews per year (ISO 27001 clause 9.3). Inputs: audit results, KRI trends, deviations from the risk appetite.',
   'Erste von zwei ISMS-Managementbewertungen im Jahr (ISO 27001 Abschnitt 9.3). Eingaben: Auditergebnisse, KRI-Trends, Abweichungen vom Risikoappetit.',
   '{"event_type":"review","recurrence":"annually","default_month":3,"default_day":15,"duration_days":1,"responsible_role":"admin","framework_refs":["ISO 27001 9.3","NIS2 Art. 20(1)"],"module_scope":"isms"}',
   1),
  ('MGMT_REVIEW_Q3',
   'ISMS management review (Q3)',
   'ISMS-Managementbewertung (Q3)',
   'Second ISMS management review of the year, focused on metric trends and the corrective actions agreed in Q1.',
   'Zweite ISMS-Managementbewertung des Jahres mit Schwerpunkt auf Kennzahlentrends und den in Q1 beschlossenen Korrekturmaßnahmen.',
   '{"event_type":"review","recurrence":"annually","default_month":9,"default_day":15,"duration_days":1,"responsible_role":"admin","framework_refs":["ISO 27001 9.3"],"module_scope":"isms"}',
   2),
  ('INTERNAL_AUDIT_PLAN_REVIEW',
   'Internal audit plan review',
   'Überprüfung des internen Auditplans',
   'Annual approval of the three-year internal audit plan by the audit committee, based on the audit universe and the previous year''s findings.',
   'Jährliche Genehmigung des dreijährigen internen Auditplans durch den Prüfungsausschuss auf Basis des Audit-Universums und der Feststellungen des Vorjahres.',
   '{"event_type":"review","recurrence":"annually","default_month":1,"default_day":31,"duration_days":1,"responsible_role":"auditor","framework_refs":["IIA Standards 2024","ISO 27001 9.2"],"module_scope":"audit"}',
   3),
  ('DPIA_REVIEW',
   'DPIA review (data protection impact assessments)',
   'Überprüfung der Datenschutz-Folgenabschätzungen (DSFA)',
   'Annual review of all active DPIAs for currency: changed purposes, new risks, changes in the legal situation.',
   'Jährliche Überprüfung aller aktiven Datenschutz-Folgenabschätzungen auf Aktualität: geänderte Zwecke, neue Risiken, geänderte Rechtslage.',
   '{"event_type":"review","recurrence":"annually","default_month":4,"default_day":30,"duration_days":5,"responsible_role":"dpo","framework_refs":["GDPR Art. 35(11)"],"module_scope":"dpms"}',
   4),
  ('PENTEST_ANNUAL',
   'Annual penetration test',
   'Jährlicher Penetrationstest',
   'External penetration test of the publicly exposed systems. Preparation: scope definition, out-of-scope list, escalation path.',
   'Externer Penetrationstest der öffentlich erreichbaren Systeme. Vorbereitung: Festlegung des Prüfumfangs, Liste der ausgenommenen Systeme, Eskalationspfad.',
   '{"event_type":"deadline","recurrence":"annually","default_month":6,"default_day":15,"duration_days":14,"responsible_role":"admin","framework_refs":["ISO 27001 A.8.8","DORA Art. 24(6)"],"module_scope":"isms"}',
   5),
  ('BIA_REVIEW',
   'Business impact analysis review',
   'Überprüfung der Business-Impact-Analyse',
   'Annual review of the business impact analysis: updated RTO/RPO targets, new critical processes, new assets.',
   'Jährliche Überprüfung der Business-Impact-Analyse: aktualisierte RTO-/RPO-Ziele, neue kritische Prozesse, neue Assets.',
   '{"event_type":"review","recurrence":"annually","default_month":10,"default_day":31,"duration_days":5,"responsible_role":"risk_manager","framework_refs":["ISO 22301 8.2.2","DORA Art. 11(5)"],"module_scope":"bcms"}',
   6),
  ('BCP_EXERCISE',
   'Business continuity exercise (tabletop)',
   'Notfallübung (Planspiel)',
   'Quarterly tabletop exercise based on a crisis scenario. Evidence: exercise record and lessons learned.',
   'Vierteljährliche Planspielübung zu einem Krisenszenario. Nachweis: Übungsprotokoll und Erkenntnisse aus der Übung.',
   '{"event_type":"workshop","recurrence":"quarterly","default_month":5,"default_day":15,"duration_days":1,"responsible_role":"risk_manager","framework_refs":["ISO 22301 8.5","DORA Art. 11(6)"],"module_scope":"bcms"}',
   7),
  ('VENDOR_REVIEW_CRITICAL',
   'Review of critical third parties',
   'Überprüfung kritischer Dienstleister',
   'Annual due diligence review of all vendors rated high or critical.',
   'Jährliche Due-Diligence-Prüfung aller Lieferanten mit der Kritikalität hoch oder kritisch.',
   '{"event_type":"review","recurrence":"annually","default_month":11,"default_day":30,"duration_days":10,"responsible_role":"risk_manager","framework_refs":["DORA Art. 28","LkSG Sec. 5"],"module_scope":"tprm"}',
   8),
  ('SOA_REVIEW',
   'Statement of Applicability review',
   'Überprüfung der Erklärung zur Anwendbarkeit',
   'Annual review of the Statement of Applicability (93 Annex A controls plus custom controls), reconciled with the risk treatment plan.',
   'Jährliche Überprüfung der Erklärung zur Anwendbarkeit (93 Annex-A-Kontrollen und eigene Kontrollen), abgeglichen mit dem Risikobehandlungsplan.',
   '{"event_type":"review","recurrence":"annually","default_month":2,"default_day":28,"duration_days":3,"responsible_role":"admin","framework_refs":["ISO 27001 6.1.3d"],"module_scope":"isms"}',
   9),
  ('RISK_APPETITE_REVIEW',
   'Risk appetite review',
   'Überprüfung des Risikoappetits',
   'Annual confirmation or adjustment of the risk appetite statements by executive management.',
   'Jährliche Bestätigung oder Anpassung der Aussagen zum Risikoappetit durch die Geschäftsführung.',
   '{"event_type":"review","recurrence":"annually","default_month":1,"default_day":15,"duration_days":1,"responsible_role":"admin","framework_refs":["COSO ERM 2017","ISO 31000 6.3"],"module_scope":"erm"}',
   10),
  ('NIS2_REPORT_Q',
   'NIS2 incident reporting follow-up (quarterly)',
   'NIS2-Meldepflichten: Nachverfolgung (vierteljährlich)',
   'For entities in scope of NIS2: quarterly check of the significant incidents reported to the competent authority — which intermediate, progress or final reports are due — and of the related corrective actions.',
   'Für Einrichtungen im Anwendungsbereich von NIS2: vierteljährliche Prüfung der an die zuständige Behörde gemeldeten erheblichen Sicherheitsvorfälle — welche Zwischen-, Fortschritts- oder Abschlussberichte fällig sind — und der zugehörigen Korrekturmaßnahmen.',
   '{"event_type":"deadline","recurrence":"quarterly","default_month":3,"default_day":31,"duration_days":1,"responsible_role":"admin","framework_refs":["NIS2 Art. 23(4)"],"module_scope":"isms"}',
   11),
  ('GDPR_BREACH_REGISTER_REVIEW',
   'GDPR breach register review',
   'Überprüfung des Verzeichnisses der Datenschutzverletzungen',
   'Annual review of all recorded data breaches for follow-up notifications, closures and responses from the supervisory authority.',
   'Jährliche Überprüfung aller erfassten Datenschutzverletzungen auf Nachmeldungen, Abschlüsse und Antworten der Aufsichtsbehörde.',
   '{"event_type":"review","recurrence":"annually","default_month":6,"default_day":30,"duration_days":2,"responsible_role":"dpo","framework_refs":["GDPR Art. 33(5)"],"module_scope":"dpms"}',
   12),
  ('CSRD_DATA_COLLECTION',
   'CSRD/ESRS data collection',
   'CSRD/ESRS-Datenerhebung',
   'Annual collection of the ESRS data points for the sustainability report. Starts in Q4 of the reporting year and is completed in Q1 of the following year.',
   'Jährliche Erhebung der ESRS-Datenpunkte für den Nachhaltigkeitsbericht. Beginn in Q4 des Berichtsjahres, Abschluss in Q1 des Folgejahres.',
   '{"event_type":"deadline","recurrence":"annually","default_month":10,"default_day":1,"duration_days":120,"responsible_role":"admin","framework_refs":["CSRD Art. 29a","ESRS"],"module_scope":"esg"}',
   13),
  ('SECURITY_AWARENESS_TRAINING',
   'Security awareness training (all employees)',
   'Schulung zur Informationssicherheit (alle Beschäftigten)',
   'Annual mandatory training for all employees. Evidence: completion rate in the compliance culture module.',
   'Jährliche Pflichtschulung für alle Beschäftigten. Nachweis: Abschlussquote im Modul Compliance-Kultur.',
   '{"event_type":"training","recurrence":"annually","default_month":5,"default_day":1,"duration_days":30,"responsible_role":"admin","framework_refs":["ISO 27001 7.3","NIS2 Art. 21(2)(g)"],"module_scope":"isms"}',
   14),
  ('VULN_SCAN_MONTHLY',
   'Monthly vulnerability scan',
   'Monatlicher Schwachstellenscan',
   'Automated scan of the infrastructure and review of new CVEs against the asset inventory.',
   'Automatisierter Scan der Infrastruktur und Abgleich neuer CVEs mit dem Asset-Inventar.',
   '{"event_type":"deadline","recurrence":"monthly","default_month":1,"default_day":1,"duration_days":1,"responsible_role":"admin","framework_refs":["ISO 27001 A.8.8","CIS Controls v8 7.1"],"module_scope":"isms"}',
   15)
) AS v(code, name, name_de, description, description_de, metadata, sort_order)
ON CONFLICT (catalog_id, code) DO UPDATE
SET name = EXCLUDED.name,
    name_de = EXCLUDED.name_de,
    description = EXCLUDED.description,
    description_de = EXCLUDED.description_de,
    level = EXCLUDED.level,
    sort_order = EXCLUDED.sort_order,
    status = EXCLUDED.status,
    metadata = EXCLUDED.metadata
WHERE (ce.name, ce.name_de, ce.description, ce.description_de, ce.level,
       ce.sort_order, ce.status, ce.metadata)
      IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.name_de, EXCLUDED.description,
                        EXCLUDED.description_de, EXCLUDED.level,
                        EXCLUDED.sort_order, EXCLUDED.status, EXCLUDED.metadata);

-- ── 4. the KRI catalog the clash displaced (state B only) ─────────────────
-- Created only when no catalog holds 'arctos_default'/'1.0' and the id is
-- free; the entries are written in the same statement, so an existing KRI
-- catalog is never touched here. Texts as 0103 and 0517 leave them.

WITH kri AS (
  INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, language, is_active, target_modules)
  SELECT 'c1030000-0000-0000-0000-000000000000'::uuid,
         'Default KRI Templates',
         'Plattformseitig empfohlene Key-Risk-Indikatoren für GRC-Programme. Deckt ERM, ISMS, DPMS, BCMS, Audit und TPRM ab.',
         'reference', 'platform', 'arctos_default', '1.0', 'de', true,
         ARRAY['erm', 'isms', 'dpms', 'bcms', 'audit', 'tprm']
  WHERE NOT EXISTS (
    SELECT 1 FROM catalog
    WHERE id = 'c1030000-0000-0000-0000-000000000000'
       OR (source = 'arctos_default' AND version = '1.0'))
  RETURNING id
)
INSERT INTO catalog_entry (id, catalog_id, code, name, name_de, description, description_de, level, sort_order, status, metadata)
SELECT v.id::uuid, kri.id, v.code, v.name, v.name_de, v.description, v.description_de,
       1, v.sort_order, 'active', v.metadata::jsonb
FROM kri, (VALUES
  ('e0000001-0000-0000-0000-000000000001', 'KRI-ERM-01', 'Risks above appetite', 'Risiken über dem Risikoappetit',
   'Count of active risks whose residual score exceeds the declared risk appetite.',
   'Anzahl aktiver Risiken, deren Residualrisiko die Risikoakzeptanz übersteigt.', 10,
   '{"unit":"count","direction":"desc","threshold_green":0,"threshold_yellow":3,"threshold_red":10,"source_module":"erm","source_query":"SELECT COUNT(*) FROM risk WHERE risk_appetite_exceeded = true AND deleted_at IS NULL"}'),
  ('e0000001-0000-0000-0000-000000000002', 'KRI-ERM-02', 'Risks without review > 12 months', 'Risiken ohne Review > 12 Monate',
   'Risks whose last review date is older than 12 months (ISO 31000 6.6).',
   'Risiken, deren letztes Review-Datum über 12 Monate zurückliegt (ISO 31000 6.6).', 20,
   '{"unit":"count","direction":"desc","threshold_green":0,"threshold_yellow":5,"threshold_red":15,"source_module":"erm"}'),
  ('e0000001-0000-0000-0000-000000000003', 'KRI-ISMS-01', 'Open critical vulnerabilities', 'Offene kritische Schwachstellen',
   'Count of vulnerabilities with CVSS >= 9.0 that are not remediated.',
   'Anzahl nicht behobener Schwachstellen mit CVSS >= 9.0.', 30,
   '{"unit":"count","direction":"desc","threshold_green":0,"threshold_yellow":1,"threshold_red":5,"source_module":"isms"}'),
  ('e0000001-0000-0000-0000-000000000004', 'KRI-ISMS-02', 'Security incidents (30d)', 'Sicherheitsvorfälle (30 Tage)',
   'Confirmed security incidents in the last 30 days.',
   'Bestätigte Sicherheitsvorfälle in den letzten 30 Tagen.', 40,
   '{"unit":"count","direction":"desc","threshold_green":0,"threshold_yellow":1,"threshold_red":3,"source_module":"isms"}'),
  ('e0000001-0000-0000-0000-000000000005', 'KRI-DPMS-01', 'DSRs overdue (GDPR Art 12)', 'Überfällige Betroffenenanfragen',
   'Data subject requests older than 30 days and not yet completed (GDPR Art. 12(3)).',
   'Betroffenenanfragen älter als 30 Tage ohne Abschluss (DSGVO Art. 12(3)).', 50,
   '{"unit":"count","direction":"desc","threshold_green":0,"threshold_yellow":1,"threshold_red":3,"source_module":"dpms"}'),
  ('e0000001-0000-0000-0000-000000000006', 'KRI-DPMS-02', 'Data breaches reported (90d)', 'Datenpannen (90 Tage)',
   'Reported data breaches in the last 90 days (GDPR Art. 33).',
   'Gemeldete Datenpannen in den letzten 90 Tagen (DSGVO Art. 33).', 60,
   '{"unit":"count","direction":"desc","threshold_green":0,"threshold_yellow":1,"threshold_red":3,"source_module":"dpms"}'),
  ('e0000001-0000-0000-0000-000000000007', 'KRI-BCMS-01', 'BCPs without exercise > 12 months', 'BCPs ohne Übung > 12 Monate',
   'Business continuity plans without a documented exercise in the last 12 months (ISO 22301 8.5).',
   'BCPs ohne dokumentierte Übung innerhalb der letzten 12 Monate (ISO 22301 8.5).', 70,
   '{"unit":"count","direction":"desc","threshold_green":0,"threshold_yellow":2,"threshold_red":5,"source_module":"bcms"}'),
  ('e0000001-0000-0000-0000-000000000008', 'KRI-AUD-01', 'Open significant nonconformities', 'Offene wesentliche Abweichungen',
   'Audit findings with severity significant_nonconformity that are still in identified or in_remediation.',
   'Audit-Feststellungen mit Schweregrad Wesentlich, die noch offen oder in Bearbeitung sind.', 80,
   '{"unit":"count","direction":"desc","threshold_green":0,"threshold_yellow":1,"threshold_red":3,"source_module":"audit","source_query":"SELECT COUNT(*) FROM finding WHERE severity = ''significant_nonconformity'' AND status IN (''identified'',''in_remediation'') AND deleted_at IS NULL"}'),
  ('e0000001-0000-0000-0000-000000000009', 'KRI-AUD-02', 'Overdue remediation plans', 'Überfällige Maßnahmen',
   'Findings with remediation_due_date in the past and still not remediated.',
   'Feststellungen mit überschrittener Fälligkeit, die noch nicht behoben sind.', 90,
   '{"unit":"count","direction":"desc","threshold_green":0,"threshold_yellow":3,"threshold_red":10,"source_module":"audit","source_query":"SELECT COUNT(*) FROM finding WHERE remediation_due_date < CURRENT_DATE AND status IN (''identified'',''in_remediation'') AND deleted_at IS NULL"}'),
  ('e0000001-0000-0000-0000-00000000000a', 'KRI-TPRM-01', 'Vendors without DD review', 'Lieferanten ohne DD-Review',
   'Critical vendors with no due diligence review in the last 24 months (LkSG requirement).',
   'Kritische Lieferanten ohne Due-Diligence-Review in den letzten 24 Monaten (LkSG).', 100,
   '{"unit":"count","direction":"desc","threshold_green":0,"threshold_yellow":2,"threshold_red":5,"source_module":"tprm"}')
) AS v(id, code, name, name_de, description, description_de, sort_order, metadata)
ON CONFLICT DO NOTHING;
