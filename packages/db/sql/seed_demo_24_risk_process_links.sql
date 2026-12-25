-- =============================================================================
-- ARCTOS demo data seed 24 -- the links between risks, controls, processes,
-- documents and assets (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed (API routes reading each, at 779757217):
--
--   risk_control              11  risk-control matrix, risk and control detail,
--                                 residual-risk recompute, AI gap analysis
--   process_risk               9  process detail, risk detail, process maps
--   process_control            5  process detail, governance views
--   process_step_risk          5  step panel in the BPMN viewer
--   process_step_control       4  step panel in the BPMN viewer
--   process_document           4  process detail, document where-used
--   process_comment            3  process review threads
--   process_asset              2  process detail, asset where-used
--   process_step_asset         2  step panel in the BPMN viewer
--   process_review_schedule    2  review schedule, governance roadmap
--
-- The tenant already had 20 risks, 18 controls, 9 processes with 17 steps,
-- 9 documents and 10 assets -- and not one link between them. The
-- risk-control matrix opened with every risk flagged as a gap and every
-- control as an orphan; a process showed no risk, control, document or asset.
--
-- Coverage values are the four the matrix page renders
-- (apps/web/src/app/(dashboard)/controls/rcm/page.tsx): full, partial,
-- planned, none. A control still in status 'designed' is linked as 'planned',
-- never as 'full'. Four risks keep no control on purpose (key-person loss,
-- AI Act change, climate disruption, procurement fraud), so the matrix has
-- real gaps to show instead of a uniformly green grid.
--
-- Document types and comment entity types are the values the link and
-- comment routes validate against (packages/shared/src/schemas/process.ts).
-- Review dates are fixed, not relative to now(): two processes are overdue
-- against 2026-10-20, one falls due within the month, the rest later.
--
-- Every insert joins its referenced rows, so a link whose risk, control,
-- process, step, document or asset is missing is skipped rather than failing.
--
-- Depends on: seed_demo_00 (tenant, personas), seed_demo_data (risks,
-- controls, assets), seed_demo_08 (documents), seed_demo_09 and _14
-- (processes and steps).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e2400000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'e1f2a3b4-c5d6-7890-4567-bcdef0123456', true);
SELECT set_config('app.current_user_email', 'demo.risk@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Peter Zimmermann', true);

-- -----------------------------------------------------------------------------
-- Risk to control, with the coverage the control gives.
-- -----------------------------------------------------------------------------
INSERT INTO risk_control (id, org_id, risk_id, control_id, effectiveness, created_by)
SELECT v.id::uuid, r.org_id, r.id, c.id, v.eff,
       'e1f2a3b4-c5d6-7890-4567-bcdef0123456'
