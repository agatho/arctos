-- =============================================================================
-- ARCTOS demo data seed 18 -- ISMS assessments, maturity and asset
-- classification (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   assessment_run                 read by 13 API routes, incl. the executive
--                                  dashboard
--   control_maturity               read by 11, incl. the compliance score
--   asset_classification           read by  8, incl. effective classification
--   assessment_control_eval        read by  7
--   asset_classification_override  read by  6, incl. the approval queue
--   assessment_risk_eval           read by the assessment detail
--
-- Built on the demo tenant's existing controls, assets and risk scenarios
-- (seed_demo_01, seed_demo_data, seed_demo_11) rather than on invented ones,
-- so an assessment evaluates the controls a tester can open next to it.
--
-- What the data says:
--   * two assessment runs: 2025 completed, 2026 in progress with 12 of the
--     tenant's controls evaluated -- a history and a piece of open work;
--   * each control's maturity follows its own status (effective 4,
--     implemented 3, designed 2, target 4); the 2025 run sits one level
--     lower, so the trend between the two runs points upward;
--   * every asset classified by confidentiality, integrity and availability,
--     overall protection by the maximum principle;
--   * two classification overrides: one active, one waiting for approval.
--
-- control_maturity rows are written for BOTH runs, as a real organisation
-- accumulates them. Every reader takes the newest row per control
-- (currentControlMaturity, OP-345), so for the twelve controls assessed in
-- 2026 the 2026 value counts, and for the six not yet assessed in 2026 the
-- last known value from 2025 does.
--
-- Depends on: seed_demo_00 (tenant, personas), seed_demo_01 (assets, risk
-- scenarios), seed_demo_data and seed_demo_11 (controls).
-- Idempotent: fixed ids with ON CONFLICT for single rows; set-based inserts
-- are guarded by "nothing of this kind exists for this run yet".
-- Deterministic ids: e1800000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);
SELECT set_config('app.current_user_email', 'demo.ciso@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Sarah Mueller', true);

-- -----------------------------------------------------------------------------
-- Asset classification: one row per asset (asset_classification_asset_id_unique)
-- -----------------------------------------------------------------------------
INSERT INTO asset_classification
  (id, org_id, asset_id, confidentiality_level, confidentiality_reason,
   integrity_level, integrity_reason, availability_level, availability_reason,
   overall_protection, classified_at, classified_by, review_date)
