-- =============================================================================
-- ARCTOS demo data seed 47 -- bow-tie analyses (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   bowtie_element   causes, barriers and consequences of a risk
--   bowtie_path      cause -> consequence through barriers
--
-- Rows as PUT /api/v1/erm/bowtie/[riskId] writes them (after OP-363):
--
--   * Two risks of the demo register: the ransomware risk and the cloud
--     provider outage.
--   * Every barrier names a demo control. Its effectiveness matches the
--     control's open findings: PAM, patch management and awareness training
--     each have an open finding (rollout incomplete, patch SLA exceeded,
--     participation below target) and are `degraded`; the others are
--     `effective`.
--   * Each path leads from a cause to a consequence of the same risk and
--     lists the barriers on that path; likelihood and impact (1..5) on
--     causes and consequences only, as the editor captures them.
--
-- Depends on: seed_demo_00 (tenant), seed_demo_data (risks, controls).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e4700000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'e1f2a3b4-c5d6-7890-4567-bcdef0123456', true);
SELECT set_config('app.current_user_email', 'demo.risk@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Peter Zimmermann', true);

-- -- elements -----------------------------------------------------------------

INSERT INTO bowtie_element (id, org_id, risk_id, type, title, description, control_id,
                            effectiveness, likelihood, impact, sort_order, created_at)
SELECT v.id::uuid, r.org_id, r.id, v.type::bowtie_element_type, v.title, v.descr,
       c.id, v.eff, v.lik, v.imp, v.sort, timestamptz '2026-09-22 10:00:00+00'
FROM (VALUES
  -- Ransomware-Angriff auf kritische Systeme
  ('e4700000-0000-4000-8000-000000000101', 'd0000000-0000-0000-0000-000000000101', 'cause',
   'Phishing-Mail mit Schadcode', 'Gezielte Mails an Buchhaltung und Einkauf mit präparierten Rechnungsanhängen.',
   NULL, NULL, 4, NULL, 1),
  ('e4700000-0000-4000-8000-000000000102', 'd0000000-0000-0000-0000-000000000101', 'cause',
   'Ausnutzung einer ungepatchten Schwachstelle', 'Öffentlich erreichbare Systeme mit bekannten, nicht behobenen Schwachstellen.',
   NULL, NULL, 3, NULL, 2),
  ('e4700000-0000-4000-8000-000000000103', 'd0000000-0000-0000-0000-000000000101', 'cause',
   'Kompromittiertes Administratorkonto', 'Wiederverwendete oder abgegriffene Zugangsdaten eines privilegierten Kontos.',
   NULL, NULL, 2, NULL, 3),
  ('e4700000-0000-4000-8000-000000000111', 'd0000000-0000-0000-0000-000000000101', 'barrier',
   'Security Awareness Training', 'Teilnahmequote unter Zielwert, siehe offene Feststellung.',
   'd0000000-0000-0000-0000-000000001103', 'degraded', NULL, NULL, 11),
  ('e4700000-0000-4000-8000-000000000112', 'd0000000-0000-0000-0000-000000000101', 'barrier',
   'Automatisiertes Patch-Management', 'Patch-SLA von 72 h wird regelmäßig überschritten.',
   'd0000000-0000-0000-0000-000000001101', 'degraded', NULL, NULL, 12),
  ('e4700000-0000-4000-8000-000000000113', 'd0000000-0000-0000-0000-000000000101', 'barrier',
   'Privileged Access Management', 'Noch nicht für alle Administratorkonten ausgerollt.',
   'd0000000-0000-0000-0000-000000001102', 'degraded', NULL, NULL, 13),
  ('e4700000-0000-4000-8000-000000000114', 'd0000000-0000-0000-0000-000000000101', 'barrier',
   'Datensicherung und Wiederherstellung', 'Unveränderliche Offline-Sicherung, Wiederherstellung quartalsweise getestet.',
   'd0000000-0000-0000-0000-000000000203', 'effective', NULL, NULL, 14),
  ('e4700000-0000-4000-8000-000000000115', 'd0000000-0000-0000-0000-000000000101', 'barrier',
   'OT/IT-Netzwerksegmentierung', 'Begrenzt die Ausbreitung auf die Produktionssteuerung.',
   'd0000000-0000-0000-0000-000000001106', 'effective', NULL, NULL, 15),
  ('e4700000-0000-4000-8000-000000000116', 'd0000000-0000-0000-0000-000000000101', 'barrier',
   'NIS2-Incident-Response-Prozess', 'Meldung an die Behörde binnen 24 h, Wiederanlauf nach Notfallhandbuch.',
   'd0000000-0000-0000-0000-000000001105', 'effective', NULL, NULL, 16),
  ('e4700000-0000-4000-8000-000000000121', 'd0000000-0000-0000-0000-000000000101', 'consequence',
   'Produktionsstillstand', 'Ausfall der Fertigungssteuerung über mehrere Tage.',
   NULL, NULL, NULL, 5, 21),
  ('e4700000-0000-4000-8000-000000000122', 'd0000000-0000-0000-0000-000000000101', 'consequence',
   'Verlust oder Abfluss von Kundendaten', 'Doppelte Erpressung durch Veröffentlichung abgeflossener Daten.',
   NULL, NULL, NULL, 4, 22),
  ('e4700000-0000-4000-8000-000000000123', 'd0000000-0000-0000-0000-000000000101', 'consequence',
   'Melde- und Bußgeldverfahren', 'Meldepflichten nach NIS2 und DSGVO, mögliche Bußgelder.',
   NULL, NULL, NULL, 3, 23),
  -- Ausfall des primären Cloud-Providers
  ('e4700000-0000-4000-8000-000000000201', 'd0000000-0000-0000-0000-000000000105', 'cause',
   'Großflächiger Ausfall beim Anbieter', 'Ausfall einer ganzen Region des Cloud-Anbieters.',
   NULL, NULL, 2, NULL, 1),
  ('e4700000-0000-4000-8000-000000000202', 'd0000000-0000-0000-0000-000000000105', 'cause',
   'Kündigung oder Insolvenz des Anbieters', 'Vertragsende ohne ausreichende Übergangsfrist.',
   NULL, NULL, 1, NULL, 2),
  ('e4700000-0000-4000-8000-000000000211', 'd0000000-0000-0000-0000-000000000105', 'barrier',
   'Multi-Cloud Exit-Strategie', 'Dokumentierter Wechsel zum Zweitanbieter, zuletzt im Juni geübt.',
   'd0000000-0000-0000-0000-000000001107', 'effective', NULL, NULL, 11),
  ('e4700000-0000-4000-8000-000000000212', 'd0000000-0000-0000-0000-000000000105', 'barrier',
   'Lieferanten-Sicherheitsmanagement', 'Jährliche Bewertung des Anbieters, vertragliche Ausstiegsklauseln.',
   'd0000000-0000-0000-0000-000000000208', 'effective', NULL, NULL, 12),
  ('e4700000-0000-4000-8000-000000000213', 'd0000000-0000-0000-0000-000000000105', 'barrier',
   'Datensicherung und Wiederherstellung', 'Tägliche Sicherung außerhalb des Anbieters.',
   'd0000000-0000-0000-0000-000000000203', 'effective', NULL, NULL, 13),
  ('e4700000-0000-4000-8000-000000000221', 'd0000000-0000-0000-0000-000000000105', 'consequence',
   'Ausfall des Kundenportals', 'Kunden können weder bestellen noch Lieferstatus abrufen.',
   NULL, NULL, NULL, 4, 21),
  ('e4700000-0000-4000-8000-000000000222', 'd0000000-0000-0000-0000-000000000105', 'consequence',
   'Verletzung zugesagter Service-Level', 'Vertragsstrafen gegenüber Großkunden.',
   NULL, NULL, NULL, 3, 22)
) AS v(id, risk_id, type, title, descr, control_id, eff, lik, imp, sort)
JOIN risk r ON r.id = v.risk_id::uuid AND r.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
LEFT JOIN control c ON c.id = v.control_id::uuid AND c.org_id = r.org_id
ON CONFLICT (id) DO NOTHING;

