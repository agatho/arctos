-- =============================================================================
-- ARCTOS demo data seed 45 -- maturity models, assessments, roadmap and
-- process maturity (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   maturity_model                per-module current and target level
--   maturity_assessment           maturity assessments with criteria scores
--   maturity_roadmap_item         roadmap from current to target level
--   process_maturity_assessment   five-dimension process maturity
--
-- Rows as their routes and the worker write them:
--
--   * Models are auto-calculated (the column default). Each model's current
--     level is exactly what maturity-auto-calculator derives from the latest
--     completed or approved assessment of its module (score >= 2.5 defined,
--     >= 1.5 managed), so the nightly job leaves them as they are. BCMS has
--     no finished assessment yet; its level is the one entered by hand.
--   * Assessments: overall score = mean of the criterion scores, level as
--     the calculator maps it. None is `approved`: until OP-359 the route
--     did not record who approved, and a seeded approval would claim an
--     approver the product could not have stored.
--   * Roadmap items: completed_at only on the completed one, as the update
--     route sets it.
--   * Process maturity: overall_level by computeMaturityLevel (weakest link,
--     unless the mean is more than one level above it), gap_actions exactly
--     as generateGapActions produces them for target level 4.
--
-- NOT seeded: maturity_roadmap_action. Only the AI roadmap run writes it,
-- together with provider, model, prompt hash and an egress-log entry.
--
-- Depends on: seed_demo_00 (tenant, personas), seed_demo_data and 14
-- (processes).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e4500000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);
SELECT set_config('app.current_user_email', 'demo.ciso@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Sarah Mueller', true);

-- -- maturity models ----------------------------------------------------------

INSERT INTO maturity_model (id, org_id, module_key, current_level, target_level, target_date,
                            notes, created_at, updated_at)
SELECT v.id::uuid, o.id, v.module::maturity_module_key, v.cur::maturity_level,
       v.tgt::maturity_level, v.tdate::timestamptz, v.notes,
       timestamptz '2025-06-02 09:00:00+00', v.updated::timestamptz
FROM (VALUES
  ('e4500000-0000-4000-8000-000000000101', 'isms', 'defined', 'quantitatively_managed',
   '2027-06-30 00:00:00+00',
   'Ziel: Wirksamkeit der Annex-A-Kontrollen messbar steuern (ISO 27001 Kap. 9.1).',
   '2026-07-08 10:00:00+00'),
  ('e4500000-0000-4000-8000-000000000102', 'erm', 'managed', 'defined',
   '2027-03-31 00:00:00+00',
   'Einheitliche Bewertungsmethodik und verabschiedeter Risikoappetit als naechste Stufe.',
   '2026-06-20 10:00:00+00'),
  ('e4500000-0000-4000-8000-000000000103', 'bcms', 'managed', 'defined',
   '2027-06-30 00:00:00+00',
   'Selbsteinschaetzung; die erste formale Bewertung laeuft.',
   '2025-06-02 09:00:00+00')
) AS v(id, module, cur, tgt, tdate, notes, updated)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT DO NOTHING;

-- -- assessments --------------------------------------------------------------

INSERT INTO maturity_assessment (id, org_id, module_key, status, assessor_id, overall_score,
                                 level, criteria_scores, findings, recommendations,
                                 period_start, period_end, created_at, updated_at)
SELECT v.id::uuid, o.id, v.module::maturity_module_key, v.status::maturity_assessment_status,
       v.assessor::uuid, v.score, v.lvl::maturity_level, v.criteria::jsonb, v.findings::jsonb,
       v.recs::jsonb, v.pstart::timestamptz, v.pend::timestamptz, v.created::timestamptz,
       v.updated::timestamptz
