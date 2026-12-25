-- =============================================================================
-- ARCTOS demo data seed 39 -- audit management, second part: auditor
-- profiles, the sign-off chain, a QA review and SOX walkthroughs (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   auditor_profile     auditor profiles, QA independence check
--   audit_sign_off      the audit's sign-off chain, audit pack
--   audit_qa_review     QA review of an audit (with its checklist)
--   sox_walkthrough     SOX / ITGC walkthroughs
--
-- Every row as its create route writes it, and no further:
--
--   * POST /audit-mgmt/auditor-profiles (admin): profile fields; notes stay
--     empty -- no route writes them.
--   * POST /audit-mgmt/audits/[id]/sign-off: each signer role backed by the
--     signer's platform role the way the route checks it (auditor ->
--     auditor; admin -> management); payload hash over the route's sorted
--     payload, chain hash = sha256(previous || payload), so GET's chain
--     check passes. No IP address or user agent.
--   * POST /audit-mgmt/qa-review: the reviewer passes the independence check
--     (not the lead auditor, not on the team); status `assigned` and the 25
--     checklist items of the route's template, compliance open -- no route
--     records an answer, a score or completion.
--   * POST /ics/sox/walkthroughs: performer and time; reviewer stays empty --
--     no route reviews a walkthrough.
--
-- NOT seeded, because nothing in the product writes them (OP-354):
-- audit_wp_folder and audit_resource_allocation. Without a folder no working
-- paper can be created either, so audit_working_paper stays empty as well.
--
-- Depends on: seed_demo_00 (personas), 03 (audits), seed_demo_data and 11
-- (controls). Rows whose parent is missing are skipped.
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e3900000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'c9d0e1f2-a3b4-5678-2345-9abcdef01234', true);
SELECT set_config('app.current_user_email', 'demo.auditor@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Dr. Klaus Richter', true);

-- -----------------------------------------------------------------------------
-- Auditor profiles. user_id is unique across all organisations.
-- -----------------------------------------------------------------------------
INSERT INTO auditor_profile (id, org_id, user_id, seniority, certifications, skills,
                             available_hours_year, hourly_rate, team)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.uid::uuid, v.seniority,
       v.certs::jsonb, v.skills::text[], v.hours, v.rate, v.team
FROM (VALUES
  ('e3900000-0000-4000-8000-000000000101', 'c9d0e1f2-a3b4-5678-2345-9abcdef01234', 'senior',
   '[{"name":"CISA","issuer":"ISACA","issuedAt":"2019-06-01"},{"name":"ISO/IEC 27001 Lead Auditor","issuer":"Zertifizierungsstelle","issuedAt":"2021-03-15","expiresAt":"2027-03-14"}]',
   '{ISMS,IT-Revision,Datenschutz}', 1500, 145.00, 'Interne Revision'),
  ('e3900000-0000-4000-8000-000000000102', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'manager',
   '[{"name":"CISSP","issuer":"ISC2","issuedAt":"2017-09-01"}]',
   '{Informationssicherheit,NIS2,Risikomanagement}', 400, NULL, 'Informationssicherheit')
) AS v(id, uid, seniority, certs, skills, hours, rate, team)
WHERE EXISTS (SELECT 1 FROM "user" u WHERE u.id = v.uid::uuid)
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Sign-off chain of the completed ISO 27001 pre-audit (AUD-001). The chain
-- is built in order, each row hashing onto the one before it; a second run
-- finds the chain and adds nothing (the table cannot be deleted from).
-- -----------------------------------------------------------------------------
DO $chain$
DECLARE
  r record;
  prev text := NULL;
  cur text;