-- -- paths --------------------------------------------------------------------

INSERT INTO bowtie_path (id, risk_id, source_element_id, target_element_id, barrier_ids,
                         sort_order)
SELECT v.id::uuid, s.risk_id, s.id, t.id, v.barriers::jsonb, v.sort
FROM (VALUES
  ('e4700000-0000-4000-8000-000000000301', 'e4700000-0000-4000-8000-000000000101', 'e4700000-0000-4000-8000-000000000121',
   '["e4700000-0000-4000-8000-000000000111", "e4700000-0000-4000-8000-000000000115", "e4700000-0000-4000-8000-000000000114"]', 1),
  ('e4700000-0000-4000-8000-000000000302', 'e4700000-0000-4000-8000-000000000101', 'e4700000-0000-4000-8000-000000000122',
   '["e4700000-0000-4000-8000-000000000111", "e4700000-0000-4000-8000-000000000116"]', 2),
  ('e4700000-0000-4000-8000-000000000303', 'e4700000-0000-4000-8000-000000000102', 'e4700000-0000-4000-8000-000000000121',
   '["e4700000-0000-4000-8000-000000000112", "e4700000-0000-4000-8000-000000000115", "e4700000-0000-4000-8000-000000000114"]', 3),
  ('e4700000-0000-4000-8000-000000000304', 'e4700000-0000-4000-8000-000000000103', 'e4700000-0000-4000-8000-000000000122',
   '["e4700000-0000-4000-8000-000000000113", "e4700000-0000-4000-8000-000000000116"]', 4),
  ('e4700000-0000-4000-8000-000000000305', 'e4700000-0000-4000-8000-000000000103', 'e4700000-0000-4000-8000-000000000123',
   '["e4700000-0000-4000-8000-000000000113", "e4700000-0000-4000-8000-000000000116"]', 5),
  ('e4700000-0000-4000-8000-000000000306', 'e4700000-0000-4000-8000-000000000201', 'e4700000-0000-4000-8000-000000000221',
   '["e4700000-0000-4000-8000-000000000211", "e4700000-0000-4000-8000-000000000213"]', 1),
  ('e4700000-0000-4000-8000-000000000307', 'e4700000-0000-4000-8000-000000000201', 'e4700000-0000-4000-8000-000000000222',
   '["e4700000-0000-4000-8000-000000000211"]', 2),
  ('e4700000-0000-4000-8000-000000000308', 'e4700000-0000-4000-8000-000000000202', 'e4700000-0000-4000-8000-000000000221',
   '["e4700000-0000-4000-8000-000000000212", "e4700000-0000-4000-8000-000000000211"]', 3)
) AS v(id, source_id, target_id, barriers, sort)
JOIN bowtie_element s ON s.id = v.source_id::uuid AND s.type = 'cause'
JOIN bowtie_element t ON t.id = v.target_id::uuid AND t.type = 'consequence' AND t.risk_id = s.risk_id
ON CONFLICT (id) DO NOTHING;
