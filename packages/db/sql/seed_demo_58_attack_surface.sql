-- =============================================================================
-- ARCTOS demo data seed 58 -- attack surface of the demo assets (OP-408)
--
-- The attack path analysis starts at assets exposed to the internet or to
-- partners and ends at crown jewels, over asset connections. No demo asset
-- had an exposure, none was a crown jewel and no two assets were connected,
-- so the analysis could only report "no entry points".
--
--   asset.exposure, asset.is_crown_jewel   on the ten assets of seed 01
--   entity_reference (asset -> asset, connects_to)   eight connections
--
-- With the open vulnerabilities of seed 01 (CRM, database server, mail
-- gateway) the analysis finds paths from the perimeter firewall and the mail
-- gateway to the ERP system and the database server.
--
-- Depends on: seed_demo_01_assets_isms (assets, vulnerabilities).
-- Idempotent: updates by id, connections ON CONFLICT DO NOTHING.
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);

UPDATE asset AS a
   SET exposure = v.exposure, is_crown_jewel = v.crown
  FROM (VALUES
    ('d0000000-0000-0000-0000-000000000402', 'internal', true),  -- ERP-System
    ('d0000000-0000-0000-0000-000000000403', 'internal', false), -- CRM-System
    ('d0000000-0000-0000-0000-000000000404', 'partner',  false), -- Cloud-Gehaltsabrechnung
    ('d0000000-0000-0000-0000-000000000405', 'internal', false), -- Applikationsserver
    ('d0000000-0000-0000-0000-000000000406', 'internal', true),  -- Datenbankserver
    ('d0000000-0000-0000-0000-000000000407', 'internet', false), -- Firewall (Perimeter)
    ('d0000000-0000-0000-0000-000000000408', 'internet', false), -- E-Mail-Gateway
    ('d0000000-0000-0000-0000-000000000409', 'partner',  false), -- Cloud-Speicher
    ('d0000000-0000-0000-0000-00000000040a', 'isolated', false)  -- Backup-System
  ) AS v(id, exposure, crown)
 WHERE a.id = v.id::uuid
   AND a.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
   AND a.exposure IS NULL;

INSERT INTO entity_reference (org_id, source_type, source_id, target_type,
  target_id, relationship)
SELECT 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'asset', s.id, 'asset', t.id,
       'connects_to'
FROM (VALUES
  ('d0000000-0000-0000-0000-000000000407', 'd0000000-0000-0000-0000-000000000405'), -- Firewall -> Applikationsserver
  ('d0000000-0000-0000-0000-000000000407', 'd0000000-0000-0000-0000-000000000408'), -- Firewall -> E-Mail-Gateway
  ('d0000000-0000-0000-0000-000000000408', 'd0000000-0000-0000-0000-000000000403'), -- E-Mail-Gateway -> CRM-System
  ('d0000000-0000-0000-0000-000000000405', 'd0000000-0000-0000-0000-000000000402'), -- Applikationsserver -> ERP-System
  ('d0000000-0000-0000-0000-000000000405', 'd0000000-0000-0000-0000-000000000406'), -- Applikationsserver -> Datenbankserver
  ('d0000000-0000-0000-0000-000000000403', 'd0000000-0000-0000-0000-000000000406'), -- CRM-System -> Datenbankserver
  ('d0000000-0000-0000-0000-000000000404', 'd0000000-0000-0000-0000-000000000402'), -- Cloud-Gehaltsabrechnung -> ERP-System
  ('d0000000-0000-0000-0000-00000000040a', 'd0000000-0000-0000-0000-000000000406')  -- Backup-System -> Datenbankserver
) AS v(source_id, target_id)
JOIN asset s ON s.id = v.source_id::uuid
JOIN asset t ON t.id = v.target_id::uuid
ON CONFLICT DO NOTHING;
