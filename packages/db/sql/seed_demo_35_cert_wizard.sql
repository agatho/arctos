-- =============================================================================
-- ARCTOS demo data seed 35 -- certification wizard: an ISO 27001 readiness
-- assessment, its evidence package and a mock audit (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   cert_readiness_assessment   readiness list and detail, wizard dashboard
--   cert_evidence_package       evidence packages
--   cert_mock_audit             mock audits
--
-- The readiness assessment is built the way POST /cert-wizard/templates
-- builds it from the organisation's own Statement of Applicability: every
-- active leaf entry (level > 0) of the ISO/IEC 27001:2022 Annex A catalogue
-- in catalogue order; status from the SoA decision (not applicable,
-- implemented, partially implemented -> partial, planned, otherwise not
-- assessed); the newest maturity of a linked control; the summary counts and
-- the readiness score with the route's formula, (implemented + partial / 2)
-- / applicable; the gap analysis from the first 50 not-assessed or partial
-- controls with the route's own texts. With the demo tenant's eight SoA
-- decisions, the assessment shows what an organisation early in its ISMS
-- would see.
--
-- The evidence package lists documents of seed_demo_08 against controls; its
-- completeness follows the update route (approved items / all items).
--
-- The mock audit is a draft as the create route leaves it. Nothing in the
-- product generates mock-audit questions -- no route, job or helper writes
-- questions or total_questions -- so a mock audit with questions would show
-- a capability the product does not have.
--
-- Depends on: seed_demo_00, the ISO 27001 Annex A catalogue, the SoA and
-- control maturity of seed_demo_18, the documents of seed_demo_08.
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING (codes are unique per org).
-- Deterministic ids: e3500000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);
SELECT set_config('app.current_user_email', 'demo.ciso@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Sarah Mueller', true);

WITH cat AS (
  SELECT id, version FROM catalog
  WHERE source = 'iso_27001_2022_annex_a' AND is_active
  ORDER BY id LIMIT 1
),
details AS (
  SELECT e.sort_order,
         e.code,
         coalesce(e.name_de, e.name) AS title,
         CASE
           WHEN s.applicability = 'not_applicable'        THEN 'not_applicable'
           WHEN s.implementation = 'implemented'          THEN 'implemented'
           WHEN s.implementation = 'partially_implemented' THEN 'partial'
           WHEN s.implementation = 'planned'              THEN 'planned'
           ELSE 'not_assessed'
         END AS status,
         s.control_id,
         (SELECT m.current_maturity FROM control_maturity m
           WHERE m.control_id = s.control_id AND m.org_id = s.org_id
           ORDER BY m.assessed_at DESC NULLS LAST, m.created_at DESC
           LIMIT 1) AS maturity
  FROM cat
  JOIN catalog_entry e ON e.catalog_id = cat.id AND e.level > 0 AND e.status = 'active'
  LEFT JOIN soa_entry s ON s.catalog_entry_id = e.id
                       AND s.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
),
summary AS (
  SELECT count(*)::int AS total,
         count(*) FILTER (WHERE status = 'implemented')::int AS implemented,
         count(*) FILTER (WHERE status = 'partial')::int AS partial,
         count(*) FILTER (WHERE status IN ('not_assessed', 'planned'))::int AS not_implemented,
         count(*) FILTER (WHERE status = 'not_applicable')::int AS not_applicable
  FROM details
)
INSERT INTO cert_readiness_assessment
  (id, org_id, assessment_code, title, framework, framework_version, scope, target_cert_date,
   total_controls, implemented_controls, partial_controls, not_implemented, not_applicable,
   readiness_score, control_details, gap_analysis, timeline, risks, lead_assessor_id,
   assessed_at, next_review_date, status)