VALUES
  ('e1800000-0000-4000-8000-000000000101', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-000000000401',
   'high', 'Zugang zu Administrationsdaten und Konfigurationen aller Systeme.',
   'high', 'Fehlerhafte Aenderungen wirken auf alle betreuten Systeme.',
   'normal', 'Ausfall einzelner Mitarbeitender ist ueberbrueckbar.',
   'high', '2026-03-10 09:00:00+00', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2027-03-10'),
  ('e1800000-0000-4000-8000-000000000102', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-000000000402',
   'high', 'Finanz-, Einkaufs- und Lieferantendaten.',
   'very_high', 'Buchungsdaten sind Grundlage des Jahresabschlusses.',
   'high', 'Ausfall stoppt Einkauf, Lager und Zahlungsverkehr nach einem Tag.',
   'very_high', '2026-03-10 09:00:00+00', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2027-03-10'),
  ('e1800000-0000-4000-8000-000000000103', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-000000000403',
   'high', 'Kundendaten mit Ansprechpartnern und Vertragsbezug.',
   'high', 'Falsche Kundendaten fuehren zu Fehlversand und Vertragsfehlern.',
   'normal', 'Vertrieb kann einige Tage ohne CRM weiterarbeiten.',
   'high', '2026-03-10 09:00:00+00', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2027-03-10'),
  ('e1800000-0000-4000-8000-000000000104', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-000000000404',
   'very_high', 'Gehalts- und Gesundheitsdaten der Beschaeftigten (Art. 9 DSGVO).',
   'high', 'Fehlerhafte Abrechnung hat arbeits- und steuerrechtliche Folgen.',
   'normal', 'Abrechnung laeuft monatlich; kurze Ausfaelle sind ueberbrueckbar.',
   'very_high', '2026-03-10 09:00:00+00', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2027-03-10'),
  ('e1800000-0000-4000-8000-000000000105', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-000000000405',
   'high', 'Betreibt ERP und HR; erbt die Vertraulichkeit der Fachdaten.',
   'very_high', 'Maximumprinzip: erbt die Integritaet des ERP-Systems.',
   'high', 'Ausfall betrifft alle darauf laufenden Fachanwendungen.',
   'very_high', '2026-03-10 09:00:00+00', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2027-03-10'),
  ('e1800000-0000-4000-8000-000000000106', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-000000000406',
   'very_high', 'Haelt Gehalts-, Kunden- und Finanzdaten.',
   'very_high', 'Maximumprinzip: erbt die Integritaet der Buchungsdaten.',
   'high', 'Ausfall betrifft ERP, CRM und Berichtswesen gleichzeitig.',
   'very_high', '2026-03-10 09:00:00+00', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2027-03-10'),
  ('e1800000-0000-4000-8000-000000000107', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-000000000407',
   'normal', 'Haelt selbst keine Fachdaten.',
   'high', 'Manipulierte Regeln oeffnen das interne Netz.',
   'very_high', 'Ausfall trennt alle Standorte und Cloud-Dienste.',
   'very_high', '2026-03-10 09:00:00+00', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2027-03-10'),
  ('e1800000-0000-4000-8000-000000000108', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-000000000408',
   'high', 'Sieht Inhalte ein- und ausgehender E-Mails.',
   'normal', 'Integritaet der Nachrichten wird Ende-zu-Ende gesichert.',
   'high', 'Ausfall unterbricht die externe Kommunikation.',
   'high', '2026-03-10 09:00:00+00', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2027-03-10'),
  ('e1800000-0000-4000-8000-000000000109', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-000000000409',
   'high', 'Dokumentenablage mit Vertraegen und Personalunterlagen.',
   'high', 'Ablage dient als Nachweis gegenueber Pruefern.',
   'normal', 'Zugriff kann einige Tage warten; Daten sind gesichert.',
   'high', '2026-03-10 09:00:00+00', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2027-03-10'),
  ('e1800000-0000-4000-8000-00000000010a', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-00000000040a',
   'very_high', 'Enthaelt Kopien aller Fachdaten einschliesslich Gehaltsdaten.',
   'very_high', 'Wiederherstellung setzt unveraenderte Sicherungen voraus.',
   'normal', 'Das Sicherungssystem selbst darf kurz ausfallen.',
   'very_high', '2026-03-10 09:00:00+00', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2027-03-10')
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Classification overrides. field_name is the API's camelCase name and the
-- values are JSON strings, exactly as api/v1/assets/[id]/classification-
-- override stores them. reason has a CHECK of at least 20 characters.
-- -----------------------------------------------------------------------------
INSERT INTO asset_classification_override
  (id, org_id, asset_id, field_name, derived_value, override_value, reason,
   request_approval, status, created_by)
VALUES
  -- light path: active at once
  ('e1800000-0000-4000-8000-000000000201', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-00000000040a', 'availabilityLevel', '"normal"', '"high"',
   'Ohne verfuegbares Sicherungssystem ist die Wiederherstellungszeit des ERP von vier Stunden nicht haltbar.',
   false, 'active', '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  -- strict path: waits in the approval queue
  ('e1800000-0000-4000-8000-000000000202', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-000000000403', 'confidentialityLevel', '"high"', '"very_high"',
   'Seit der Erweiterung um Gesundheitsangaben aus dem Kundenservice faellt das CRM unter Art. 9 DSGVO.',
   true, 'pending_approval', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123')
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Assessment runs
-- -----------------------------------------------------------------------------
INSERT INTO assessment_run
  (id, org_id, name, description, status, scope_type, framework, period_start,
   period_end, lead_assessor_id, completed_at, created_by)
VALUES
  ('e1800000-0000-4000-8000-000000000301', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'ISO 27001 Jahresassessment 2025',
   'Bewertung aller ISMS-Kontrollen als Grundlage fuer die Managementbewertung 2025.',
   'completed', 'full', 'iso27001', '2025-01-01', '2025-12-31',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '2025-12-15 16:00:00+00',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1800000-0000-4000-8000-000000000302', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'ISO 27001 Jahresassessment 2026',
   'Laufende Bewertung der ISMS-Kontrollen vor dem Stage-2-Audit.',
   'in_progress', 'full', 'iso27001', '2026-01-01', '2026-12-31',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', NULL,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf')
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Control evaluations. Maturity from the control's own status; the result
-- follows the maturity. 2025: every control, one level lower. 2026: the first
-- twelve controls by id evaluated, the rest still open.
-- -----------------------------------------------------------------------------
INSERT INTO assessment_control_eval
  (org_id, assessment_run_id, control_id, result, notes, current_maturity,
   target_maturity, assessed_by, assessed_at)
SELECT
  c.org_id, 'e1800000-0000-4000-8000-000000000301', c.id,
  (CASE
     WHEN greatest(c.m - 1, 1) >= 4 THEN 'effective'
     WHEN greatest(c.m - 1, 1)  = 3 THEN 'partially_effective'
     ELSE 'ineffective'
   END)::eval_result,
  'Bewertung im Jahresassessment 2025.',
  greatest(c.m - 1, 1), 4,
  'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '2025-11-20 10:00:00+00'
FROM (
  SELECT id, org_id,
         CASE status::text WHEN 'effective' THEN 4 WHEN 'implemented' THEN 3
                           WHEN 'designed' THEN 2 ELSE 1 END AS m
  FROM control
  WHERE org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7' AND deleted_at IS NULL
) c
WHERE NOT EXISTS (
  SELECT 1 FROM assessment_control_eval e
  WHERE e.assessment_run_id = 'e1800000-0000-4000-8000-000000000301');

INSERT INTO assessment_control_eval
  (org_id, assessment_run_id, control_id, result, notes, current_maturity,
   target_maturity, assessed_by, assessed_at)
SELECT
  c.org_id, 'e1800000-0000-4000-8000-000000000302', c.id,
  (CASE
     WHEN c.n > 12 THEN 'not_evaluated'
     WHEN c.m >= 4 THEN 'effective'
     WHEN c.m  = 3 THEN 'partially_effective'
     ELSE 'ineffective'
   END)::eval_result,
  CASE WHEN c.n > 12 THEN NULL ELSE 'Bewertung im Jahresassessment 2026.' END,
  CASE WHEN c.n > 12 THEN NULL ELSE c.m END,
  CASE WHEN c.n > 12 THEN NULL ELSE 4 END,
  CASE WHEN c.n > 12 THEN NULL ELSE 'b8c9d0e1-f2a3-4567-1234-89abcdef0123'::uuid END,
  CASE WHEN c.n > 12 THEN NULL ELSE '2026-09-15 10:00:00+00'::timestamptz END
FROM (
  SELECT id, org_id,
         CASE status::text WHEN 'effective' THEN 4 WHEN 'implemented' THEN 3
                           WHEN 'designed' THEN 2 ELSE 1 END AS m,
         row_number() OVER (ORDER BY id) AS n
  FROM control
  WHERE org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7' AND deleted_at IS NULL
) c
WHERE NOT EXISTS (
  SELECT 1 FROM assessment_control_eval e
  WHERE e.assessment_run_id = 'e1800000-0000-4000-8000-000000000302');

-- -----------------------------------------------------------------------------
-- Control maturity for both runs (see the header).
-- cm_control_run_uniq is (control_id, assessment_run_id).
-- -----------------------------------------------------------------------------
INSERT INTO control_maturity
  (org_id, control_id, assessment_run_id, current_maturity, target_maturity,
   justification, assessed_by, assessed_at)
SELECT e.org_id, e.control_id, e.assessment_run_id, e.current_maturity,
       e.target_maturity,
       CASE e.result
         WHEN 'effective' THEN 'Wirksam umgesetzt und im Pruefzeitraum nachgewiesen.'
         WHEN 'partially_effective' THEN 'Umgesetzt, Nachweise noch lueckenhaft.'
         ELSE 'Konzipiert, Umsetzung steht aus.'
       END,
       e.assessed_by, e.assessed_at
FROM assessment_control_eval e
WHERE e.assessment_run_id IN ('e1800000-0000-4000-8000-000000000301',
                              'e1800000-0000-4000-8000-000000000302')
  AND e.result <> 'not_evaluated'
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Risk evaluations for the 2026 run, one per demo risk scenario
-- -----------------------------------------------------------------------------
INSERT INTO assessment_risk_eval
  (org_id, assessment_run_id, risk_scenario_id, residual_likelihood,
   residual_impact, decision, justification, evaluated_by, evaluated_at)
SELECT 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'e1800000-0000-4000-8000-000000000302',
       v.scenario::uuid, v.l, v.i, v.d::risk_decision, v.j,
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-09-22 14:00:00+00'
FROM (VALUES
  ('d0000000-0000-0000-0000-000000000431', 2, 4, 'mitigate',
   'Patch eingespielt; Restrisiko durch verzoegert aktualisierte Drittkomponenten.'),
  ('d0000000-0000-0000-0000-000000000432', 3, 3, 'mitigate',
   'Phishing-Simulationen laufen; Mehrfaktor-Anmeldung am CRM noch nicht flaechendeckend.'),
  ('d0000000-0000-0000-0000-000000000433', 2, 3, 'transfer',
   'Abwehr ueberlastender Anfragen als Dienst eingekauft; Restschaden vertraglich abgedeckt.'),
  ('d0000000-0000-0000-0000-000000000434', 1, 4, 'accept',
   'Vier-Augen-Prinzip und Protokollierung begrenzen den Schaden; Rest bewusst getragen.'),
  ('d0000000-0000-0000-0000-000000000435', 2, 2, 'mitigate',
   'Veraltete Protokollversionen werden mit dem Gateway-Wechsel abgeschaltet.')
) AS v(scenario, l, i, d, j)
WHERE EXISTS (SELECT 1 FROM risk_scenario rs WHERE rs.id = v.scenario::uuid)
  AND NOT EXISTS (
    SELECT 1 FROM assessment_risk_eval e
    WHERE e.assessment_run_id = 'e1800000-0000-4000-8000-000000000302');

-- -----------------------------------------------------------------------------
-- Run counters, from the evaluations just written
-- -----------------------------------------------------------------------------
UPDATE assessment_run r
SET total_evaluations     = s.total,
    completed_evaluations = s.done,
    completion_percentage = CASE WHEN s.total = 0 THEN 0
                                 ELSE round(100.0 * s.done / s.total)::int END
FROM (
  SELECT assessment_run_id,
         count(*) AS total,
         count(*) FILTER (WHERE result <> 'not_evaluated') AS done
  FROM assessment_control_eval
  WHERE assessment_run_id IN ('e1800000-0000-4000-8000-000000000301',
                              'e1800000-0000-4000-8000-000000000302')
  GROUP BY assessment_run_id
) s
WHERE r.id = s.assessment_run_id;