BEGIN
  IF EXISTS (SELECT 1 FROM audit_sign_off
             WHERE audit_id = 'd0000000-0000-0000-0000-000000000630') THEN
    RETURN;
  END IF;
  FOR r IN
    SELECT v.id::uuid AS id, a.org_id, a.id AS audit_id, v.signer::uuid AS signer,
           v.role, v.stype, v.comments, v.at::timestamptz AS signed_at,
           encode(sha256(convert_to(
             '{"comments":' || to_json(v.comments::text)::text ||
             ',"processId":' || to_json(a.id::text)::text ||
             ',"processName":' || to_json(a.title::text)::text ||
             ',"processVersionId":null' ||
             ',"signedAt":' || to_json(to_char(v.at::timestamptz AT TIME ZONE 'UTC',
                                               'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))::text ||
             ',"signerId":' || to_json(v.signer::text)::text ||
             ',"signerRole":' || to_json(v.role::text)::text ||
             ',"signoffType":' || to_json(v.stype::text)::text ||
             ',"statusAtSign":' || to_json(a.status::text)::text || '}', 'UTF8')), 'hex') AS payload_hash
    FROM (VALUES
      (1, 'e3900000-0000-4000-8000-000000000201', 'c9d0e1f2-a3b4-5678-2345-9abcdef01234', 'auditor',
       'fieldwork_complete', 'Feldarbeit abgeschlossen; drei Feststellungen dokumentiert.',
       '2026-02-20 16:00:00+00'),
      (2, 'e3900000-0000-4000-8000-000000000202', 'c9d0e1f2-a3b4-5678-2345-9abcdef01234', 'auditor',
       'report_draft', 'Berichtsentwurf an die Leitung Informationssicherheit versandt.',
       '2026-02-24 10:30:00+00'),
      (3, 'e3900000-0000-4000-8000-000000000203', 'f22a4bc0-0147-4c0d-a02f-98cf65f1e768', 'management',
       'report_approved', 'Bericht und Massnahmenplan freigegeben.',
       '2026-02-26 09:00:00+00')
    ) AS v(ord, id, signer, role, stype, comments, at)
    JOIN audit a ON a.id = 'd0000000-0000-0000-0000-000000000630'
    ORDER BY v.ord
  LOOP
    cur := encode(sha256(convert_to(coalesce(prev, '') || r.payload_hash, 'UTF8')), 'hex');
    INSERT INTO audit_sign_off (id, org_id, audit_id, signer_id, signer_role, signoff_type,
                                comments, payload_hash, previous_chain_hash, chain_hash, signed_at)
    VALUES (r.id, r.org_id, r.audit_id, r.signer, r.role, r.stype, r.comments, r.payload_hash,
            prev, cur, r.signed_at);
    prev := cur;
  END LOOP;
END
$chain$;

-- -----------------------------------------------------------------------------
-- QA review of the NIS2 gap analysis (AUD-002), assigned as the route
-- assigns it, with the route's checklist template.
-- -----------------------------------------------------------------------------
INSERT INTO audit_qa_review (id, org_id, audit_id, reviewer_id, created_by, assigned_at)
SELECT 'e3900000-0000-4000-8000-000000000301', a.org_id, a.id,
       'c9d0e1f2-a3b4-5678-2345-9abcdef01234', 'f22a4bc0-0147-4c0d-a02f-98cf65f1e768',
       timestamptz '2026-03-20 08:00:00+00'
FROM audit a
WHERE a.id = 'd0000000-0000-0000-0000-000000000631'
  AND a.lead_auditor_id IS DISTINCT FROM 'c9d0e1f2-a3b4-5678-2345-9abcdef01234'
  AND NOT ('c9d0e1f2-a3b4-5678-2345-9abcdef01234' = ANY (coalesce(a.auditor_ids, '{}'::uuid[])))
ON CONFLICT DO NOTHING;

INSERT INTO audit_qa_checklist_item (id, qa_review_id, section, item_number, item_text, weight)
SELECT ('e3900000-0000-4000-8000-0000000004' || lpad(t.ord::text, 2, '0'))::uuid, q.id,
       t.section, t.item_number, t.item_text, t.weight
FROM (VALUES
  (1, 'planning', 1, 'Audit objectives clearly defined and aligned with risk assessment (Standard 2201)', 4),
  (2, 'planning', 2, 'Scope appropriately established and documented (Standard 2210)', 3),
  (3, 'planning', 3, 'Risk-based approach applied to determine audit priorities (Standard 2010)', 4),
  (4, 'planning', 4, 'Resource requirements identified and allocated appropriately (Standard 2030)', 3),
  (5, 'planning', 5, 'Engagement work program developed and approved (Standard 2240)', 3),
  (6, 'fieldwork', 1, 'Sufficient, reliable, relevant evidence collected (Standard 2310)', 5),
  (7, 'fieldwork', 2, 'Analysis and evaluation support engagement conclusions (Standard 2320)', 4),
  (8, 'fieldwork', 3, 'Testing methodology appropriate for objectives (Standard 2300)', 4),
  (9, 'fieldwork', 4, 'Sampling methodology sound and documented (Standard 2310)', 3),
  (10, 'fieldwork', 5, 'Control testing covers design and operating effectiveness (Standard 2130)', 4),
  (11, 'reporting', 1, 'Findings clearly state criteria, condition, cause, and effect (Standard 2410)', 5),
  (12, 'reporting', 2, 'Recommendations are actionable and risk-proportionate (Standard 2410)', 4),
  (13, 'reporting', 3, 'Report accurately reflects engagement results (Standard 2420)', 5),
  (14, 'reporting', 4, 'Overall opinion supported by sufficient evidence (Standard 2450)', 4),
  (15, 'reporting', 5, 'Significant findings elevated to appropriate management level (Standard 2060)', 3),
  (16, 'communication', 1, 'Engagement milestones met within planned timeline (Standard 2500)', 3),
  (17, 'communication', 2, 'Interim findings communicated to auditees promptly (Standard 2440)', 3),
  (18, 'communication', 3, 'Draft report reviewed with management before issuance (Standard 2440)', 3),
  (19, 'communication', 4, 'Final report distributed to intended recipients (Standard 2440)', 3),
  (20, 'communication', 5, 'Follow-up process established for corrective actions (Standard 2500)', 4),
  (21, 'documentation', 1, 'Working papers support engagement objectives and conclusions (Standard 2330)', 5),
  (22, 'documentation', 2, 'Evidence trail from finding to source documentation complete (Standard 2330)', 4),
  (23, 'documentation', 3, 'Review notes addressed and closed before report issuance (Standard 2340)', 4),
  (24, 'documentation', 4, 'Working paper cross-references accurate and complete (Standard 2330)', 3),
  (25, 'documentation', 5, 'Engagement records retained per org retention policy (Standard 2330)', 2)
) AS t(ord, section, item_number, item_text, weight)
JOIN audit_qa_review q ON q.id = 'e3900000-0000-4000-8000-000000000301'
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- SOX / ITGC walkthroughs for fiscal year 2026.
-- -----------------------------------------------------------------------------
INSERT INTO sox_walkthrough (id, org_id, control_id, fiscal_year, narrative, inputs, procedures,
                             outputs, evidence_description, control_design_effective,
                             performed_by, performed_at)
SELECT v.id::uuid, c.org_id, c.id, 2026, v.narrative, v.inputs, v.procs, v.outputs, v.evidence,
       v.effective, 'c9d0e1f2-a3b4-5678-2345-9abcdef01234', v.at::timestamptz
FROM (VALUES
  ('e3900000-0000-4000-8000-000000000501', 'd0000000-0000-0000-0000-000000000202',
   'Ein Antrag auf Zugriff fuer einen neuen Mitarbeiter wurde vom Ticket bis zur Rechtevergabe nachvollzogen.',
   'Zugriffsantrag im Ticketsystem, Freigabe der Fuehrungskraft',
   'Pruefung der Freigabe, Anlage des Kontos durch den IT-Betrieb, Abgleich mit der Rollenmatrix',
   'Konto mit den Rechten der Rolle, dokumentierte Freigabe',
   'Ticket, Freigabeprotokoll, Auszug der Berechtigungen', true, '2026-04-14 10:00:00+00'),
  ('e3900000-0000-4000-8000-000000000502', 'd0000000-0000-0000-0000-000000000203',
   'Die naechtliche Sicherung des ERP-Systems und eine Wiederherstellung aus dem Vormonat wurden nachvollzogen.',
   'Sicherungsplan, Protokolle der Sicherungssoftware',
   'Pruefung der Protokolle, Durchsicht der Wiederherstellungstests',
   'Sicherungsprotokoll, Testbericht',
   'Sicherungsprotokolle Maerz 2026; kein Wiederherstellungstest seit Dezember 2025', false,
   '2026-04-15 13:30:00+00'),
  ('e3900000-0000-4000-8000-000000000503', 'd0000000-0000-0000-0000-000000001108',
   'Ein Austritt wurde vom Personalsystem bis zur Sperrung aller Konten nachvollzogen.',
   'Austrittsmeldung aus dem Personalsystem',
   'Automatische Sperrung, Abgleich der Konten am Austrittstag',
   'Gesperrte Konten, Abschlussmeldung',
   'Workflow-Protokoll und Kontenliste', true, '2026-04-16 09:15:00+00')
) AS v(id, control, narrative, inputs, procs, outputs, evidence, effective, at)
JOIN control c ON c.id = v.control::uuid
ON CONFLICT (id) DO NOTHING;