SELECT 'e3500000-0000-4000-8000-000000000101', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
       'RA-ISO27001-2026', 'Zertifizierungsreife ISO/IEC 27001:2022', 'iso_27001',
       (SELECT version FROM cat),
       'Informationsverbund der Holding: IT-Betrieb, Verwaltung, Logistikplattform.',
       date '2027-06-30',
       s.total, s.implemented, s.partial, s.not_implemented, s.not_applicable,
       CASE WHEN s.total - s.not_applicable > 0
            THEN round(((s.implemented + s.partial * 0.5) / (s.total - s.not_applicable)) * 10000) / 100
            ELSE 0 END,
       (SELECT coalesce(jsonb_agg(jsonb_build_object(
                 'controlRef', d.code,
                 'title', d.title,
                 'status', d.status,
                 'gaps', CASE WHEN d.status = 'not_assessed' THEN 'Bisher nicht bewertet' ELSE '' END,
                 'evidence', CASE WHEN d.control_id IS NOT NULL THEN 'Verlinkt mit aktivem Control' ELSE '' END,
                 'priority', CASE WHEN d.status IN ('implemented', 'not_applicable') THEN 'low' ELSE 'high' END,
                 'currentMaturity', d.maturity) ORDER BY d.sort_order), '[]'::jsonb)
          FROM details d),
       (SELECT coalesce(jsonb_agg(jsonb_build_object(
                 'area', g.code,
                 'gap', CASE WHEN g.status = 'not_assessed' THEN 'Control noch nicht bewertet' ELSE 'Teilweise umgesetzt' END,
                 'severity', 'high',
                 'recommendation', CASE WHEN g.status = 'not_assessed' THEN 'Implementierung planen und SoA-Eintrag anlegen' ELSE 'Implementierung vervollständigen' END,
                 'effort', 'medium') ORDER BY g.sort_order), '[]'::jsonb)
          FROM (SELECT * FROM details WHERE status IN ('not_assessed', 'partial')
                ORDER BY sort_order LIMIT 50) g),
       '[{"phase":"Bestandsaufnahme","startDate":"2026-09-01","endDate":"2026-11-30","tasks":["SoA vervollstaendigen","Restrisiken bewerten"],"status":"in_progress"},{"phase":"Umsetzung","startDate":"2026-12-01","endDate":"2027-04-30","tasks":["Offene Kontrollen umsetzen","Internes Audit"],"status":"planned"},{"phase":"Zertifizierung","startDate":"2027-05-01","endDate":"2027-06-30","tasks":["Stufe-1-Audit","Stufe-2-Audit"],"status":"planned"}]'::jsonb,
       '[{"risk":"Zu wenige SoA-Entscheidungen fuer einen belastbaren Zeitplan","impact":"high","mitigation":"Workshops je Kontrollthema bis Ende November"}]'::jsonb,
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf', timestamptz '2026-10-01 09:00:00+00',
       date '2027-01-15', 'in_progress'
FROM summary s
WHERE EXISTS (SELECT 1 FROM cat)
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Evidence package. completeness = approved items / all items, as the update
-- route computes it.
-- -----------------------------------------------------------------------------
WITH items AS (
  SELECT jsonb_agg(jsonb_build_object(
           'documentId', d.id, 'title', d.title, 'type', d.category,
           'controlRef', v.ref, 'uploadedAt', '2026-09-15', 'status', v.status)
           ORDER BY v.ord) AS list,
         count(*) AS n,
         count(*) FILTER (WHERE v.status = 'approved') AS approved
  FROM (VALUES
    (1, 'd0000000-0000-0000-0000-000000000b01', 'A.5.1',  'approved'),
    (2, 'd0000000-0000-0000-0000-000000000b02', 'A.5.15', 'approved'),
    (3, 'd0000000-0000-0000-0000-000000000b03', 'A.8.13', 'approved'),
    (4, 'd0000000-0000-0000-0000-000000000b04', 'A.5.24', 'pending'),
    (5, 'd0000000-0000-0000-0000-000000000b08', 'A.5.12', 'pending')
  ) AS v(ord, doc, ref, status)
  JOIN document d ON d.id = v.doc::uuid
)
INSERT INTO cert_evidence_package (id, org_id, assessment_id, package_code, title, framework,
                                   control_refs, evidence_items, completeness, missing_evidence,
                                   generated_at, generated_by, export_format, export_url, status)
SELECT 'e3500000-0000-4000-8000-000000000201', a.org_id, a.id, 'EP-ISO27001-01',
       'Nachweispaket Richtlinien und Verfahren', 'iso_27001',
       ARRAY['A.5.1', 'A.5.12', 'A.5.15', 'A.5.24', 'A.8.13'],
       i.list, round(i.approved * 100.0 / i.n, 2),
       '[{"controlRef":"A.5.12","missing":"Freigegebene Fassung der Klassifizierungsrichtlinie"}]'::jsonb,
       NULL, NULL, NULL, NULL, 'draft'
FROM cert_readiness_assessment a, items i
WHERE a.id = 'e3500000-0000-4000-8000-000000000101' AND i.n > 0
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Mock audit, as the create route leaves it (see header: no question source).
-- -----------------------------------------------------------------------------
INSERT INTO cert_mock_audit (id, org_id, assessment_id, audit_code, title, framework, audit_type,
                             scope, auditor_id, status)
SELECT 'e3500000-0000-4000-8000-000000000301', a.org_id, a.id, 'MA-ISO27001-S1',
       'Probe-Audit Stufe 1', 'iso_27001', 'stage_1',
       'Dokumentenpruefung vor dem Stufe-1-Audit.', 'c9d0e1f2-a3b4-5678-2345-9abcdef01234', 'draft'
FROM cert_readiness_assessment a
WHERE a.id = 'e3500000-0000-4000-8000-000000000101'
ON CONFLICT DO NOTHING;
