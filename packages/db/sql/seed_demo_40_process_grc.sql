-- =============================================================================
-- ARCTOS demo data seed 40 -- processes, GRC layer: step BIA, sign-off chain,
-- KPI definitions, framework mappings, RoPA profiles (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   process_step_bia            step-level BIA, BCM overlay of the diagram
--   process_sign_off            process sign-off chain, publication gate
--   process_kpi_definition      process KPIs
--   process_framework_mapping   compliance tab, coverage, publication gate
--   process_ropa_profile        RoPA view of a process, DPMS dashboard
--
-- Every row as its writing route writes it, and no further:
--
--   * PUT /processes/[id]/step-bia/[stepId]: one row per step; impact
--     categories keep their default -- no path writes them.
--   * POST /processes/[id]/sign-off: version = the current version; payload
--     hash over the route's sorted payload, chain hash =
--     sha256(previous || payload), so GET's chain check passes. No IP address
--     or user agent.
--   * POST /bpm/kpis: active by default; no step or sequence-flow anchor --
--     no path writes them.
--   * POST /processes/[id]/coverage: the catalogue entry resolved by catalogue
--     and code as the route resolves it; no step anchor -- no path writes it.
--   * PUT /processes/[id]/ropa-profile: requires_dpia derived like the route
--     (special categories or a third-country transfer); neither profile
--     triggers one.
--
-- Values follow the BIA of seed_demo_05 (incident response: MTPD 72 h, RTO
-- 4 h, RPO 1 h at process level) and the RoPA entries of seed_demo_02.
--
-- NOT seeded here: process_step_raci and process_lane. Both build on the
-- system roles, which a fresh organisation has only since migration 0498
-- (OP-355), and lanes come from BPMN lanes that no demo diagram has yet.
--
-- Depends on: seed_demo_00, 02 (RoPA), 05 (BIA), 09 and 14 (processes,
-- versions, steps), the ISO 27001 Annex A, NIS2 and GDPR catalogues. Rows
-- whose parent is missing are skipped.
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e4000000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01', true);
SELECT set_config('app.current_user_email', 'demo.contracts@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Michael Hoffmann', true);

-- -----------------------------------------------------------------------------
-- Step-level BIA of the incident response process, inside the process-level
-- targets of BIA 2026 Q1.
-- -----------------------------------------------------------------------------
INSERT INTO process_step_bia (id, org_id, process_step_id, criticality, mtpd_minutes, rto_minutes,
                              rpo_minutes, workaround, workaround_max_duration_minutes,
                              bia_assessment_id, created_by, updated_by)
SELECT v.id::uuid, s.org_id, s.id, v.crit, v.mtpd, v.rto, v.rpo, v.workaround, v.wmax,
       (SELECT b.id FROM bia_assessment b WHERE b.id = 'd0000000-0000-0000-0000-000000000801'),
       'f6a7b8c9-d0e1-2345-f012-6789abcdef01', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01'
FROM (VALUES
  ('e4000000-0000-4000-8000-000000000101', 'd0000000-0000-0000-0000-000000000C21', 'very_high', 240, 30, 15,
   'Triage per Telefonkette und Papiervorlage, solange das Ticketsystem fehlt.', 480),
  ('e4000000-0000-4000-8000-000000000102', 'd0000000-0000-0000-0000-000000000C22', 'very_high', 480, 120, 60,
   'Netzsegmente manuell an der Firewall trennen.', 240),
  ('e4000000-0000-4000-8000-000000000103', 'd0000000-0000-0000-0000-000000000C23', 'high', 4320, 240, 60,
   NULL, NULL),
  ('e4000000-0000-4000-8000-000000000104', 'd0000000-0000-0000-0000-000000000C24', 'medium', 20160, 4320, NULL,
   NULL, NULL)
) AS v(id, step, crit, mtpd, rto, rpo, workaround, wmax)
JOIN process_step s ON s.id = v.step::uuid
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Sign-off chains: the published incident response process (review,
-- approval by the process owner, publication) and the approved change
-- management process (review, approval).
-- -----------------------------------------------------------------------------
DO $chain$
DECLARE
  r record;
  prev text;
  cur text;
  last_process uuid := NULL;
BEGIN
  FOR r IN
    SELECT v.ord, v.id::uuid AS id, p.org_id, p.id AS process_id, pv.id AS version_id,
           v.signer::uuid AS signer, v.role, v.stype, v.comments, v.at::timestamptz AS signed_at,
           encode(sha256(convert_to(
             '{"comments":' || coalesce(to_json(v.comments::text)::text, 'null') ||
             ',"processId":' || to_json(p.id::text)::text ||
             ',"processName":' || to_json(p.name::text)::text ||
             ',"processVersionId":' || to_json(pv.id::text)::text ||
             ',"signedAt":' || to_json(to_char(v.at::timestamptz AT TIME ZONE 'UTC',
                                               'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))::text ||
             ',"signerId":' || to_json(v.signer::text)::text ||
             ',"signerRole":' || to_json(v.role::text)::text ||
             ',"signoffType":' || to_json(v.stype::text)::text ||
             ',"statusAtSign":' || to_json(p.status::text)::text || '}', 'UTF8')), 'hex') AS payload_hash
    FROM (VALUES
      (1, 'e4000000-0000-4000-8000-000000000201', 'd0000000-0000-0000-0000-000000000C01',
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'risk_manager', 'review',
       'Fachlich geprueft; Meldefristen nach NIS2 eingearbeitet.', '2026-01-12 10:00:00+00'),
      (2, 'e4000000-0000-4000-8000-000000000202', 'd0000000-0000-0000-0000-000000000C01',
       'f6a7b8c9-d0e1-2345-f012-6789abcdef01', 'process_owner', 'approval',
       'Freigegeben.', '2026-01-14 15:30:00+00'),
      (3, 'e4000000-0000-4000-8000-000000000203', 'd0000000-0000-0000-0000-000000000C01',
       'f22a4bc0-0147-4c0d-a02f-98cf65f1e768', 'admin', 'publish',
       NULL, '2026-01-15 08:00:00+00'),
      (4, 'e4000000-0000-4000-8000-000000000211', 'd0000000-0000-0000-0000-000000000C02',
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'risk_manager', 'review',
       'Notfall-Changes muessen nachtraeglich vom CAB bestaetigt werden.', '2026-02-03 09:00:00+00'),
      (5, 'e4000000-0000-4000-8000-000000000212', 'd0000000-0000-0000-0000-000000000C02',
       'f6a7b8c9-d0e1-2345-f012-6789abcdef01', 'process_owner', 'approval',
       'Freigegeben nach Ueberarbeitung.', '2026-02-05 11:45:00+00')
    ) AS v(ord, id, process, signer, role, stype, comments, at)
    JOIN process p ON p.id = v.process::uuid
    JOIN process_version pv ON pv.process_id = p.id AND pv.is_current
    WHERE NOT EXISTS (SELECT 1 FROM process_sign_off o WHERE o.process_id = p.id)
    ORDER BY v.ord
  LOOP
    IF last_process IS DISTINCT FROM r.process_id THEN
      prev := NULL;
      last_process := r.process_id;
    END IF;
    cur := encode(sha256(convert_to(coalesce(prev, '') || r.payload_hash, 'UTF8')), 'hex');
    INSERT INTO process_sign_off (id, org_id, process_id, process_version_id, signer_id, signer_role,
                                  signoff_type, comments, payload_hash, previous_chain_hash,
                                  chain_hash, signed_at)
    VALUES (r.id, r.org_id, r.process_id, r.version_id, r.signer, r.role, r.stype, r.comments,
            r.payload_hash, prev, cur, r.signed_at);
    prev := cur;
  END LOOP;
END
$chain$;

-- -----------------------------------------------------------------------------
-- KPI definitions.
-- -----------------------------------------------------------------------------
INSERT INTO process_kpi_definition (id, org_id, process_id, name, metric_type, unit, target_value,
                                    threshold_green, threshold_yellow, measurement_period,
                                    data_source, owner_id)
SELECT v.id::uuid, p.org_id, p.id, v.name, v.mtype, v.unit, v.target, v.green, v.yellow,
       v.period, v.source, v.owner::uuid
FROM (VALUES
  ('e4000000-0000-4000-8000-000000000301', 'd0000000-0000-0000-0000-000000000C01',
   'Zeit bis zur Eindaemmung (Severity 1)', 'cycle_time', 'Stunden', 4, 4, 8, 'monthly', 'manual',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e4000000-0000-4000-8000-000000000302', 'd0000000-0000-0000-0000-000000000C01',
   'Fristgerechte Fruehwarnungen nach NIS2', 'compliance_rate', 'Prozent', 100, 100, 90, 'quarterly',
   'manual', '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e4000000-0000-4000-8000-000000000303', 'd0000000-0000-0000-0000-000000000C02',
   'Anteil fehlgeschlagener Changes', 'error_rate', 'Prozent', 5, 5, 10, 'monthly', 'manual',
   'f6a7b8c9-d0e1-2345-f012-6789abcdef01'),
  ('e4000000-0000-4000-8000-000000000304', 'd0000000-0000-0000-0000-000000001403',
   'Durchlaufzeit Auftrag bis Auslieferung', 'cycle_time', 'Tage', 2, 2, 3, 'weekly', 'manual',
   'f6a7b8c9-d0e1-2345-f012-6789abcdef01')
) AS v(id, process, name, mtype, unit, target, green, yellow, period, source, owner)
JOIN process p ON p.id = v.process::uuid
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Framework mappings, resolved against the catalogues like the route does.
-- -----------------------------------------------------------------------------
INSERT INTO process_framework_mapping (id, org_id, process_id, catalog_entry_id, catalog_id,
                                       framework_code, entry_code, entry_title, mapping_strength,
                                       rationale, created_by)
SELECT v.id::uuid, p.org_id, p.id, e.id, e.catalog_id, v.fw, e.code,
       coalesce(e.name_de, e.name), v.strength, v.rationale, 'f6a7b8c9-d0e1-2345-f012-6789abcdef01'
FROM (VALUES
  ('e4000000-0000-4000-8000-000000000401', 'd0000000-0000-0000-0000-000000000C01',
   'c0000000-0000-0000-0000-270010000006', 'iso-27001', 'A.5.24', 'covers',
   'Der Prozess legt Rollen, Verfahren und Kommunikation fuer Sicherheitsvorfaelle fest.'),
  ('e4000000-0000-4000-8000-000000000402', 'd0000000-0000-0000-0000-000000000C01',
   'c0000000-0000-0000-0000-270010000006', 'iso-27001', 'A.5.26', 'covers',
   'Eindaemmung, Beseitigung und Wiederherstellung sind eigene Schritte.'),
  ('e4000000-0000-4000-8000-000000000403', 'd0000000-0000-0000-0000-000000000C01',
   'c0000000-0000-0000-0000-270010000006', 'iso-27001', 'A.5.27', 'partial',
   'Lessons Learned werden erfasst; die Rueckfuehrung in die Risikobewertung ist noch manuell.'),
  ('e4000000-0000-4000-8000-000000000404', 'd0000000-0000-0000-0000-000000000C01',
   'c0000000-0000-0000-0000-415200000002', 'nis2', 'Art.21.2b', 'covers',
   'Bewaeltigung von Sicherheitsvorfaellen als Massnahme nach Art. 21.'),
  ('e4000000-0000-4000-8000-000000000411', 'd0000000-0000-0000-0000-000000000C02',
   'c0000000-0000-0000-0000-270010000006', 'iso-27001', 'A.8.32', 'covers',
   'Bewertung, Freigabe durch das CAB und Validierung jeder Aenderung.'),
  ('e4000000-0000-4000-8000-000000000421', 'd0000000-0000-0000-0000-000000000C03',
   'c0000000-0000-0000-0000-270010000006', 'iso-27001', 'A.5.19', 'covers',
   'Sorgfaltspruefung und Risikobewertung vor jeder neuen Lieferantenbeziehung.'),
  ('e4000000-0000-4000-8000-000000000422', 'd0000000-0000-0000-0000-000000000C03',
   'c0000000-0000-0000-0000-415200000002', 'nis2', 'Art.21.2d', 'partial',
   'Sicherheit der Lieferkette; laufende Ueberwachung bestehender Lieferanten ist nicht Teil dieses Prozesses.'),
  ('e4000000-0000-4000-8000-000000000431', 'd0000000-0000-0000-0000-000000001403',
   'c0000000-0000-0000-0000-9d9200000001', 'gdpr', 'Art.30', 'references',
   'Der Prozess ist als Verarbeitungstaetigkeit im Verzeichnis gefuehrt.')
) AS v(id, process, catalog, fw, code, strength, rationale)
JOIN process p ON p.id = v.process::uuid
JOIN catalog_entry e ON e.catalog_id = v.catalog::uuid AND e.code = v.code
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- RoPA profiles. requires_dpia as the route derives it: special categories
-- or a third-country transfer -- neither applies here.
-- -----------------------------------------------------------------------------
INSERT INTO process_ropa_profile (id, process_id, org_id, is_processing_activity, processing_purpose,
                                  legal_basis, legal_basis_detail, data_subject_categories,
                                  personal_data_categories, special_categories, recipients,
                                  third_country_transfers, retention_period_description,
                                  retention_period_months, tom_description, requires_dpia,
                                  ropa_entry_id, controller_org_id, created_by)
SELECT v.id::uuid, p.id, p.org_id, true, v.purpose, v.basis::ropa_legal_basis, v.detail,
       v.subjects::text[], v.cats::text[], v.special::text[], v.recipients::text[], false,
       v.retention, v.months, v.toms,
       cardinality(v.special::text[]) > 0,
       (SELECT r.id FROM ropa_entry r WHERE r.id = v.ropa::uuid), p.org_id,
       'd0e1f2a3-b4c5-6789-3456-abcdef012345'
FROM (VALUES
  ('e4000000-0000-4000-8000-000000000501', 'd0000000-0000-0000-0000-000000001403',
   'Annahme, Abwicklung und Auslieferung von Kundenauftraegen.', 'contract',
   'Art. 6 Abs. 1 lit. b DSGVO: Erfuellung des Liefervertrags.',
   '{Kunden,Ansprechpartner bei Kunden}', '{Kontaktdaten,Lieferadresse,Auftragsdaten}', '{}',
   '{Transportdienstleister}', 'Zehn Jahre nach Abschluss des Auftrags (handels- und steuerrechtliche Aufbewahrung).',
   120, 'Rollenbasierte Zugriffe im ERP, Verschluesselung der Uebertragung an Transportdienstleister.',
   'd0000000-0000-0000-0000-000000000502'),
  ('e4000000-0000-4000-8000-000000000502', 'd0000000-0000-0000-0000-000000000C01',
   'Erkennung, Bewertung und Behandlung von Sicherheitsvorfaellen.', 'legitimate_interest',
   'Art. 6 Abs. 1 lit. f DSGVO: Schutz der Systeme; Meldepflichten nach Art. 33 DSGVO und NIS2.',
   '{Beschaeftigte,Kunden}', '{Protokolldaten,Benutzerkennungen,IP-Adressen}', '{}',
   '{Aufsichtsbehoerden bei Meldepflicht}', 'Sechs Monate nach Abschluss des Vorfalls.',
   6, 'Zugriff nur fuer das Incident-Response-Team, Protokollierung aller Zugriffe.', NULL)
) AS v(id, process, purpose, basis, detail, subjects, cats, special, recipients, retention, months,
       toms, ropa)
JOIN process p ON p.id = v.process::uuid
ON CONFLICT DO NOTHING;