FROM (VALUES
  -- Ransomware
  ('e2400000-0000-4000-8000-000000000101', 'd0000000-0000-0000-0000-000000000101', 'd0000000-0000-0000-0000-000000000203', 'full'),
  ('e2400000-0000-4000-8000-000000000102', 'd0000000-0000-0000-0000-000000000101', 'd0000000-0000-0000-0000-000000001101', 'full'),
  ('e2400000-0000-4000-8000-000000000103', 'd0000000-0000-0000-0000-000000000101', 'd0000000-0000-0000-0000-000000000204', 'partial'),
  ('e2400000-0000-4000-8000-000000000104', 'd0000000-0000-0000-0000-000000000101', 'd0000000-0000-0000-0000-000000000205', 'partial'),
  ('e2400000-0000-4000-8000-000000000105', 'd0000000-0000-0000-0000-000000000101', 'd0000000-0000-0000-0000-000000001103', 'partial'),
  -- supply chain disruption, critical IT providers
  ('e2400000-0000-4000-8000-000000000106', 'd0000000-0000-0000-0000-000000000102', 'd0000000-0000-0000-0000-000000000208', 'partial'),
  ('e2400000-0000-4000-8000-000000000107', 'd0000000-0000-0000-0000-000000000102', 'd0000000-0000-0000-0000-000000001109', 'partial'),
  -- GDPR breach
  ('e2400000-0000-4000-8000-000000000108', 'd0000000-0000-0000-0000-000000000103', 'd0000000-0000-0000-0000-000000000206', 'full'),
  ('e2400000-0000-4000-8000-000000000109', 'd0000000-0000-0000-0000-000000000103', 'd0000000-0000-0000-0000-000000000202', 'partial'),
  ('e2400000-0000-4000-8000-000000000110', 'd0000000-0000-0000-0000-000000000103', 'd0000000-0000-0000-0000-000000000205', 'partial'),
  -- primary cloud provider outage
  ('e2400000-0000-4000-8000-000000000111', 'd0000000-0000-0000-0000-000000000105', 'd0000000-0000-0000-0000-000000001107', 'planned'),
  ('e2400000-0000-4000-8000-000000000112', 'd0000000-0000-0000-0000-000000000105', 'd0000000-0000-0000-0000-000000000203', 'partial'),
  -- patch management
  ('e2400000-0000-4000-8000-000000000113', 'd0000000-0000-0000-0000-000000001001', 'd0000000-0000-0000-0000-000000001101', 'full'),
  ('e2400000-0000-4000-8000-000000000114', 'd0000000-0000-0000-0000-000000001001', 'd0000000-0000-0000-0000-000000000204', 'partial'),
  -- insider threat
  ('e2400000-0000-4000-8000-000000000115', 'd0000000-0000-0000-0000-000000001002', 'd0000000-0000-0000-0000-000000001102', 'partial'),
  ('e2400000-0000-4000-8000-000000000116', 'd0000000-0000-0000-0000-000000001002', 'd0000000-0000-0000-0000-000000000202', 'partial'),
  ('e2400000-0000-4000-8000-000000000117', 'd0000000-0000-0000-0000-000000001002', 'd0000000-0000-0000-0000-000000001108', 'full'),
  -- NIS2 reporting duties
  ('e2400000-0000-4000-8000-000000000118', 'd0000000-0000-0000-0000-000000001003', 'd0000000-0000-0000-0000-000000001105', 'planned'),
  ('e2400000-0000-4000-8000-000000000119', 'd0000000-0000-0000-0000-000000001003', 'd0000000-0000-0000-0000-000000000205', 'partial'),
  -- production control system outage by cyber attack
  ('e2400000-0000-4000-8000-000000000120', 'd0000000-0000-0000-0000-000000001004', 'd0000000-0000-0000-0000-000000001106', 'partial'),
  ('e2400000-0000-4000-8000-000000000121', 'd0000000-0000-0000-0000-000000001004', 'd0000000-0000-0000-0000-000000001104', 'partial'),
  -- reputational loss after a data leak
  ('e2400000-0000-4000-8000-000000000122', 'd0000000-0000-0000-0000-000000001005', 'd0000000-0000-0000-0000-000000000206', 'partial'),
  -- dependency on a single cloud provider
  ('e2400000-0000-4000-8000-000000000123', 'd0000000-0000-0000-0000-000000001007', 'd0000000-0000-0000-0000-000000001107', 'planned'),
  -- missing vulnerability management
  ('e2400000-0000-4000-8000-000000000124', 'd0000000-0000-0000-0000-000000001008', 'd0000000-0000-0000-0000-000000000204', 'full'),
  ('e2400000-0000-4000-8000-000000000125', 'd0000000-0000-0000-0000-000000001008', 'd0000000-0000-0000-0000-000000001104', 'full'),
  -- loss of the ISO 27001 certificate
  ('e2400000-0000-4000-8000-000000000126', 'd0000000-0000-0000-0000-000000001010', 'd0000000-0000-0000-0000-000000000201', 'full'),
  -- phishing
  ('e2400000-0000-4000-8000-000000000127', 'd0000000-0000-0000-0000-000000001012', 'd0000000-0000-0000-0000-000000001103', 'full'),
  ('e2400000-0000-4000-8000-000000000128', 'd0000000-0000-0000-0000-000000001012', 'd0000000-0000-0000-0000-000000000207', 'full'),
  -- DORA compliance for critical ICT services
  ('e2400000-0000-4000-8000-000000000129', 'd0000000-0000-0000-0000-000000001013', 'd0000000-0000-0000-0000-000000001110', 'planned'),
  -- offboarding access removal
  ('e2400000-0000-4000-8000-000000000130', 'd0000000-0000-0000-0000-000000001014', 'd0000000-0000-0000-0000-000000001108', 'full'),
  ('e2400000-0000-4000-8000-000000000131', 'd0000000-0000-0000-0000-000000001014', 'd0000000-0000-0000-0000-000000000202', 'partial'),
  -- third-party cyber risk
  ('e2400000-0000-4000-8000-000000000132', 'd0000000-0000-0000-0000-000000001015', 'd0000000-0000-0000-0000-000000001109', 'partial'),
  ('e2400000-0000-4000-8000-000000000133', 'd0000000-0000-0000-0000-000000001015', 'd0000000-0000-0000-0000-000000000208', 'partial')
) AS v(id, risk, ctl, eff)
JOIN risk r ON r.id = v.risk::uuid
JOIN control c ON c.id = v.ctl::uuid AND c.org_id = r.org_id
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Process to risk.
-- -----------------------------------------------------------------------------
INSERT INTO process_risk (id, org_id, process_id, risk_id, risk_context, created_by)
SELECT v.id::uuid, p.org_id, p.id, r.id, v.ctx,
       'e1f2a3b4-c5d6-7890-4567-bcdef0123456'
