-- =============================================================================
-- ARCTOS demo data seed 70 -- audit data analytics imports, audit evidence,
-- records shared with an external auditor, and risk anomalies
--
-- These tables are read by the product and written by no seed:
--
--   audit_analytics_import   datasets for the analyses   (audit/analytics)
--   audit_evidence           evidence of an audit        (audit pack export, RACM
--                                                         evidence count, gate
--                                                         fieldwork -> reporting)
--   external_auditor_share   shared records              (audit/external-portal)
--   risk_anomaly_detection   anomalies                   (predictive-risk,
--                                                         predictive-risk/anomalies)
--
-- audit_analytics_import: three datasets shaped as POST
-- /audit-mgmt/analytics/imports stores them (createAnalyticsImportSchema:
-- schema_json with columnName / dataType / sampleValues, data_json as an
-- array of rows, row_count = number of rows, expires_at = created_at + 90
-- days). The rows are generated in SQL, deterministically, so that the four
-- analyses of POST imports/[id]/analyze have something to find:
--
--   * vendor payments (240 rows, column "amount", the default field of the
--     page): amounts spread log-uniformly over three decades, which follows
--     Benford's law, plus every eighth payment just below 5000 (first digit 4
--     is over-represented: the Benford analysis flags it), one very large
--     payment (outlier analysis) and two payments booked twice under a new
--     voucher number (duplicate analysis on "amount").
--   * travel expenses (160 rows, column "amount"): log-uniform over two
--     decades, nothing injected; the Benford analysis stays unremarkable.
--   * patch lead times (130 rows, the numeric column holds the hours from
--     discovery to patch), attached to the audit that is in fieldwork.
--
--   All vendors, hosts, voucher and ticket numbers are invented; employees
--   appear as pseudonymous codes only. No audit_analytics_result is seeded:
--   the tester produces results with the "run analysis" button.
--   analytics-cleanup deletes an import once expires_at has passed; that is
--   the retention the product applies to every import.
--
-- audit_evidence HAS NO WRITER in this build (no route inserts into it); the
-- rows are illustrative. Four records on the completed audit carry fixed
-- dates inside its fieldwork, four on the audit in fieldwork are recent.
-- Half of them point at a row of the evidence table (seed 68), the others
-- are interview and workshop records without a file. file_path stays NULL:
-- no stored file is claimed.
--
-- external_auditor_share needs an external auditor, and the demo tenant has
-- none: one no-login persona with the role external_auditor is created here
-- (like the ombudsperson of seed 66). Shares are rows as POST
-- /external-audit/shares writes them (access_level "read", expiry at most a
-- year ahead, shared by a member the route admits); one share is revoked as
-- POST shares/[id]/revoke leaves it. Only record types the route can share
-- are used (control, risk, finding, document, evidence). No
-- external_auditor_activity is seeded: the persona cannot log in, so no read
-- took place.
--
-- risk_anomaly_detection HAS NO WRITER either: anomaly-detection-runner is a
-- stub that records nothing. The rows are illustrative, with the vocabulary
-- of anomalyQuerySchema (entity type, anomaly type, severity, status), and
-- every figure is taken from demo data that exists: the KRI rows use the
-- seeded KRI measurements (expected value = mean of the measurements before
-- the anomalous one), the control rows use the figures of the seeded
-- findings on those controls. deviation_percent is (actual - expected) /
-- expected * 100 and is NULL where the expected value is 0. model_id stays
-- NULL: the tenant has no anomaly detection model. Resolved rows are stamped
-- as PATCH /predictive-risk/anomalies/[id] stamps them.
--
-- NOT seeded, on purpose:
--
--   * audit_risk_prediction is the output of the worker risk-prediction-weekly
--     (KRI trend forecast of the active linear_trend model). The demo models
--     of seed 65 are untrained, so the forecast is for the tester to produce.
--   * audit_risk_prediction_model has no writer since the train route answers
--     501, and GET /erm/predictions/model-info ignores rows that describe no
--     training. A row would claim a training that never took place.
--   * control_test_learning is the output of the worker
--     control-test-learning-updater, derived from control test executions
--     with a result; the tenant has none.
--
-- Parents are rows with fixed ids of earlier seeds (audits, controls, risks,
-- findings, documents, KRIs of seed_demo_data / seed_demo_01, evidence of
-- seed 68); each is joined, so a missing parent skips the row instead of
-- failing the file. Personas outside the platform seed are resolved by
-- e-mail address.
--
-- Depends on: seed_demo_00_platform (org, personas), seed_demo_data and
--             seed_demo_01 (audits, controls, risks, findings, documents,
--             KRIs), seed_demo_68 (evidence).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);

