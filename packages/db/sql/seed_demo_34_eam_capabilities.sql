-- =============================================================================
-- ARCTOS demo data seed 34 -- enterprise architecture, second part: the
-- capability map, the technology radar, application interfaces and data
-- flows (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   business_capability           capability map, heat maps, EAM dashboards
--   technology_entry              technology radar
--   technology_application_link   radar detail, application detail
--   application_interface         application detail, interface catalogue
--   data_flow                     data flow diagram, cross-border view
--
-- seed_demo_16 created the landscape (applications, nodes, one capability)
-- and its relationships. This builds the views that sit on top of it.
--
-- Capabilities are created the way POST /eam/capabilities creates them: an
-- architecture_element of layer 'business' and type 'business_capability'
-- first, then the business_capability row pointing at it, its level one
-- deeper than its parent (at most 4). The existing capability of seed 16
-- (Vertragsmanagement) becomes a level-2 child under Beschaffung.
--
-- Values are the ones the API validates against
-- (packages/shared/src/schemas/eam.ts, eam-advanced.ts, eam-dashboards.ts).
-- The radar names languages and open-source projects only and leaves the
-- vendor field empty. Flows carrying personal data point at the RoPA entries
-- of seed_demo_02 that describe them.
--
-- Depends on: seed_demo_00, seed_demo_02 (RoPA), seed_demo_16 (landscape).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e3400000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);
SELECT set_config('app.current_user_email', 'demo.ciso@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Sarah Mueller', true);

-- -----------------------------------------------------------------------------
-- Capability elements (the existing Vertragsmanagement element is reused).
-- -----------------------------------------------------------------------------
INSERT INTO architecture_element (id, org_id, name, description, layer, type, status,
                                  governance_status, created_by)
SELECT v.id::uuid, o.id, v.name, v.descr, 'business', 'business_capability', 'active',
       'approved', '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
FROM (VALUES
  ('e3400000-0000-4000-8000-000000000101', 'Unternehmenssteuerung', 'Strategie, Planung, Governance.'),
  ('e3400000-0000-4000-8000-000000000102', 'Beschaffung', 'Einkauf von Waren und Leistungen.'),
  ('e3400000-0000-4000-8000-000000000103', 'Vertrieb und Service', 'Auftragsgewinnung und Kundenbetreuung.'),
  ('e3400000-0000-4000-8000-000000000104', 'Logistik', 'Transport, Lager, Zustellung.'),
  ('e3400000-0000-4000-8000-000000000105', 'Risiko- und Compliance-Management', NULL),
  ('e3400000-0000-4000-8000-000000000106', 'Lieferantenmanagement', NULL),
  ('e3400000-0000-4000-8000-000000000107', 'Auftragsmanagement', NULL),
  ('e3400000-0000-4000-8000-000000000108', 'Reklamationsmanagement', NULL),
  ('e3400000-0000-4000-8000-000000000109', 'Tourenplanung', NULL),
  ('e3400000-0000-4000-8000-000000000110', 'Lagerverwaltung', NULL)
) AS v(id, name, descr)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- The capability map: parents first, children carry the parent's level + 1.
-- -----------------------------------------------------------------------------
INSERT INTO business_capability (id, org_id, element_id, parent_id, level, sort_order,
                                 maturity_level, strategic_importance, functional_coverage,
                                 strategic_alignment, lifecycle_status, governance_status,
                                 responsible_id)
SELECT v.id::uuid, e.org_id, e.id, NULL, 1, v.ord, v.maturity, v.imp, v.cov, v.align,
       v.life, 'approved', v.resp::uuid
FROM (VALUES
  ('e3400000-0000-4000-8000-000000000201', 'e3400000-0000-4000-8000-000000000101', 0, 3, 'core',       'partial', 'aligned',    'active',       '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e3400000-0000-4000-8000-000000000202', 'e3400000-0000-4000-8000-000000000102', 1, 3, 'supporting', 'full',    'aligned',    'active',       'f6a7b8c9-d0e1-2345-f012-6789abcdef01'),
  ('e3400000-0000-4000-8000-000000000203', 'e3400000-0000-4000-8000-000000000103', 2, 2, 'core',       'partial', 'partially',  'transforming', 'a7b8c9d0-e1f2-3456-0123-789abcdef012'),
  ('e3400000-0000-4000-8000-000000000204', 'e3400000-0000-4000-8000-000000000104', 3, 4, 'core',       'full',    'aligned',    'active',       'f6a7b8c9-d0e1-2345-f012-6789abcdef01')
) AS v(id, elem, ord, maturity, imp, cov, align, life, resp)
JOIN architecture_element e ON e.id = v.elem::uuid
ON CONFLICT DO NOTHING;

