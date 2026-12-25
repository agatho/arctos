-- =============================================================================
-- ARCTOS demo data seed 36 -- regulatory horizon, second part: scan items from
-- a feed and their impact assessments (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   horizon_scan_item           item list, dashboard counts, item detail
--   horizon_impact_assessment   impact assessment list and detail
--
-- Since OP-351 the fetch job is the one writer of scan items. They are seeded
-- here exactly as it writes them, from one rss source:
--
--   * the source is PAUSED (is_active false) and its address is on the
--     reserved example.org domain, so no installation fetches anything; it
--     records a last successful fetch and the number of items that fetch
--     stored, as the job does;
--   * item type comes from the source's parser_config ("regulation"), the
--     classification stays "informational" -- the job's default, because a
--     feed entry does not say how critical it is, and no route changes it;
--   * external_id is the entry's link, jurisdiction and frameworks are the
--     source's, regulatory_body is the source's (none);
--   * statuses are the ones PATCH /horizon-scanner/items/[id] sets, with the
--     reviewer and time that route records on every change.
--
-- The entries are real acts published in the Official Journal of the EU,
-- with their own numbers and publication dates; the links follow the ELI
-- pattern of those acts.
--
-- Impact assessments as POST /horizon-scanner/impact-assessments creates
-- them (assessed_by is the author; no AI reasoning or confidence -- the route
-- writes neither) and as PATCH moves them: one approved with approver and
-- time, one still a draft.
--
-- Depends on: seed_demo_00 (tenant, personas). Independent of 33.
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e3600000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', true);
SELECT set_config('app.current_user_email', 'demo.compliance@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Thomas Schmidt', true);

INSERT INTO horizon_scan_source (id, org_id, name, source_type, url, jurisdiction,
                                 regulatory_body, frameworks, fetch_frequency_hours,
                                 parser_type, parser_config, is_active, last_fetched_at,
                                 last_fetch_error, total_items_fetched)
SELECT 'e3600000-0000-4000-8000-000000000101', o.id,
       'EU-Rechtsakte (Beispielfeed)', 'custom',
       'https://feeds.example.org/eu-rechtsakte.xml', 'EU', NULL,
       '{nis2,dora,cra,eu_ai_act,data_act}'::text[], 24,
       'rss', '{"itemType": "regulation"}'::jsonb, false,
       timestamptz '2025-01-10 06:40:00+00', NULL, 5
FROM organization o
WHERE o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Scan items, in the shape horizon-scanner-fetch writes them.
-- -----------------------------------------------------------------------------
INSERT INTO horizon_scan_item (id, org_id, source_id, external_id, title, summary,
                               item_type, classification, jurisdiction,
                               regulatory_body, affected_frameworks, published_at,
                               source_url, status, reviewed_by, reviewed_at)
SELECT v.id::uuid, s.org_id, s.id, v.link, v.title, v.summary,
       'regulation', 'informational', s.jurisdiction, s.regulatory_body,
       s.frameworks, v.published::timestamptz, v.link, v.status,
       v.reviewer::uuid, v.reviewed::timestamptz
FROM (VALUES
  ('e3600000-0000-4000-8000-000000000201',
   'http://data.europa.eu/eli/reg_impl/2024/2690/oj',
   'Durchfuehrungsverordnung (EU) 2024/2690 zur NIS-2-Richtlinie',
   'Technische und methodische Anforderungen an das Risikomanagement im Bereich der Cybersicherheit fuer digitale Dienste und Faelle, in denen ein Sicherheitsvorfall als erheblich gilt.',
   '2024-10-18 00:00:00+00', 'under_review',
   'd4e5f6a7-b8c9-0123-def0-456789abcdef', '2025-01-14 09:30:00+00'),
  ('e3600000-0000-4000-8000-000000000202',
   'http://data.europa.eu/eli/reg_del/2024/1774/oj',
   'Delegierte Verordnung (EU) 2024/1774 zur DORA',
   'Technische Regulierungsstandards fuer den IKT-Risikomanagementrahmen und den vereinfachten IKT-Risikomanagementrahmen.',
   '2024-06-25 00:00:00+00', 'acknowledged',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2025-01-13 15:10:00+00'),
  ('e3600000-0000-4000-8000-000000000203',
   'http://data.europa.eu/eli/reg/2024/2847/oj',
   'Verordnung (EU) 2024/2847 (Cyber Resilience Act)',
   'Horizontale Cybersicherheitsanforderungen fuer Produkte mit digitalen Elementen; Meldepflichten gelten ab dem 11.09.2026, die uebrigen Pflichten ab dem 11.12.2027.',
   '2024-11-20 00:00:00+00', 'assessed',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '2025-01-20 11:00:00+00'),
  ('e3600000-0000-4000-8000-000000000204',
   'http://data.europa.eu/eli/reg/2024/1689/oj',
   'Verordnung (EU) 2024/1689 (KI-Verordnung)',
   'Harmonisierte Vorschriften fuer kuenstliche Intelligenz; gestaffelte Geltung ab dem 02.02.2025.',
   '2024-07-12 00:00:00+00', 'triaged',
   'd0e1f2a3-b4c5-6789-3456-abcdef012345', '2025-01-15 08:45:00+00'),
  ('e3600000-0000-4000-8000-000000000205',
   'http://data.europa.eu/eli/reg/2023/2854/oj',
   'Verordnung (EU) 2023/2854 (Datenverordnung)',
   'Harmonisierte Vorschriften fuer einen fairen Datenzugang und eine faire Datennutzung; gilt ab dem 12.09.2025.',
   '2023-12-22 00:00:00+00', 'new', NULL, NULL)
) AS v(id, link, title, summary, published, status, reviewer, reviewed)
JOIN horizon_scan_source s ON s.id = 'e3600000-0000-4000-8000-000000000101'
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Impact assessments.
-- -----------------------------------------------------------------------------
INSERT INTO horizon_impact_assessment (id, org_id, scan_item_id, impact_level, impact_areas,
                                       affected_controls, affected_processes, required_actions,
                                       estimated_effort, compliance_deadline, assessed_by,
                                       approved_by, approved_at, status)
SELECT v.id::uuid, i.org_id, i.id, v.lvl, v.areas::jsonb, '[]'::jsonb, '[]'::jsonb,
       v.actions::jsonb, v.effort, v.deadline::date, v.author::uuid,
       v.approver::uuid, v.approved::timestamptz, v.status
FROM (VALUES
  ('e3600000-0000-4000-8000-000000000301', 'e3600000-0000-4000-8000-000000000203', 'high',
   '[{"module":"isms","area":"Schwachstellenmanagement","description":"Aktiv ausgenutzte Schwachstellen in eigenen Produkten mit digitalen Elementen sind binnen 24 Stunden zu melden.","severity":"high"},{"module":"tprm","area":"Lieferkette","description":"Zulieferkomponenten muessen eine Konformitaetsbewertung nachweisen.","severity":"medium"}]',
   '[{"action":"Meldeprozess fuer ausgenutzte Schwachstellen festlegen","priority":"high","deadline":"2026-06-30"},{"action":"Produktinventar auf Produkte mit digitalen Elementen pruefen","priority":"medium","deadline":"2026-03-31"}]',
   '30 Personentage', '2026-09-11', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2025-01-24 10:00:00+00', 'approved'),
  ('e3600000-0000-4000-8000-000000000302', 'e3600000-0000-4000-8000-000000000201', 'medium',
   '[{"module":"isms","area":"Vorfallbewertung","description":"Die Schwellen fuer erhebliche Sicherheitsvorfaelle sind mit der eigenen Klassifizierung abzugleichen.","severity":"medium"}]',
   '[{"action":"Klassifizierungsschema fuer Sicherheitsvorfaelle abgleichen","priority":"medium"}]',
   '10 Personentage', NULL, 'd4e5f6a7-b8c9-0123-def0-456789abcdef',
   NULL, NULL, 'draft')
) AS v(id, item, lvl, areas, actions, effort, deadline, author, approver, approved, status)
JOIN horizon_scan_item i ON i.id = v.item::uuid
ON CONFLICT (id) DO NOTHING;