-- ── External auditor persona (parent rows) ──────────────────────────────────
-- A no-login persona: the password hash is a marker no verifier accepts.
INSERT INTO "user" (id, email, name, password_hash, language, must_change_password)
SELECT '70000000-0000-4000-8000-000000000001', 'demo.extern.auditor@arctos.dev',
       'Dr. Martina Vogel (Wirtschaftsprüferin)', 'disabled:no-login-demo-persona', 'de', true
WHERE EXISTS (SELECT 1 FROM organization WHERE id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7')
ON CONFLICT DO NOTHING;

INSERT INTO user_organization_role (id, user_id, org_id, role, line_of_defense)
SELECT '70000000-0000-4000-8000-000000000002', u.id,
       'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'external_auditor', 'third'
FROM "user" u
WHERE u.email = 'demo.extern.auditor@arctos.dev'
  AND EXISTS (SELECT 1 FROM organization WHERE id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7')
  AND NOT EXISTS (
    SELECT 1 FROM user_organization_role r
    WHERE r.user_id = u.id AND r.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
      AND r.role = 'external_auditor' AND r.deleted_at IS NULL
  )
ON CONFLICT (id) DO NOTHING;

-- ── Analytics import 1: vendor payments ─────────────────────────────────────
-- j repeats two earlier rows (vendor and amount) under a new voucher number.
WITH r AS (
  SELECT g.i,
         'KR-2026-' || lpad((4100 + g.i)::text, 6, '0') AS belegnummer,
         to_char(date '2026-07-01' + ((g.i - 1) * 92 / 240), 'YYYY-MM-DD') AS buchungsdatum,
         (ARRAY['Nordlicht Bürobedarf GmbH', 'Rheintal Logistik AG', 'Elbe Gebäudeservice GmbH',
                'Schwarzwald IT-Systeme GmbH', 'Hanse Druck & Medien KG', 'Alpenblick Catering GmbH',
                'Mainufer Rechtsberatung PartG', 'Ostsee Energie GmbH', 'Taunus Sicherheitstechnik GmbH',
                'Lindenhof Fuhrpark GmbH', 'Weserbergland Maschinenbau AG', 'Isartal Software GmbH']
         )[1 + (s.j * 7) % 12] AS kreditor,
         CASE WHEN s.j = 117 THEN 187450.00
              WHEN s.j % 8 = 3 THEN round(4800 + (s.j * 37) % 199 + ((s.j * 13) % 97) / 100.0, 2)
              ELSE round(power(10::numeric, 1.7 + 3 * ((s.j * 0.6180339887) % 1)), 2)
         END AS amount,
         'FB-0' || (1 + g.i % 4) AS freigabe_durch
  FROM generate_series(1, 240) AS g(i)
  CROSS JOIN LATERAL (SELECT CASE g.i WHEN 201 THEN 64 WHEN 222 THEN 150 ELSE g.i END AS j) s
),
d AS (
  SELECT count(*)::int AS n,
         jsonb_agg(jsonb_build_object(
           'belegnummer', belegnummer, 'buchungsdatum', buchungsdatum, 'kreditor', kreditor,
           'amount', amount, 'freigabe_durch', freigabe_durch) ORDER BY i) AS rows
  FROM r
)
INSERT INTO audit_analytics_import
  (id, org_id, audit_id, name, file_name, schema_json, row_count, data_json,
   created_by, created_at, expires_at)
SELECT '70000000-0000-4000-8000-000000000101', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', NULL,
       'Kreditorenzahlungen Q3 2026', 'kreditorenzahlungen_2026-Q3.csv',
       jsonb_build_array(
         jsonb_build_object('columnName', 'belegnummer', 'dataType', 'text', 'sampleValues',
           (SELECT jsonb_agg(belegnummer ORDER BY i) FROM r WHERE i <= 5)),
         jsonb_build_object('columnName', 'buchungsdatum', 'dataType', 'date', 'sampleValues',
           (SELECT jsonb_agg(buchungsdatum ORDER BY i) FROM r WHERE i <= 5)),
         jsonb_build_object('columnName', 'kreditor', 'dataType', 'text', 'sampleValues',
           (SELECT jsonb_agg(kreditor ORDER BY i) FROM r WHERE i <= 5)),
         jsonb_build_object('columnName', 'amount', 'dataType', 'number', 'sampleValues',
           (SELECT jsonb_agg(amount::text ORDER BY i) FROM r WHERE i <= 5)),
         jsonb_build_object('columnName', 'freigabe_durch', 'dataType', 'text', 'sampleValues',
           (SELECT jsonb_agg(freigabe_durch ORDER BY i) FROM r WHERE i <= 5))),
       d.n, d.rows, 'd4e5f6a7-b8c9-0123-def0-456789abcdef',
       now() - interval '4 days', now() - interval '4 days' + interval '90 days'
FROM d
WHERE EXISTS (SELECT 1 FROM organization WHERE id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7')
ON CONFLICT (id) DO NOTHING;

-- ── Analytics import 2: travel expenses ─────────────────────────────────────
WITH r AS (
  SELECT g.i,
         'RK-2026-' || lpad(g.i::text, 5, '0') AS abrechnungsnummer,
         to_char(date '2026-01-05' + g.i * 2, 'YYYY-MM-DD') AS datum,
         'MA-' || lpad((1 + (g.i * 11) % 38)::text, 3, '0') AS mitarbeiter,
         (ARRAY['Bahn', 'Flug', 'Hotel', 'Taxi', 'Bewirtung', 'Verpflegungspauschale', 'Mietwagen']
         )[1 + (g.i * 5) % 7] AS kostenart,
         round(power(10::numeric, 1 + 2 * ((g.i * 0.6180339887) % 1)), 2) AS amount
  FROM generate_series(1, 160) AS g(i)
),
d AS (
  SELECT count(*)::int AS n,
         jsonb_agg(jsonb_build_object(
           'abrechnungsnummer', abrechnungsnummer, 'datum', datum, 'mitarbeiter', mitarbeiter,
           'kostenart', kostenart, 'amount', amount) ORDER BY i) AS rows
  FROM r
)
INSERT INTO audit_analytics_import
  (id, org_id, audit_id, name, file_name, schema_json, row_count, data_json,
   created_by, created_at, expires_at)
SELECT '70000000-0000-4000-8000-000000000102', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', NULL,
       'Reisekostenabrechnungen 2026', 'reisekosten_2026.csv',
       jsonb_build_array(
         jsonb_build_object('columnName', 'abrechnungsnummer', 'dataType', 'text', 'sampleValues',
           (SELECT jsonb_agg(abrechnungsnummer ORDER BY i) FROM r WHERE i <= 5)),
         jsonb_build_object('columnName', 'datum', 'dataType', 'date', 'sampleValues',
           (SELECT jsonb_agg(datum ORDER BY i) FROM r WHERE i <= 5)),
         jsonb_build_object('columnName', 'mitarbeiter', 'dataType', 'text', 'sampleValues',
           (SELECT jsonb_agg(mitarbeiter ORDER BY i) FROM r WHERE i <= 5)),
         jsonb_build_object('columnName', 'kostenart', 'dataType', 'text', 'sampleValues',
           (SELECT jsonb_agg(kostenart ORDER BY i) FROM r WHERE i <= 5)),
         jsonb_build_object('columnName', 'amount', 'dataType', 'number', 'sampleValues',
           (SELECT jsonb_agg(amount::text ORDER BY i) FROM r WHERE i <= 5))),
       d.n, d.rows,
       (SELECT id FROM "user" WHERE email = 'demo.auditor@arctos.dev'),
       now() - interval '20 days', now() - interval '20 days' + interval '90 days'
FROM d
WHERE EXISTS (SELECT 1 FROM organization WHERE id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7')
ON CONFLICT (id) DO NOTHING;

-- ── Analytics import 3: patch lead times, attached to the audit in fieldwork ─
-- The audit is optional for the import: a missing audit leaves audit_id NULL.
WITH r AS (
  SELECT g.i,
         'VULN-2026-' || lpad(g.i::text, 4, '0') AS ticket,
         (ARRAY['srv-erp-01', 'srv-erp-02', 'srv-db-01', 'srv-db-02', 'srv-mail-01', 'srv-file-01',
                'srv-web-01', 'srv-web-02', 'fw-edge-01', 'srv-backup-01']
         )[1 + (g.i * 3) % 10] AS system,
         9.0 + ((g.i * 3) % 11) / 10.0 AS cvss,
         to_char(date '2026-01-03' + g.i * 13 / 5, 'YYYY-MM-DD') AS entdeckt_am,
         CASE WHEN (g.i * 23) % 100 < 23 THEN 170 + (g.i * 53) % 420
              ELSE 6 + (g.i * 29) % 150 END AS stunden_bis_patch
  FROM generate_series(1, 130) AS g(i)
),
d AS (
  SELECT count(*)::int AS n,
         jsonb_agg(jsonb_build_object(
           'ticket', ticket, 'system', system, 'cvss', cvss, 'entdeckt_am', entdeckt_am,
           'stunden_bis_patch', stunden_bis_patch) ORDER BY i) AS rows
  FROM r
)
INSERT INTO audit_analytics_import
  (id, org_id, audit_id, name, file_name, schema_json, row_count, data_json,
   created_by, created_at, expires_at)
SELECT '70000000-0000-4000-8000-000000000103', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
       (SELECT a.id FROM audit a
         WHERE a.id = 'd0000000-0000-0000-0000-000000000631'
           AND a.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7' AND a.deleted_at IS NULL),
       'Patch-Durchlaufzeiten kritischer Schwachstellen 2026', 'patch_durchlaufzeiten_2026.csv',
       jsonb_build_array(
         jsonb_build_object('columnName', 'ticket', 'dataType', 'text', 'sampleValues',
           (SELECT jsonb_agg(ticket ORDER BY i) FROM r WHERE i <= 5)),
         jsonb_build_object('columnName', 'system', 'dataType', 'text', 'sampleValues',
           (SELECT jsonb_agg(system ORDER BY i) FROM r WHERE i <= 5)),
         jsonb_build_object('columnName', 'cvss', 'dataType', 'number', 'sampleValues',
           (SELECT jsonb_agg(cvss::text ORDER BY i) FROM r WHERE i <= 5)),
         jsonb_build_object('columnName', 'entdeckt_am', 'dataType', 'date', 'sampleValues',
           (SELECT jsonb_agg(entdeckt_am ORDER BY i) FROM r WHERE i <= 5)),
         jsonb_build_object('columnName', 'stunden_bis_patch', 'dataType', 'number', 'sampleValues',
           (SELECT jsonb_agg(stunden_bis_patch::text ORDER BY i) FROM r WHERE i <= 5))),
       d.n, d.rows, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
       now() - interval '2 days', now() - interval '2 days' + interval '90 days'
FROM d
WHERE EXISTS (SELECT 1 FROM organization WHERE id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7')
ON CONFLICT (id) DO NOTHING;

-- ── Audit evidence ──────────────────────────────────────────────────────────
-- The first four rows belong to the completed audit and keep dates inside its
-- fieldwork; the last four belong to the audit in fieldwork and are recent
-- (days_ago). evidence_id is resolved against the evidence table and stays
-- NULL for records without a file or when the evidence row is missing.
INSERT INTO audit_evidence
  (id, org_id, audit_id, evidence_id, title, description, file_path, created_at, created_by)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', a.id,
       (SELECT e.id FROM evidence e
         WHERE e.id = v.evidence_id::uuid
           AND e.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7' AND e.deleted_at IS NULL),
       v.title, v.description, NULL,
       COALESCE(v.created_at::timestamptz, now() - make_interval(days => v.days_ago)),
       (SELECT u.id FROM "user" u WHERE u.email = v.created_by_email)
FROM (VALUES
  ('70000000-0000-4000-8000-000000000201', 'd0000000-0000-0000-0000-000000000630',
   '68000000-0000-4000-8009-000000000001',
   'Informationssicherheitsleitlinie v4.2 (freigegebene Fassung)',
   'Freigegebene Leitlinie als Nachweis für A.5.1. Geprüft wurden Freigabevermerk, Geltungsbereich und das Datum der letzten Überprüfung durch die Geschäftsführung.',
   '2026-02-11 09:30:00+01', NULL::int, 'demo.auditor@arctos.dev'),
  ('70000000-0000-4000-8000-000000000202', 'd0000000-0000-0000-0000-000000000630', NULL,
   'Interviewprotokoll IT-Betrieb: Datensicherung und Wiederherstellung',
   'Gespräch mit dem Leiter IT-Betrieb am 04.02.2026. Sicherungen laufen täglich und werden überwacht; für die Wiederherstellungstests des Vorjahres liegen Protokolle nur für zwei von vier Quartalen vor. Grundlage der Feststellung zur unvollständigen Wiederherstellungsdokumentation.',
   '2026-02-04 15:10:00+01', NULL, 'demo.auditor@arctos.dev'),
  ('70000000-0000-4000-8000-000000000203', 'd0000000-0000-0000-0000-000000000630', NULL,
   'Stichprobe Rezertifizierung privilegierter Konten',
   'Stichprobe von 25 privilegierten Konten aus dem Verzeichnisdienst, abgeglichen mit dem letzten Rezertifizierungslauf. Für mehrere Konten fehlt die Bestätigung des Vorgesetzten, zwei Konten gehören zu ausgeschiedenen Mitarbeitern. Grundlage der Feststellung zur überfälligen Rezertifizierung.',
   '2026-02-06 11:45:00+01', NULL, 'demo.auditor@arctos.dev'),
  ('70000000-0000-4000-8000-000000000204', 'd0000000-0000-0000-0000-000000000630', NULL,
   'Auswertung Schulungsteilnahme Security Awareness',
   'Auswertung der Lernplattform zum Stichtag der Prüfung: Teilnahmequote 78 % bei einem Zielwert von 95 %, Klickrate der Phishing-Simulation 12 %. Grundlage der Beobachtung zur Teilnahmequote.',
   '2026-02-12 10:20:00+01', NULL, 'demo.ciso@arctos.dev'),
  ('70000000-0000-4000-8000-000000000205', 'd0000000-0000-0000-0000-000000000631',
   '68000000-0000-4000-8009-000000000005',
   'Wiederherstellungstest November 2026',
   'Protokoll des Wiederherstellungstests als Nachweis für Art. 21 Abs. 2 Buchst. c NIS2 (Aufrechterhaltung des Betriebs, Backup-Management). Bewertet werden Wiederanlaufzeit und Integritätsprüfung.',
   NULL, 12, 'demo.security@arctos.dev'),
  ('70000000-0000-4000-8000-000000000206', 'd0000000-0000-0000-0000-000000000631',
   '68000000-0000-4000-8009-000000000010',
   'Externer Schwachstellenscan Oktober 2026',
   'Bericht des externen Schwachstellenscans als Nachweis für Art. 21 Abs. 2 Buchst. e NIS2 (Umgang mit Schwachstellen). Offene kritische Befunde werden mit dem Patch-Management abgeglichen.',
   NULL, 9, 'demo.security@arctos.dev'),
  ('70000000-0000-4000-8000-000000000207', 'd0000000-0000-0000-0000-000000000631',
   '68000000-0000-4000-8009-000000000009',
   'Patch-Compliance der Server, Stand Dezember 2026',
   'Auswertung der Patch-Compliance als Nachweis für Art. 21 Abs. 2 Buchst. e NIS2. Ergänzt die Datenanalyse der Patch-Durchlaufzeiten kritischer Schwachstellen.',
   NULL, 6, 'demo.security@arctos.dev'),
  ('70000000-0000-4000-8000-000000000208', 'd0000000-0000-0000-0000-000000000631', NULL,
   'Workshop-Protokoll Meldeprozess nach Art. 23 NIS2',
   'Workshop mit Informationssicherheit, Datenschutz und Unternehmenskommunikation. Der Meldeweg für Frühwarnung (24 Stunden), Meldung (72 Stunden) und Abschlussbericht ist beschrieben, wurde aber noch nicht in einer Übung erprobt.',
   NULL, 3, 'demo.ciso@arctos.dev')
) AS v(id, audit_id, evidence_id, title, description, created_at, days_ago, created_by_email)
JOIN audit a ON a.id = v.audit_id::uuid
            AND a.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7' AND a.deleted_at IS NULL
ON CONFLICT (id) DO NOTHING;

-- ── Records shared with the external auditor ────────────────────────────────
-- A row is written only when the auditor persona and the shared record exist.
-- revoked_days is NULL for active shares.
INSERT INTO external_auditor_share
  (id, org_id, external_user_id, entity_type, entity_id, access_level, expires_at,
   is_active, shared_by, shared_at, revoked_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', x.id, v.entity_type,
       v.entity_id::uuid, 'read', now() + make_interval(days => v.expires_days),
       v.revoked_days IS NULL,
       (SELECT u.id FROM "user" u WHERE u.email = 'demo.auditor@arctos.dev'),
       now() - make_interval(days => v.shared_days),
       CASE WHEN v.revoked_days IS NOT NULL
            THEN now() - make_interval(days => v.revoked_days) END
FROM (VALUES
  ('70000000-0000-4000-8000-000000000301', 'finding',  'd0000000-0000-0000-0000-000000000670', 6, 60, NULL::int),
  ('70000000-0000-4000-8000-000000000302', 'finding',  'd0000000-0000-0000-0000-000000000671', 6, 60, NULL),
  ('70000000-0000-4000-8000-000000000303', 'control',  'd0000000-0000-0000-0000-000000000202', 6, 60, NULL),
  ('70000000-0000-4000-8000-000000000304', 'evidence', '68000000-0000-4000-8009-000000000002', 5, 60, NULL),
  ('70000000-0000-4000-8000-000000000305', 'document', 'd0000000-0000-0000-0000-000000000b01', 5, 25, NULL),
  ('70000000-0000-4000-8000-000000000306', 'risk',     'd0000000-0000-0000-0000-000000000101', 30, 30, 10)
) AS v(id, entity_type, entity_id, shared_days, expires_days, revoked_days)
JOIN "user" x ON x.email = 'demo.extern.auditor@arctos.dev'
WHERE CASE v.entity_type
        WHEN 'finding' THEN EXISTS (SELECT 1 FROM finding t WHERE t.id = v.entity_id::uuid
          AND t.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7' AND t.deleted_at IS NULL)
        WHEN 'control' THEN EXISTS (SELECT 1 FROM control t WHERE t.id = v.entity_id::uuid
          AND t.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7' AND t.deleted_at IS NULL)
        WHEN 'evidence' THEN EXISTS (SELECT 1 FROM evidence t WHERE t.id = v.entity_id::uuid
          AND t.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7' AND t.deleted_at IS NULL)
        WHEN 'document' THEN EXISTS (SELECT 1 FROM document t WHERE t.id = v.entity_id::uuid
          AND t.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7' AND t.deleted_at IS NULL)
        WHEN 'risk' THEN EXISTS (SELECT 1 FROM risk t WHERE t.id = v.entity_id::uuid
          AND t.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7' AND t.deleted_at IS NULL)
        ELSE false
      END
ON CONFLICT (id) DO NOTHING;

-- ── Risk anomalies ──────────────────────────────────────────────────────────
-- Three open anomalies with recent dates (days_ago) and two closed ones with
-- the dates of the KRI measurements they refer to. deviation_percent is
-- computed from expected and actual value.
INSERT INTO risk_anomaly_detection
  (id, model_id, org_id, entity_type, entity_id, anomaly_type, severity, metric_name,
   expected_value, actual_value, deviation_percent, anomaly_score, description,
   possible_causes, suggested_actions, status, resolved_by, resolved_at, resolution_note,
   detected_at, created_at)
SELECT v.id::uuid, NULL, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.entity_type, v.entity_id::uuid,
       v.anomaly_type, v.severity, v.metric_name, v.expected_value, v.actual_value,
       CASE WHEN v.expected_value <> 0
            THEN round((v.actual_value - v.expected_value) / v.expected_value * 100, 2) END,
       v.anomaly_score, v.description, v.possible_causes::jsonb, v.suggested_actions::jsonb,
       v.status,
       CASE WHEN v.resolved_at IS NOT NULL THEN '8c148f0a-f558-4a9f-8886-a3d7096da6cf'::uuid END,
       v.resolved_at::timestamptz, v.resolution_note,
       COALESCE(v.detected_at::timestamptz, now() - make_interval(days => v.days_ago)),
       COALESCE(v.detected_at::timestamptz, now() - make_interval(days => v.days_ago))
FROM (VALUES
  ('70000000-0000-4000-8000-000000000401', 'kri', 'd0000000-0000-0000-0000-000000000905',
   'spike', 'high', 'Cloud SLA Breach Count', 0.0000, 1.0000, 86.00,
   'Der aktuelle Messwert liegt bei 1, nachdem fünf Messungen in Folge keine SLA-Verletzung des Cloud-Providers gezeigt haben. Der gelbe Schwellenwert (2) ist noch nicht erreicht.',
   '["Störung beim primären Cloud-Provider im Messzeitraum", "Geänderte Messmethode oder neuer SLA-Bericht des Providers"]',
   '["SLA-Bericht des Providers anfordern und Ursache der Verletzung klären", "Messfrequenz des KRI vorübergehend auf wöchentlich erhöhen", "Exit-Strategie und Ausweichkapazitäten prüfen"]',
   'new', NULL, NULL, NULL, 2),
  ('70000000-0000-4000-8000-000000000402', 'control', 'd0000000-0000-0000-0000-000000000207',
   'drop', 'medium', 'Teilnahmequote Security-Awareness-Schulung (%)', 95.0000, 78.0000, 64.00,
   'Die Teilnahmequote liegt mit 78 % deutlich unter dem Zielwert von 95 %. Die Abweichung betrifft vor allem die Fachabteilungen Finanzen und Personal.',
   '["Schulungstermine fallen in den Jahresabschluss", "Fehlende Eskalation an die Führungskräfte bei offenen Schulungen"]',
   '["Erinnerungen mit Eskalation an die Führungskraft einrichten", "Nachholtermine für Finanzen und Personal anbieten"]',
   'new', NULL, NULL, NULL, 4),
  ('70000000-0000-4000-8000-000000000403', 'control', 'd0000000-0000-0000-0000-000000001102',
   'pattern_break', 'critical', 'Administratorkonten außerhalb des PAM-Systems', 0.0000, 12.0000, 97.00,
   '12 von 45 Administratorkonten sind nicht im PAM-System erfasst. Erwartet wird, dass kein privilegiertes Konto außerhalb der Lösung betrieben wird.',
   '["Rollout der PAM-Lösung für einzelne Systeme nicht abgeschlossen", "Lokale Administratorkonten und Dienstkonten wurden bei der Inventur nicht erfasst"]',
   '["Die 12 Konten inventarisieren und in das PAM-System aufnehmen oder sperren", "Regelmäßigen Abgleich zwischen Verzeichnisdienst und PAM-System einrichten"]',
   'investigating', NULL, NULL, NULL, 6),
  ('70000000-0000-4000-8000-000000000404', 'kri', 'd0000000-0000-0000-0000-000000000901',
   'drift', 'low', 'Mean Time to Patch Critical Vulns', 91.6000, 65.0000, 41.00,
   'Der Messwert sinkt seit sechs Messungen stetig von 120 auf 65 Stunden und liegt damit deutlich unter dem Mittel der vorherigen Messungen (91,6 Stunden).',
   '["Einführung des automatisierten Patch-Managements", "Geänderte Zählweise der Durchlaufzeit"]',
   '["Zählweise der Durchlaufzeit bestätigen"]',
   'false_positive', '2026-03-02 08:15:00+01', '2026-03-04 14:00:00+01',
   'Gewollte Verbesserung durch das automatisierte Patch-Management, keine Anomalie. Die Zählweise ist unverändert.',
   NULL::int),
  ('70000000-0000-4000-8000-000000000405', 'kri', 'd0000000-0000-0000-0000-000000000904',
   'outlier', 'medium', 'Key Position Vacancy Rate', 8.0000, 12.0000, 78.00,
   'Der Messwert vom Dezember 2025 liegt mit 12 % um die Hälfte über dem zuvor konstanten Wert von 8 % und überschreitet den gelben Schwellenwert (10 %).',
   '["Gleichzeitiger Weggang von zwei Schlüsselpersonen", "Verzögerte Nachbesetzung zum Jahresende"]',
   '["Stand der Nachbesetzung mit der Personalabteilung klären", "Vertretungsregelung für die betroffenen Schlüsselpositionen prüfen"]',
   'resolved', '2025-12-02 08:15:00+01', '2026-01-07 10:30:00+01',
   'Einmaliger Effekt durch zwei gleichzeitige Abgänge im Dezember. Beide Stellen sind nachbesetzt, der Messwert vom Januar liegt wieder bei 8 %.',
   NULL)
) AS v(id, entity_type, entity_id, anomaly_type, severity, metric_name, expected_value,
       actual_value, anomaly_score, description, possible_causes, suggested_actions, status,
       detected_at, resolved_at, resolution_note, days_ago)
WHERE CASE v.entity_type
        WHEN 'kri' THEN EXISTS (SELECT 1 FROM kri t WHERE t.id = v.entity_id::uuid
          AND t.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7' AND t.deleted_at IS NULL)
        WHEN 'control' THEN EXISTS (SELECT 1 FROM control t WHERE t.id = v.entity_id::uuid
          AND t.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7' AND t.deleted_at IS NULL)
        ELSE false
      END
ON CONFLICT (id) DO NOTHING;