FROM (VALUES
  ('e2400000-0000-4000-8000-000000000201', 'd0000000-0000-0000-0000-000000000c01', 'd0000000-0000-0000-0000-000000000101', 'Ein Verschluesselungsangriff ist der wahrscheinlichste Ausloeser dieses Prozesses.'),
  ('e2400000-0000-4000-8000-000000000202', 'd0000000-0000-0000-0000-000000000c01', 'd0000000-0000-0000-0000-000000001003', 'Die 24-Stunden-Fruehwarnung nach NIS2 haengt an der Triage in diesem Prozess.'),
  ('e2400000-0000-4000-8000-000000000203', 'd0000000-0000-0000-0000-000000000c01', 'd0000000-0000-0000-0000-000000000103', 'Ein Vorfall mit Personenbezug loest zusaetzlich die 72-Stunden-Frist nach Art. 33 DSGVO aus.'),
  ('e2400000-0000-4000-8000-000000000204', 'd0000000-0000-0000-0000-000000000c02', 'd0000000-0000-0000-0000-000000001001', 'Sicherheitspatches laufen als Standard-Change durch diesen Prozess.'),
  ('e2400000-0000-4000-8000-000000000205', 'd0000000-0000-0000-0000-000000000c02', 'd0000000-0000-0000-0000-000000001004', 'Aenderungen an der Produktionssteuerung brauchen eine eigene Risikoanalyse.'),
  ('e2400000-0000-4000-8000-000000000206', 'd0000000-0000-0000-0000-000000000c03', 'd0000000-0000-0000-0000-000000000102', 'Fehlende Ausweichlieferanten werden bei der Aufnahme sichtbar.'),
  ('e2400000-0000-4000-8000-000000000207', 'd0000000-0000-0000-0000-000000000c03', 'd0000000-0000-0000-0000-000000001015', 'Die Sicherheitsbewertung des Lieferanten ist Teil der Aufnahme.'),
  ('e2400000-0000-4000-8000-000000000208', 'd0000000-0000-0000-0000-000000000c03', 'd0000000-0000-0000-0000-000000001011', 'Vier-Augen-Freigabe vor der Anlage im ERP.'),
  ('e2400000-0000-4000-8000-000000000209', 'd0000000-0000-0000-0000-000000001401', 'd0000000-0000-0000-0000-000000001010', 'Die Managementbewertung ist Pflichtnachweis im Ueberwachungsaudit.'),
  ('e2400000-0000-4000-8000-000000000210', 'd0000000-0000-0000-0000-000000001401', 'd0000000-0000-0000-0000-000000001006', 'Regulatorische Aenderungen stehen als fester Punkt auf der Tagesordnung.'),
  ('e2400000-0000-4000-8000-000000000211', 'd0000000-0000-0000-0000-000000001402', 'd0000000-0000-0000-0000-000000001013', NULL),
  ('e2400000-0000-4000-8000-000000000212', 'd0000000-0000-0000-0000-000000001402', 'd0000000-0000-0000-0000-000000001009', NULL),
  ('e2400000-0000-4000-8000-000000000213', 'd0000000-0000-0000-0000-000000001403', 'd0000000-0000-0000-0000-000000000105', 'Auftragsannahme und Sendungsverfolgung laufen beim Cloud-Anbieter.'),
  ('e2400000-0000-4000-8000-000000000214', 'd0000000-0000-0000-0000-000000001403', 'd0000000-0000-0000-0000-000000001007', NULL),
  ('e2400000-0000-4000-8000-000000000215', 'd0000000-0000-0000-0000-000000001404', 'd0000000-0000-0000-0000-000000001005', 'Reklamationen enthalten Kundendaten und Lieferadressen.'),
  ('e2400000-0000-4000-8000-000000000216', 'd0000000-0000-0000-0000-000000001405', 'd0000000-0000-0000-0000-000000001009', 'Starkregen und Hitze verschieben Touren und Lieferfenster.'),
  ('e2400000-0000-4000-8000-000000000217', 'd0000000-0000-0000-0000-000000001406', 'd0000000-0000-0000-0000-000000000102', NULL)
) AS v(id, proc, risk, ctx)
JOIN process p ON p.id = v.proc::uuid
JOIN risk r ON r.id = v.risk::uuid AND r.org_id = p.org_id
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Process step to risk: the step where the risk materialises.
-- -----------------------------------------------------------------------------
INSERT INTO process_step_risk (id, org_id, process_step_id, risk_id, created_by)
SELECT v.id::uuid, s.org_id, s.id, r.id, 'e1f2a3b4-c5d6-7890-4567-bcdef0123456'
FROM (VALUES
  ('e2400000-0000-4000-8000-000000000301', 'd0000000-0000-0000-0000-000000000c21', 'd0000000-0000-0000-0000-000000001003'),
  ('e2400000-0000-4000-8000-000000000302', 'd0000000-0000-0000-0000-000000000c22', 'd0000000-0000-0000-0000-000000000101'),
  ('e2400000-0000-4000-8000-000000000303', 'd0000000-0000-0000-0000-000000000c23', 'd0000000-0000-0000-0000-000000000105'),
  ('e2400000-0000-4000-8000-000000000304', 'd0000000-0000-0000-0000-000000000c32', 'd0000000-0000-0000-0000-000000001001'),
  ('e2400000-0000-4000-8000-000000000305', 'd0000000-0000-0000-0000-000000000c34', 'd0000000-0000-0000-0000-000000001004'),
  ('e2400000-0000-4000-8000-000000000306', 'd0000000-0000-0000-0000-000000000c41', 'd0000000-0000-0000-0000-000000001015'),
  ('e2400000-0000-4000-8000-000000000307', 'd0000000-0000-0000-0000-000000000c42', 'd0000000-0000-0000-0000-000000000102'),
  ('e2400000-0000-4000-8000-000000000308', 'd0000000-0000-0000-0000-000000000c43', 'd0000000-0000-0000-0000-000000001011'),
  ('e2400000-0000-4000-8000-000000000309', 'd0000000-0000-0000-0000-000000001421', 'd0000000-0000-0000-0000-000000001005'),
  ('e2400000-0000-4000-8000-000000000310', 'd0000000-0000-0000-0000-000000001423', 'd0000000-0000-0000-0000-000000000105'),
  ('e2400000-0000-4000-8000-000000000311', 'd0000000-0000-0000-0000-000000001424', 'd0000000-0000-0000-0000-000000001009')
) AS v(id, step, risk)
JOIN process_step s ON s.id = v.step::uuid
JOIN risk r ON r.id = v.risk::uuid AND r.org_id = s.org_id
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Process to control.
-- -----------------------------------------------------------------------------
INSERT INTO process_control (id, org_id, process_id, control_id, control_context, created_by)
SELECT v.id::uuid, p.org_id, p.id, c.id, v.ctx,
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
FROM (VALUES
  ('e2400000-0000-4000-8000-000000000401', 'd0000000-0000-0000-0000-000000000c01', 'd0000000-0000-0000-0000-000000000205', 'Der Prozess ist die Umsetzung dieser Kontrolle.'),
  ('e2400000-0000-4000-8000-000000000402', 'd0000000-0000-0000-0000-000000000c01', 'd0000000-0000-0000-0000-000000000203', 'Wiederherstellung aus der Sicherung.'),
  ('e2400000-0000-4000-8000-000000000403', 'd0000000-0000-0000-0000-000000000c01', 'd0000000-0000-0000-0000-000000001105', 'Meldewege nach NIS2, noch im Aufbau.'),
  ('e2400000-0000-4000-8000-000000000404', 'd0000000-0000-0000-0000-000000000c02', 'd0000000-0000-0000-0000-000000001101', 'Patches als Standard-Change.'),
  ('e2400000-0000-4000-8000-000000000405', 'd0000000-0000-0000-0000-000000000c02', 'd0000000-0000-0000-0000-000000000204', NULL),
  ('e2400000-0000-4000-8000-000000000406', 'd0000000-0000-0000-0000-000000000c03', 'd0000000-0000-0000-0000-000000000208', 'Sicherheitsanforderungen gehen in den Vertrag ein.'),
  ('e2400000-0000-4000-8000-000000000407', 'd0000000-0000-0000-0000-000000000c03', 'd0000000-0000-0000-0000-000000001109', 'Fragebogen und Nachweise vor der Freigabe.'),
  ('e2400000-0000-4000-8000-000000000408', 'd0000000-0000-0000-0000-000000001401', 'd0000000-0000-0000-0000-000000000201', 'Die Leitlinie wird in der Managementbewertung bestaetigt.'),
  ('e2400000-0000-4000-8000-000000000409', 'd0000000-0000-0000-0000-000000001402', 'd0000000-0000-0000-0000-000000001110', NULL),
  ('e2400000-0000-4000-8000-000000000410', 'd0000000-0000-0000-0000-000000001403', 'd0000000-0000-0000-0000-000000000202', 'Rollen im Auftragssystem.'),
  ('e2400000-0000-4000-8000-000000000411', 'd0000000-0000-0000-0000-000000001406', 'd0000000-0000-0000-0000-000000001106', 'Die Sortieranlage haengt im getrennten OT-Netz.')
) AS v(id, proc, ctl, ctx)
JOIN process p ON p.id = v.proc::uuid
JOIN control c ON c.id = v.ctl::uuid AND c.org_id = p.org_id
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Process step to control: the step in which the control is performed.
-- -----------------------------------------------------------------------------
INSERT INTO process_step_control (id, org_id, process_step_id, control_id, control_context, created_by)
SELECT v.id::uuid, s.org_id, s.id, c.id, v.ctx,
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
FROM (VALUES
  ('e2400000-0000-4000-8000-000000000501', 'd0000000-0000-0000-0000-000000000c21', 'd0000000-0000-0000-0000-000000000205', 'Einstufung nach Schweregrad.'),
  ('e2400000-0000-4000-8000-000000000502', 'd0000000-0000-0000-0000-000000000c22', 'd0000000-0000-0000-0000-000000001106', 'Betroffene Segmente isolieren.'),
  ('e2400000-0000-4000-8000-000000000503', 'd0000000-0000-0000-0000-000000000c23', 'd0000000-0000-0000-0000-000000000203', 'Rueckspielen aus der letzten sauberen Sicherung.'),
  ('e2400000-0000-4000-8000-000000000504', 'd0000000-0000-0000-0000-000000000c24', 'd0000000-0000-0000-0000-000000001103', 'Erkenntnisse fliessen in die naechste Schulung.'),
  ('e2400000-0000-4000-8000-000000000505', 'd0000000-0000-0000-0000-000000000c32', 'd0000000-0000-0000-0000-000000000204', NULL),
  ('e2400000-0000-4000-8000-000000000506', 'd0000000-0000-0000-0000-000000000c33', 'd0000000-0000-0000-0000-000000000201', 'Freigabe nach Leitlinie.'),
  ('e2400000-0000-4000-8000-000000000507', 'd0000000-0000-0000-0000-000000000c34', 'd0000000-0000-0000-0000-000000001101', NULL),
  ('e2400000-0000-4000-8000-000000000508', 'd0000000-0000-0000-0000-000000000c41', 'd0000000-0000-0000-0000-000000001109', 'Fragebogen und Zertifikate pruefen.'),
  ('e2400000-0000-4000-8000-000000000509', 'd0000000-0000-0000-0000-000000000c42', 'd0000000-0000-0000-0000-000000000208', NULL),
  ('e2400000-0000-4000-8000-000000000510', 'd0000000-0000-0000-0000-000000000c44', 'd0000000-0000-0000-0000-000000000202', 'Zugaenge erst nach Freigabe.')
) AS v(id, step, ctl, ctx)
JOIN process_step s ON s.id = v.step::uuid
JOIN control c ON c.id = v.ctl::uuid AND c.org_id = s.org_id
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Process to document.
-- -----------------------------------------------------------------------------
INSERT INTO process_document (id, org_id, process_id, document_id, document_type, link_context, created_by)
SELECT v.id::uuid, p.org_id, p.id, d.id, v.dtype, v.ctx,
       'a7b8c9d0-e1f2-3456-0123-789abcdef012'
