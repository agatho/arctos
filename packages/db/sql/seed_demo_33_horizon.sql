-- =============================================================================
-- ARCTOS demo data seed 33 -- regulatory horizon: sources and the regulatory
-- calendar (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   horizon_scan_source      source list, the horizon-scanner-fetch job
--   horizon_calendar_event   regulatory calendar
--
-- Values are the ones the API validates against
-- (packages/shared/src/schemas/horizon-scanner.ts). Sources are recorded as
-- manual sources without a URL: since OP-351 the fetch job reads rss
-- sources for real, and a demo should not make every installation fetch
-- external sites.
--
-- Not seeded here: horizon_scan_item and horizon_impact_assessment. Items
-- come only from the fetch job (no route creates one), and these sources are
-- not fetched; an impact assessment needs an item. Both are seeded in
-- seed_demo_36_horizon_items.sql, from a separate rss source.
--
-- Calendar dates are fixed and are the regulations' own application dates.
-- Against 2026-10-20 four are past: two marked completed, two still open --
-- an overdue item is what this calendar exists to show.
--
-- Depends on: seed_demo_00 (tenant, personas).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e3300000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', true);
SELECT set_config('app.current_user_email', 'demo.compliance@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Thomas Schmidt', true);

INSERT INTO horizon_scan_source (id, org_id, name, source_type, url, jurisdiction,
                                 regulatory_body, frameworks, fetch_frequency_hours,
                                 parser_type, parser_config, is_active)
SELECT v.id::uuid, o.id, v.name, v.stype, NULL, v.juris, v.body, v.fw::text[], 24,
       'manual', '{}'::jsonb, v.active
FROM (VALUES
  ('e3300000-0000-4000-8000-000000000101', 'Amtsblatt der EU, Reihe L',             'eu_oj',  'EU', 'Europaeische Union',                       '{eu_ai_act,nis2,dora,gdpr}', true),
  ('e3300000-0000-4000-8000-000000000102', 'Veroeffentlichungen der Cybersicherheitsbehoerde', 'bsi', 'DE', 'Bundesamt fuer Sicherheit in der Informationstechnik', '{bsi_grundschutz,nis2}', true),
  ('e3300000-0000-4000-8000-000000000103', 'Rundschreiben der Finanzaufsicht',      'bafin',  'DE', 'Bundesanstalt fuer Finanzdienstleistungsaufsicht', '{dora}', true),
  ('e3300000-0000-4000-8000-000000000104', 'Leitlinien der EU-Cybersicherheitsagentur', 'enisa', 'EU', 'Agentur der Europaeischen Union fuer Cybersicherheit', '{nis2,cra}', false)
) AS v(id, name, stype, juris, body, fw, active)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

INSERT INTO horizon_calendar_event (id, org_id, scan_item_id, title, description, event_type,
                                    event_date, jurisdiction, framework, priority,
                                    reminder_days, is_completed, assignee_id)
SELECT v.id::uuid, o.id, NULL, v.title, v.descr, v.etype, v.at::date, v.juris, v.fw,
       v.prio, v.remind, v.done, v.assignee::uuid
FROM (VALUES
  ('e3300000-0000-4000-8000-000000000201', 'DORA gilt', 'Anwendung der Verordnung (EU) 2022/2554.',
   'enforcement_date', '2025-01-17', 'EU', 'dora', 'critical', 90, true, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e3300000-0000-4000-8000-000000000202', 'AI Act: Pflichten fuer KI-Modelle mit allgemeinem Verwendungszweck', 'Kapitel V der Verordnung (EU) 2024/1689.',
   'enforcement_date', '2025-08-02', 'EU', 'eu_ai_act', 'high', 60, true, 'd0e1f2a3-b4c5-6789-3456-abcdef012345'),
  ('e3300000-0000-4000-8000-000000000203', 'AI Act: Pflichten fuer Hochrisiko-KI-Systeme', 'Hauptteil der Pflichten fuer Hochrisiko-Systeme nach Anhang III.',
   'compliance_deadline', '2026-08-02', 'EU', 'eu_ai_act', 'critical', 120, false, 'd0e1f2a3-b4c5-6789-3456-abcdef012345'),
  ('e3300000-0000-4000-8000-000000000204', 'Cyber Resilience Act: Meldepflichten', 'Meldung aktiv ausgenutzter Schwachstellen und schwerwiegender Vorfaelle.',
   'reporting_deadline', '2026-09-11', 'EU', 'cra', 'high', 60, false, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123'),
  ('e3300000-0000-4000-8000-000000000205', 'Cyber Resilience Act: Uebergangsfrist endet', 'Alle Anforderungen der Verordnung (EU) 2024/2847 gelten.',
   'transition_period', '2027-12-11', 'EU', 'cra', 'medium', 180, false, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123'),
  ('e3300000-0000-4000-8000-000000000206', 'Jaehrliche Ueberpruefung des IKT-Risikorahmens', 'Interne Frist fuer die Ueberpruefung nach Art. 6 DORA.',
   'compliance_deadline', '2026-12-15', 'EU', 'dora', 'medium', 30, false, '8c148f0a-f558-4a9f-8886-a3d7096da6cf')
) AS v(id, title, descr, etype, at, juris, fw, prio, remind, done, assignee)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;