INSERT INTO business_capability (id, org_id, element_id, parent_id, level, sort_order,
                                 maturity_level, strategic_importance, functional_coverage,
                                 strategic_alignment, lifecycle_status, governance_status,
                                 responsible_id)
SELECT v.id::uuid, e.org_id, e.id, p.id, p.level + 1, v.ord, v.maturity, v.imp, v.cov, v.align,
       v.life, 'approved', v.resp::uuid
FROM (VALUES
  ('e3400000-0000-4000-8000-000000000211', 'e3400000-0000-4000-8000-000000000105', 'e3400000-0000-4000-8000-000000000201', 0, 3, 'core',       'partial', 'aligned',    'active',       'e1f2a3b4-c5d6-7890-4567-bcdef0123456'),
  ('e3400000-0000-4000-8000-000000000212', 'e1600000-0000-4000-8000-000000001001', 'e3400000-0000-4000-8000-000000000202', 0, 2, 'supporting', 'partial', 'partially',  'transforming', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01'),
  ('e3400000-0000-4000-8000-000000000213', 'e3400000-0000-4000-8000-000000000106', 'e3400000-0000-4000-8000-000000000202', 1, 3, 'supporting', 'full',    'aligned',    'active',       'f6a7b8c9-d0e1-2345-f012-6789abcdef01'),
  ('e3400000-0000-4000-8000-000000000214', 'e3400000-0000-4000-8000-000000000107', 'e3400000-0000-4000-8000-000000000203', 0, 3, 'core',       'full',    'aligned',    'active',       'a7b8c9d0-e1f2-3456-0123-789abcdef012'),
  ('e3400000-0000-4000-8000-000000000215', 'e3400000-0000-4000-8000-000000000108', 'e3400000-0000-4000-8000-000000000203', 1, 1, 'supporting', 'none',    'misaligned', 'planned',      'a7b8c9d0-e1f2-3456-0123-789abcdef012'),
  ('e3400000-0000-4000-8000-000000000216', 'e3400000-0000-4000-8000-000000000109', 'e3400000-0000-4000-8000-000000000204', 0, 4, 'core',       'full',    'aligned',    'active',       'f6a7b8c9-d0e1-2345-f012-6789abcdef01'),
  ('e3400000-0000-4000-8000-000000000217', 'e3400000-0000-4000-8000-000000000110', 'e3400000-0000-4000-8000-000000000204', 1, 2, 'commodity',  'partial', 'partially',  'retiring',     'f6a7b8c9-d0e1-2345-f012-6789abcdef01')
) AS v(id, elem, parent, ord, maturity, imp, cov, align, life, resp)
JOIN architecture_element e ON e.id = v.elem::uuid
JOIN business_capability p ON p.id = v.parent::uuid
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Technology radar and where each technology is used.
-- -----------------------------------------------------------------------------
INSERT INTO technology_entry (id, org_id, name, category, quadrant, ring, version_in_use,
                              latest_version, vendor, description, rationale, moved_from,
                              moved_at, website_url)
SELECT v.id::uuid, o.id, v.name, v.cat, v.quad, v.ring, v.inuse, v.latest, NULL, v.descr,
       v.why, v.moved_from, v.moved_at::timestamptz, NULL
FROM (VALUES
  ('e3400000-0000-4000-8000-000000000301', 'TypeScript',  'language',       'languages_frameworks', 'adopt',  '5.9',  '6.0',  'Standardsprache fuer neue Webanwendungen.', 'Typpruefung senkt Fehler in Schnittstellen.', 'trial', '2025-03-01 00:00:00+00'),
  ('e3400000-0000-4000-8000-000000000302', 'Java',        'language',       'languages_frameworks', 'adopt',  '17',   '25',   'Laufzeit der ERP-Erweiterungen.', NULL, NULL, NULL),
  ('e3400000-0000-4000-8000-000000000303', 'COBOL',       'language',       'languages_frameworks', 'hold',   NULL,   NULL,   'Altbestand in der Lagerverwaltung.', 'Keine neuen Entwicklungen; Abloesung mit der Lagerverwaltung.', 'assess', '2024-11-01 00:00:00+00'),
  ('e3400000-0000-4000-8000-000000000304', 'PostgreSQL',  'database',       'data_management',      'adopt',  '16',   '18',   'Relationale Standarddatenbank.', NULL, NULL, NULL),
  ('e3400000-0000-4000-8000-000000000305', 'Kubernetes',  'infrastructure', 'infrastructure',       'trial',  '1.31', '1.34', 'Containerbetrieb fuer neue Dienste.', 'Erste Dienste produktiv, Betriebsmodell noch in Erprobung.', 'assess', '2026-02-01 00:00:00+00'),
  ('e3400000-0000-4000-8000-000000000306', 'Apache Kafka','platform',       'data_management',      'assess', NULL,   '4.1',  'Ereignisstrom zwischen ERP und Logistik.', 'Pruefung als Ersatz fuer naechtliche Dateiuebertragungen.', NULL, NULL),
  ('e3400000-0000-4000-8000-000000000307', 'OpenTelemetry','tool',          'tools',                'trial',  '1.40', '1.40', 'Einheitliche Telemetrie fuer Anwendungen.', NULL, NULL, NULL)
) AS v(id, name, cat, quad, ring, inuse, latest, descr, why, moved_from, moved_at)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

INSERT INTO technology_application_link (id, technology_id, element_id, org_id, version_used, notes)
SELECT v.id::uuid, t.id, e.id, e.org_id, v.ver, v.notes
FROM (VALUES
  ('e3400000-0000-4000-8000-000000000401', 'e3400000-0000-4000-8000-000000000302', 'e1600000-0000-4000-8000-000000002001', '17', 'Erweiterungen und Schnittstellen'),
  ('e3400000-0000-4000-8000-000000000402', 'e3400000-0000-4000-8000-000000000304', 'e1600000-0000-4000-8000-000000002004', '16', NULL),
  ('e3400000-0000-4000-8000-000000000403', 'e3400000-0000-4000-8000-000000000304', 'e1600000-0000-4000-8000-000000002003', '15', 'Upgrade auf 16 geplant'),
  ('e3400000-0000-4000-8000-000000000404', 'e3400000-0000-4000-8000-000000000301', 'e1600000-0000-4000-8000-000000002007', '5.9', NULL),
  ('e3400000-0000-4000-8000-000000000405', 'e3400000-0000-4000-8000-000000000305', 'e1600000-0000-4000-8000-000000002007', '1.31', 'Erster Dienst im Cluster'),
  ('e3400000-0000-4000-8000-000000000406', 'e3400000-0000-4000-8000-000000000307', 'e1600000-0000-4000-8000-000000002007', '1.40', NULL)
) AS v(id, tech, elem, ver, notes)
JOIN technology_entry t ON t.id = v.tech::uuid
JOIN architecture_element e ON e.id = v.elem::uuid
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Application interfaces.
-- -----------------------------------------------------------------------------
INSERT INTO application_interface (id, org_id, element_id, name, description, interface_type,
                                   direction, protocol, authentication, data_format,
                                   sla_availability)
SELECT v.id::uuid, e.org_id, e.id, v.name, v.descr, v.itype, v.dir, v.proto, v.auth, v.fmt, v.sla
FROM (VALUES
  ('e3400000-0000-4000-8000-000000000501', 'e1600000-0000-4000-8000-000000002001', 'Auftrags-API',          'Anlage und Abfrage von Auftraegen.', 'rest_api',      'provides', 'HTTPS', 'oauth2', 'json', 99.5),
  ('e3400000-0000-4000-8000-000000000502', 'e1600000-0000-4000-8000-000000002001', 'Rechnungsexport',       'Naechtlicher Export an die Buchhaltung.', 'file_transfer', 'provides', 'SFTP',  'mtls',   'csv',  99.0),
  ('e3400000-0000-4000-8000-000000000503', 'e1600000-0000-4000-8000-000000002005', 'Kundenabgleich',        'Liest Kundenstammdaten aus dem ERP.', 'rest_api',      'consumes', 'HTTPS', 'oauth2', 'json', NULL),
  ('e3400000-0000-4000-8000-000000000504', 'e1600000-0000-4000-8000-000000002004', 'Berichtsdaten-Import',  'Liest Auftrags- und Finanzdaten.', 'database_link', 'consumes', NULL,    'basic',  'binary', NULL),
  ('e3400000-0000-4000-8000-000000000505', 'e1600000-0000-4000-8000-000000002002', 'Stammdaten-Abgleich',   'Personalstammdaten an das ERP.', 'soap',          'provides', 'HTTPS', 'saml',   'xml',  98.0)
) AS v(id, elem, name, descr, itype, dir, proto, auth, fmt, sla)
JOIN architecture_element e ON e.id = v.elem::uuid
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Data flows. hosting_* are country codes (max 5 characters per the API).
-- -----------------------------------------------------------------------------
INSERT INTO data_flow (id, org_id, source_element_id, target_element_id, name, description,
                       data_categories, contains_personal_data, transfer_mechanism,
                       encryption_in_transit, encryption_at_rest, frequency, volume_per_day,
                       hosting_source, hosting_target, crosses_eu_border, legal_basis,
                       schrems_ii_safeguard, ropa_entry_id, status)
SELECT v.id::uuid, s.org_id, s.id, t.id, v.name, v.descr, v.cats::text[], v.pd, v.mech,
       v.transit, v.rest, v.freq, v.vol, v.hs, v.ht, v.border, v.basis, v.schrems,
       (SELECT r.id FROM ropa_entry r WHERE r.id = v.ropa::uuid), v.status
FROM (VALUES
  ('e3400000-0000-4000-8000-000000000601', 'e1600000-0000-4000-8000-000000002001', 'e1600000-0000-4000-8000-000000002004',
   'Auftrags- und Finanzdaten ins Berichtswesen', NULL, '{auftraege,finanzdaten}', false, 'database_replication',
   'tls', 'aes256', 'daily', '120 MB', 'DE', 'DE', false, NULL, NULL, NULL, 'active'),
  ('e3400000-0000-4000-8000-000000000602', 'e1600000-0000-4000-8000-000000002001', 'e1600000-0000-4000-8000-000000002005',
   'Kundenstammdaten an das CRM', NULL, '{kundendaten,kontaktdaten}', true, 'api',
   'tls', 'aes256', 'real_time', '4.000 Saetze', 'DE', 'DE', false, 'contract', NULL, 'd0000000-0000-0000-0000-000000000502', 'active'),
  ('e3400000-0000-4000-8000-000000000604', 'e1600000-0000-4000-8000-000000002002', 'e1600000-0000-4000-8000-000000002001',
   'Personalstammdaten an das ERP', NULL, '{beschaeftigtendaten}', true, 'api',
   'tls', 'aes256', 'daily', '300 Saetze', 'DE', 'DE', false, 'legal_obligation', NULL, 'd0000000-0000-0000-0000-000000000501', 'active'),
  ('e3400000-0000-4000-8000-000000000605', 'e1600000-0000-4000-8000-000000002001', 'e1600000-0000-4000-8000-000000002003',
   'Rechnungsbelege ins Dokumentenarchiv', 'Ersetzt die naechtliche Dateiuebertragung durch einen Ereignisstrom.', '{belege}', false, 'message_queue',
   'tls', 'aes256', 'real_time', NULL, 'DE', 'DE', false, NULL, NULL, NULL, 'planned')
) AS v(id, src, tgt, name, descr, cats, pd, mech, transit, rest, freq, vol, hs, ht, border, basis, schrems, ropa, status)
JOIN architecture_element s ON s.id = v.src::uuid
JOIN architecture_element t ON t.id = v.tgt::uuid
ON CONFLICT (id) DO NOTHING;