FROM (VALUES
  ('e2400000-0000-4000-8000-000000000601', 'd0000000-0000-0000-0000-000000000c01', 'd0000000-0000-0000-0000-000000000b04', 'procedure', 'Verbindliche Ablaufbeschreibung.'),
  ('e2400000-0000-4000-8000-000000000602', 'd0000000-0000-0000-0000-000000000c01', 'd0000000-0000-0000-0000-000000000b01', 'policy',    NULL),
  ('e2400000-0000-4000-8000-000000000603', 'd0000000-0000-0000-0000-000000000c02', 'd0000000-0000-0000-0000-000000000b01', 'policy',    NULL),
  ('e2400000-0000-4000-8000-000000000604', 'd0000000-0000-0000-0000-000000000c03', 'd0000000-0000-0000-0000-000000000b07', 'form',      'Wird je Lieferant ausgefuellt.'),
  ('e2400000-0000-4000-8000-000000000605', 'd0000000-0000-0000-0000-000000000c03', 'd0000000-0000-0000-0000-000000000b02', 'policy',    'Regeln fuer Lieferantenzugaenge.'),
  ('e2400000-0000-4000-8000-000000000606', 'd0000000-0000-0000-0000-000000001401', 'd0000000-0000-0000-0000-000000000b01', 'policy',    'Wird jaehrlich bestaetigt.'),
  ('e2400000-0000-4000-8000-000000000607', 'd0000000-0000-0000-0000-000000001401', 'd0000000-0000-0000-0000-000000000b08', 'policy',    'Zur Freigabe in der naechsten Bewertung.'),
  ('e2400000-0000-4000-8000-000000000608', 'd0000000-0000-0000-0000-000000001402', 'd0000000-0000-0000-0000-000000000b05', 'procedure', NULL),
  ('e2400000-0000-4000-8000-000000000609', 'd0000000-0000-0000-0000-000000001404', 'd0000000-0000-0000-0000-000000000b06', 'form',      'Bei neuen Auswertungen von Reklamationsdaten.')
) AS v(id, proc, doc, dtype, ctx)
JOIN process p ON p.id = v.proc::uuid
JOIN document d ON d.id = v.doc::uuid AND d.org_id = p.org_id
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Process and process step to asset.
-- -----------------------------------------------------------------------------
INSERT INTO process_asset (id, org_id, process_id, asset_id, created_by)
SELECT v.id::uuid, p.org_id, p.id, a.id, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
FROM (VALUES
  ('e2400000-0000-4000-8000-000000000701', 'd0000000-0000-0000-0000-000000000c01', 'd0000000-0000-0000-0000-000000000401'),
  ('e2400000-0000-4000-8000-000000000702', 'd0000000-0000-0000-0000-000000000c01', 'd0000000-0000-0000-0000-000000000407'),
  ('e2400000-0000-4000-8000-000000000703', 'd0000000-0000-0000-0000-000000000c01', 'd0000000-0000-0000-0000-000000000408'),
  ('e2400000-0000-4000-8000-000000000704', 'd0000000-0000-0000-0000-000000000c02', 'd0000000-0000-0000-0000-000000000405'),
  ('e2400000-0000-4000-8000-000000000705', 'd0000000-0000-0000-0000-000000000c02', 'd0000000-0000-0000-0000-000000000406'),
  ('e2400000-0000-4000-8000-000000000706', 'd0000000-0000-0000-0000-000000000c03', 'd0000000-0000-0000-0000-000000000402'),
  ('e2400000-0000-4000-8000-000000000707', 'd0000000-0000-0000-0000-000000001403', 'd0000000-0000-0000-0000-000000000402'),
  ('e2400000-0000-4000-8000-000000000708', 'd0000000-0000-0000-0000-000000001403', 'd0000000-0000-0000-0000-000000000403'),
  ('e2400000-0000-4000-8000-000000000709', 'd0000000-0000-0000-0000-000000001404', 'd0000000-0000-0000-0000-000000000403'),
  ('e2400000-0000-4000-8000-000000000710', 'd0000000-0000-0000-0000-000000001405', 'd0000000-0000-0000-0000-000000000402'),
  ('e2400000-0000-4000-8000-000000000711', 'd0000000-0000-0000-0000-000000001405', 'd0000000-0000-0000-0000-000000000409'),
  ('e2400000-0000-4000-8000-000000000712', 'd0000000-0000-0000-0000-000000001406', 'd0000000-0000-0000-0000-000000000402')
) AS v(id, proc, asset)
JOIN process p ON p.id = v.proc::uuid
JOIN asset a ON a.id = v.asset::uuid AND a.org_id = p.org_id
ON CONFLICT (id) DO NOTHING;