FROM (VALUES
  -- ISMS 2025: 2+2+3+2+2 = 11 / 5 = 2.2 -> managed
  ('e4500000-0000-4000-8000-000000000201', 'isms', 'completed',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 2.2, 'managed',
   '[{"criterionId":"ISMS-ORG","criterionName":"Organisatorische Massnahmen (A.5)","score":2},
     {"criterionId":"ISMS-PEOPLE","criterionName":"Personelle Massnahmen (A.6)","score":2},
     {"criterionId":"ISMS-PHYS","criterionName":"Physische Massnahmen (A.7)","score":3},
     {"criterionId":"ISMS-TECH","criterionName":"Technologische Massnahmen (A.8)","score":2},
     {"criterionId":"ISMS-MGMT","criterionName":"Managementsystem (Kap. 4-10)","score":2}]',
   '[{"title":"Kein Kennzahlensystem","description":"Die Wirksamkeit der Kontrollen wird nicht gemessen.","severity":"high"}]',
   '[{"title":"Kennzahlen je Kontrolldomaene","description":"Fuer jede Annex-A-Domaene mindestens eine Wirksamkeitskennzahl festlegen.","priority":"high"}]',
   '2025-01-01 00:00:00+00', '2025-06-30 23:59:59+00',
   '2025-07-10 09:00:00+00', '2025-07-24 15:00:00+00'),
  -- ISMS 2026 H1: 3+3+3+2+3 = 14 / 5 = 2.8 -> defined
  ('e4500000-0000-4000-8000-000000000202', 'isms', 'completed',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 2.8, 'defined',
   '[{"criterionId":"ISMS-ORG","criterionName":"Organisatorische Massnahmen (A.5)","score":3,"evidence":"Richtlinienwerk v3.2 freigegeben"},
     {"criterionId":"ISMS-PEOPLE","criterionName":"Personelle Massnahmen (A.6)","score":3,"evidence":"Schulungsquote 94 %"},
     {"criterionId":"ISMS-PHYS","criterionName":"Physische Massnahmen (A.7)","score":3},
     {"criterionId":"ISMS-TECH","criterionName":"Technologische Massnahmen (A.8)","score":2,"notes":"Schwachstellenmanagement ohne verbindliche Fristen"},
     {"criterionId":"ISMS-MGMT","criterionName":"Managementsystem (Kap. 4-10)","score":3}]',
   '[{"title":"Patchfristen nicht verbindlich","description":"Kritische Schwachstellen werden ohne festgelegte Frist behoben.","severity":"medium"}]',
   '[{"title":"Patchfristen festlegen","description":"Fristen je CVSS-Klasse in der Betriebsrichtlinie verankern und messen.","priority":"high"},
     {"title":"Kennzahlen in die Managementbewertung","description":"Kennzahlentrend als festen Punkt der Managementbewertung aufnehmen.","priority":"medium"}]',
   '2026-01-01 00:00:00+00', '2026-06-30 23:59:59+00',
   '2026-07-08 09:00:00+00', '2026-07-08 10:00:00+00'),
  -- ERM 2026: 2+3+2+2+2 = 11 / 5 = 2.2 -> managed
  ('e4500000-0000-4000-8000-000000000203', 'erm', 'completed',
   'e1f2a3b4-c5d6-7890-4567-bcdef0123456', 2.2, 'managed',
   '[{"criterionId":"ERM-GOV","criterionName":"Governance und Risikokultur","score":2},
     {"criterionId":"ERM-IDENT","criterionName":"Risikoidentifikation","score":3},
     {"criterionId":"ERM-ASSESS","criterionName":"Bewertungsmethodik","score":2,"notes":"Unterschiedliche Skalen je Bereich"},
     {"criterionId":"ERM-APPETITE","criterionName":"Risikoappetit und Toleranzen","score":2},
     {"criterionId":"ERM-REPORT","criterionName":"Berichterstattung","score":2}]',
   '[{"title":"Uneinheitliche Bewertungsskalen","description":"Drei Bereiche bewerten mit eigenen Skalen; die Ergebnisse sind nicht vergleichbar.","severity":"high"}]',
   '[{"title":"Konzernweite Methodik","description":"Eine Bewertungsmethodik mit gemeinsamer Skala verabschieden.","priority":"high"}]',
   '2026-01-01 00:00:00+00', '2026-06-30 23:59:59+00',
   '2026-06-18 09:00:00+00', '2026-06-20 10:00:00+00'),
  -- BCMS 2026: in progress, two of five criteria scored, no result yet
  ('e4500000-0000-4000-8000-000000000204', 'bcms', 'in_progress',
   'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', NULL, NULL,
   '[{"criterionId":"BCMS-BIA","criterionName":"Business-Impact-Analyse","score":2},
     {"criterionId":"BCMS-PLAN","criterionName":"Notfallplaene","score":3}]',
   '[]', '[]',
   '2026-07-01 00:00:00+00', '2026-12-31 23:59:59+00',
   '2026-10-06 09:00:00+00', '2026-10-14 16:00:00+00')
) AS v(id, module, status, assessor, score, lvl, criteria, findings, recs, pstart, pend,
       created, updated)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

-- -- roadmap ------------------------------------------------------------------

INSERT INTO maturity_roadmap_item (id, org_id, module_key, title, description, from_level,
                                   to_level, status, priority, assignee_id,
                                   estimated_effort_days, due_date, completed_at, created_at,
                                   updated_at)
SELECT v.id::uuid, o.id, v.module::maturity_module_key, v.title, v.descr,
       v.lfrom::maturity_level, v.lto::maturity_level, v.status::maturity_roadmap_item_status,
       v.prio::maturity_roadmap_item_priority, v.assignee::uuid, v.effort, v.due::timestamptz,
       v.done::timestamptz, v.created::timestamptz, v.updated::timestamptz