INSERT INTO process_step_asset (id, org_id, process_step_id, asset_id, created_by)
SELECT v.id::uuid, s.org_id, s.id, a.id, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
FROM (VALUES
  ('e2400000-0000-4000-8000-000000000801', 'd0000000-0000-0000-0000-000000000c21', 'd0000000-0000-0000-0000-000000000407'),
  ('e2400000-0000-4000-8000-000000000802', 'd0000000-0000-0000-0000-000000000c21', 'd0000000-0000-0000-0000-000000000408'),
  ('e2400000-0000-4000-8000-000000000803', 'd0000000-0000-0000-0000-000000000c23', 'd0000000-0000-0000-0000-00000000040a'),
  ('e2400000-0000-4000-8000-000000000804', 'd0000000-0000-0000-0000-000000000c23', 'd0000000-0000-0000-0000-000000000406'),
  ('e2400000-0000-4000-8000-000000000805', 'd0000000-0000-0000-0000-000000000c34', 'd0000000-0000-0000-0000-000000000405'),
  ('e2400000-0000-4000-8000-000000000806', 'd0000000-0000-0000-0000-000000001421', 'd0000000-0000-0000-0000-000000000403'),
  ('e2400000-0000-4000-8000-000000000807', 'd0000000-0000-0000-0000-000000001423', 'd0000000-0000-0000-0000-000000000402'),
  ('e2400000-0000-4000-8000-000000000808', 'd0000000-0000-0000-0000-000000001424', 'd0000000-0000-0000-0000-000000000409')
) AS v(id, step, asset)
JOIN process_step s ON s.id = v.step::uuid
JOIN asset a ON a.id = v.asset::uuid AND a.org_id = s.org_id
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Review schedules, one per process (UNIQUE (process_id)). The bare
-- ON CONFLICT also covers a schedule somebody already set up by hand.
-- -----------------------------------------------------------------------------
INSERT INTO process_review_schedule
  (id, org_id, process_id, review_interval_months, next_review_date,
   last_reminder_sent_at, assigned_reviewer_id, is_active, created_by)
SELECT v.id::uuid, p.org_id, p.id, v.months, v.next::date,
       v.reminded::timestamptz, p.process_owner_id, true,
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
FROM (VALUES
  -- overdue
  ('e2400000-0000-4000-8000-000000000901', 'd0000000-0000-0000-0000-000000000c01', 12, '2026-09-30', '2026-09-16 08:00:00+00'),
  ('e2400000-0000-4000-8000-000000000902', 'd0000000-0000-0000-0000-000000001405', 12, '2026-10-01', '2026-09-17 08:00:00+00'),
  -- due this month
  ('e2400000-0000-4000-8000-000000000903', 'd0000000-0000-0000-0000-000000000c02',  6, '2026-10-31', '2026-10-17 08:00:00+00'),
  -- later
  ('e2400000-0000-4000-8000-000000000904', 'd0000000-0000-0000-0000-000000000c03', 12, '2027-01-15', NULL),
  ('e2400000-0000-4000-8000-000000000905', 'd0000000-0000-0000-0000-000000001401', 12, '2027-03-31', NULL),
  ('e2400000-0000-4000-8000-000000000906', 'd0000000-0000-0000-0000-000000001402', 12, '2027-02-28', NULL),
  ('e2400000-0000-4000-8000-000000000907', 'd0000000-0000-0000-0000-000000001403', 24, '2027-06-30', NULL),
  ('e2400000-0000-4000-8000-000000000908', 'd0000000-0000-0000-0000-000000001404', 24, '2027-09-30', NULL),
  ('e2400000-0000-4000-8000-000000000909', 'd0000000-0000-0000-0000-000000001406', 12, '2026-12-15', NULL)
) AS v(id, proc, months, next, reminded)
JOIN process p ON p.id = v.proc::uuid
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Review comments on the process that is in review, and on the change
-- process: an open thread with a reply and a mention, a resolved remark, and
-- a step-level comment.
-- -----------------------------------------------------------------------------
INSERT INTO process_comment
  (id, org_id, process_id, entity_type, entity_id, content, is_resolved,
   resolved_at, resolved_by, parent_comment_id, mentioned_user_ids,
   created_at, updated_at, created_by)