FROM (VALUES
  ('e4500000-0000-4000-8000-000000000301', 'isms',
   'Wirksamkeitskennzahlen fuer alle Annex-A-Domaenen',
   'Je Domaene mindestens eine Kennzahl mit Zielwert und Messverfahren.',
   'defined', 'quantitatively_managed', 'in_progress', 'high',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 15, '2026-12-31 00:00:00+00', NULL,
   '2026-07-15 09:00:00+00', '2026-09-01 11:00:00+00'),
  ('e4500000-0000-4000-8000-000000000302', 'isms',
   'Messung technischer Kontrollen automatisieren',
   'Patchstand, Schwachstellenalter und Backup-Erfolg automatisch erheben.',
   'defined', 'quantitatively_managed', 'planned', 'critical',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 30, '2027-03-31 00:00:00+00', NULL,
   '2026-07-15 09:00:00+00', '2026-07-15 09:00:00+00'),
  ('e4500000-0000-4000-8000-000000000303', 'isms',
   'Kennzahlentrend in der Managementbewertung',
   'Fester Tagesordnungspunkt der Managementbewertung nach ISO 27001 Kap. 9.3.',
   'defined', 'quantitatively_managed', 'completed', 'medium',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 3, '2026-09-30 00:00:00+00',
   '2026-09-26 14:00:00+00', '2026-07-15 09:00:00+00', '2026-09-26 14:00:00+00'),
  ('e4500000-0000-4000-8000-000000000304', 'erm',
   'Bewertungsmethodik konzernweit vereinheitlichen',
   'Gemeinsame Skala fuer Eintrittswahrscheinlichkeit und Auswirkung in allen Bereichen.',
   'managed', 'defined', 'in_progress', 'high',
   'e1f2a3b4-c5d6-7890-4567-bcdef0123456', 20, '2026-12-15 00:00:00+00', NULL,
   '2026-06-25 09:00:00+00', '2026-09-10 10:00:00+00'),
  ('e4500000-0000-4000-8000-000000000305', 'erm',
   'Risikoappetit je Kategorie verabschieden',
   'Toleranzgrenzen je Risikokategorie durch die Geschaeftsfuehrung beschliessen lassen.',
   'managed', 'defined', 'planned', 'medium',
   'e1f2a3b4-c5d6-7890-4567-bcdef0123456', 8, '2027-02-28 00:00:00+00', NULL,
   '2026-06-25 09:00:00+00', '2026-06-25 09:00:00+00'),
  ('e4500000-0000-4000-8000-000000000306', 'bcms',
   'BIA fuer alle Kernprozesse abschliessen',
   'Die Business-Impact-Analyse deckt bisher vier von neun Kernprozessen ab.',
   'managed', 'defined', 'planned', 'high',
   'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', 12, '2027-01-31 00:00:00+00', NULL,
   '2026-10-14 16:00:00+00', '2026-10-14 16:00:00+00')
) AS v(id, module, title, descr, lfrom, lto, status, prio, assignee, effort, due, done,
       created, updated)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

-- -- process maturity ---------------------------------------------------------

INSERT INTO process_maturity_assessment (id, org_id, process_id, assessment_date, overall_level,
                                         dimension_scores, target_level, gap_actions,
                                         assessor_id, created_at)
SELECT v.id::uuid, o.id, p.id, v.adate::date, v.lvl, v.dims::jsonb, 4, v.gaps::jsonb,
       'a7b8c9d0-e1f2-3456-0123-789abcdef012', v.created::timestamptz
FROM (VALUES
  -- min 3, mean 3.4 -> 3
  ('e4500000-0000-4000-8000-000000000401', 'd0000000-0000-0000-0000-000000000c01',
   '2026-09-15', 3,
   '{"documentation":4,"adherence":3,"measurement":3,"improvement":3,"satisfaction":4}',
   '[{"dimension":"adherence","action":"Measure conformance regularly using process mining","priority":"low"},
     {"dimension":"measurement","action":"Use metrics for data-driven process owner decisions","priority":"low"},
     {"dimension":"improvement","action":"Measure and verify improvement results systematically","priority":"low"}]',
   '2026-09-15 10:00:00+00'),
  -- min 2, mean 2.4 -> 2
  ('e4500000-0000-4000-8000-000000000402', 'd0000000-0000-0000-0000-000000000c02',
   '2026-09-16', 2,
   '{"documentation":3,"adherence":2,"measurement":2,"improvement":2,"satisfaction":3}',
   '[{"dimension":"documentation","action":"Implement version control and regular review cycles","priority":"low"},
     {"dimension":"adherence","action":"Implement deviation detection mechanisms and process controls","priority":"medium"},
     {"dimension":"measurement","action":"Implement systematic metric collection with KPI targets","priority":"medium"},
     {"dimension":"improvement","action":"Implement data-based improvements with PDCA cycles","priority":"medium"},
     {"dimension":"satisfaction","action":"Measure end-to-end satisfaction with trend tracking","priority":"low"}]',
   '2026-09-16 10:00:00+00'),
  -- min 2, mean 3.4 > min + 1 -> floor(3.4) = 3
  ('e4500000-0000-4000-8000-000000000403', 'd0000000-0000-0000-0000-000000001403',
   '2026-09-18', 3,
   '{"documentation":4,"adherence":4,"measurement":3,"improvement":2,"satisfaction":4}',
   '[{"dimension":"measurement","action":"Use metrics for data-driven process owner decisions","priority":"low"},
     {"dimension":"improvement","action":"Implement data-based improvements with PDCA cycles","priority":"medium"}]',
   '2026-09-18 10:00:00+00')
) AS v(id, process, adate, lvl, dims, gaps, created)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
JOIN process p ON p.id = v.process::uuid AND p.org_id = o.id
ON CONFLICT (id) DO NOTHING;