SELECT v.id::uuid, p.org_id, p.id, v.etype, v.eid::uuid, v.content, v.resolved,
       v.resolved_at::timestamptz, v.resolved_by::uuid, v.parent::uuid,
       v.mentions::text[], v.at::timestamptz, v.at::timestamptz, v.author::uuid
FROM (VALUES
  ('e2400000-0000-4000-8000-000000001001', 'd0000000-0000-0000-0000-000000000c03', 'process', 'd0000000-0000-0000-0000-000000000c03',
   'Die Sorgfaltspruefung sollte vor der Risikobewertung abgeschlossen sein. Bitte die Reihenfolge im Diagramm pruefen.',
   false, NULL, NULL, NULL, '{e1f2a3b4-c5d6-7890-4567-bcdef0123456}', '2026-10-12 09:14:00+00', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01'),
  ('e2400000-0000-4000-8000-000000001002', 'd0000000-0000-0000-0000-000000000c03', 'process', 'd0000000-0000-0000-0000-000000000c03',
   'Ist so gewollt: die Risikobewertung nutzt die Ergebnisse der Sorgfaltspruefung. Ich ergaenze das in der Schrittbeschreibung.',
   false, NULL, NULL, 'e2400000-0000-4000-8000-000000001001', '{}', '2026-10-12 11:02:00+00', 'e1f2a3b4-c5d6-7890-4567-bcdef0123456'),
  ('e2400000-0000-4000-8000-000000001003', 'd0000000-0000-0000-0000-000000000c03', 'process_step', 'd0000000-0000-0000-0000-000000000c43',
   'Fuer Auftragsverarbeiter fehlt hier der Verweis auf den AV-Vertrag nach Art. 28 DSGVO.',
   false, NULL, NULL, NULL, '{d0e1f2a3-b4c5-6789-3456-abcdef012345}', '2026-10-13 14:30:00+00', 'd4e5f6a7-b8c9-0123-def0-456789abcdef'),
  ('e2400000-0000-4000-8000-000000001004', 'd0000000-0000-0000-0000-000000000c02', 'process_step', 'd0000000-0000-0000-0000-000000000c33',
   'Notfall-Changes umgehen das CAB. Der Pfad fuer die nachtraegliche Freigabe fehlt.',
   true, '2026-08-22 10:00:00+00', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', NULL, '{}', '2026-08-19 16:45:00+00', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123')
) AS v(id, proc, etype, eid, content, resolved, resolved_at, resolved_by, parent, mentions, at, author)
JOIN process p ON p.id = v.proc::uuid
ON CONFLICT (id) DO NOTHING;
