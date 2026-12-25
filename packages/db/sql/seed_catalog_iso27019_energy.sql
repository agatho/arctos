-- ============================================================================
-- ARCTOS Seed: ISO/IEC 27019:2017 — ISMS for Energy Utility Industry
-- Source: ISO/IEC 27019:2017 (Information security controls for the
--         energy utility industry; sector-specific extension to ISO 27002)
--
-- Structure: Sector-specific guidance for ISO 27002 controls plus 11
-- additional energy-utility-specific controls (ENR.x).
--
-- Target modules: isms (relevant for energy/utility tenants, KRITIS, NIS2 OES)
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, language, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-270190000001',
  'ISO/IEC 27019:2017 Energy Utility',
  'Sector-specific information security controls for the energy utility industry. Extends ISO 27002 with 11 ENR controls and process-control-system guidance.',
  'control', 'platform', 'iso_27019_2017', '2017', 'en', true, '{isms,bcms}'
) ON CONFLICT (id) DO NOTHING;

-- >>> [OP-527] German name of catalog "iso_27019_2017" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('iso_27019_2017', 'ISO/IEC 27019:2017 Energieversorgung', 'Branchenspezifische Informationssicherheitsmaßnahmen für die Energieversorgung. Ergänzt ISO 27002 um 11 ENR-Maßnahmen und Hinweise zu Prozessleitsystemen.')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

INSERT INTO catalog_entry (catalog_id, code, name, name_de, description, description_de, level, sort_order, status) VALUES
-- ── Energy-utility extension controls (ENR) ────────────────────────────────
('c0000000-0000-0000-0000-270190000001', 'ENR', 'Energy-utility extension controls', 'Energieversorgungs-Erweiterungs-Controls', 'Controls additional to ISO 27002 for the energy utility sector', 'Zusätzliche Controls über ISO 27002 hinaus für die Energieversorgungs-Branche', 0, 100, 'active'),
('c0000000-0000-0000-0000-270190000001', 'ENR.6.1.6', 'Identification of risks related to external parties', 'Identifikation von Risiken durch Dritte (PCS)', 'Looks at what can go wrong when outside parties get access to process control systems, and manages those risks before and during such access.', 'Betrachtet, was schiefgehen kann, wenn externe Parteien Zugang zu Prozessleitsystemen erhalten, und steuert diese Risiken vor und während eines solchen Zugangs.', 1, 110, 'active'),
('c0000000-0000-0000-0000-270190000001', 'ENR.6.1.7', 'Identification of risks related to non-utility users', 'Identifikation von Risiken durch Nicht-EVU-Nutzer', 'Assesses the risks posed by people who use utility systems without being the utility''s own employees, and decides how each risk is treated.', 'Bewertet die Risiken durch Personen, die Systeme des Versorgers nutzen, ohne bei ihm selbst angestellt zu sein, und entscheidet über die Behandlung jedes Risikos.', 1, 120, 'active'),
('c0000000-0000-0000-0000-270190000001', 'ENR.7.1.4', 'Equipment in non-controlled areas', 'Betriebsmittel in nicht überwachten Bereichen', 'Equipment spread across remote, unattended sites such as substations and field devices receives protection tailored to the lack of on-site supervision.', 'Betriebsmittel an entfernten, unbesetzten Standorten wie Umspannwerken und Feldgeräten erhalten einen Schutz, der auf die fehlende Aufsicht vor Ort zugeschnitten ist.', 1, 130, 'active'),
('c0000000-0000-0000-0000-270190000001', 'ENR.7.2.4', 'Securing communication networks', 'Sicherung von Kommunikationsnetzen', 'Networks that carry process control traffic, such as SCADA and telecontrol links based on IEC 60870/61850, are given dedicated security measures.', 'Netze, die Prozessleit-Verkehr transportieren, etwa SCADA- und Fernwirkverbindungen auf Basis von IEC 60870/61850, erhalten eigene Sicherheitsmaßnahmen.', 1, 140, 'active'),
('c0000000-0000-0000-0000-270190000001', 'ENR.10.1.1', 'Cryptographic controls in process control', 'Kryptographische Maßnahmen in der Prozessleittechnik', 'Encryption and other cryptographic measures for process control are chosen so they respect real-time behaviour, system performance and the limits of legacy protocols.', 'Verschlüsselung und andere kryptographische Maßnahmen für die Prozessleittechnik werden so gewählt, dass sie Echtzeitverhalten, Systemleistung und die Grenzen älterer Protokolle berücksichtigen.', 1, 150, 'active'),
('c0000000-0000-0000-0000-270190000001', 'ENR.11.2.4', 'Maintenance of equipment in geographically distributed areas', 'Wartung verteilter Betriebsmittel', 'Maintenance visits to process control equipment at remote or widely spread sites include checks of the equipment''s security state.', 'Wartungseinsätze an Prozessleit-Geräten an entfernten oder weit verteilten Standorten umfassen auch eine Prüfung des Sicherheitszustands der Geräte.', 1, 160, 'active'),
('c0000000-0000-0000-0000-270190000001', 'ENR.12.1.5', 'Recovery procedures for process control', 'Wiederherstellungsverfahren für Prozessleittechnik', 'Recovery plans for process control are built so that grid operation and protective relaying keep working, or come back, during restoration.', 'Wiederherstellungspläne für die Prozessleittechnik sind so angelegt, dass Netzbetrieb und Schutztechnik während der Wiederherstellung weiterlaufen oder schnell zurückkehren.', 1, 170, 'active'),
('c0000000-0000-0000-0000-270190000001', 'ENR.12.6.3', 'Software installation in process control systems', 'Software-Installation in Prozessleitsystemen', 'New or updated software is put onto process control systems only within change windows that the vendor has validated.', 'Neue oder aktualisierte Software wird auf Prozessleitsystemen nur innerhalb von Änderungsfenstern eingespielt, die der Hersteller validiert hat.', 1, 180, 'active'),
('c0000000-0000-0000-0000-270190000001', 'ENR.13.2.5', 'Security of communications between control centres', 'Sicherheit der Leitstellen-Kommunikation', 'Links between control centres, for example between grid operators, are protected using means such as mutual TLS, IPsec or dedicated lines.', 'Verbindungen zwischen Leitstellen, etwa zwischen Netzbetreibern, werden mit Mitteln wie gegenseitigem TLS, IPsec oder dedizierten Leitungen geschützt.', 1, 190, 'active'),
('c0000000-0000-0000-0000-270190000001', 'ENR.16.1.3', 'Reporting of weak points in process control', 'Meldung von Schwachstellen in Prozessleittechnik', 'Sets up a reporting path for weaknesses found in process control systems, including onward reporting to bodies such as CERT-Bund or E-ISAC.', 'Richtet einen Meldeweg für Schwachstellen in Prozessleitsystemen ein, einschließlich der Weitermeldung an Stellen wie CERT-Bund oder E-ISAC.', 1, 200, 'active'),
('c0000000-0000-0000-0000-270190000001', 'ENR.17.2.2', 'Continuity of process control', 'Kontinuität der Prozessleittechnik', 'Continuity planning keeps the essential process control functions available during a crisis, including the ability to restart the grid from a black start.', 'Die Kontinuitätsplanung hält die wesentlichen Prozessleitfunktionen in einer Krise verfügbar, einschließlich der Fähigkeit, das Netz per Schwarzstart wieder hochzufahren.', 1, 210, 'active'),

-- ── Sector-specific implementation guidance ────────────────────────────────
('c0000000-0000-0000-0000-270190000001', 'EUI-IG', 'Sector-specific implementation guidance', 'Branchenspezifische Implementierungshinweise', 'Selected ISO 27002 controls with energy-utility-specific guidance', 'Ausgewählte ISO 27002 Controls mit branchenspezifischen Hinweisen', 0, 300, 'active'),
('c0000000-0000-0000-0000-270190000001', 'EUI.A.5.1', 'Information security policy (energy)', 'IS-Richtlinie (Energiesektor)', 'IS-Policy must explicitly cover process control systems, smart grid components and KRITIS obligations.', 'IS-Richtlinie muss Prozessleittechnik, Smart-Grid-Komponenten und KRITIS-Pflichten explizit abdecken.', 1, 310, 'active'),
('c0000000-0000-0000-0000-270190000001', 'EUI.A.6.1', 'Roles for OT security', 'Rollen für OT-Sicherheit', 'IT security and OT security are assigned as separate roles that coordinate closely with each other.', 'Eigenständige Rollen für IT-Sicherheit und OT-Sicherheit müssen mit klarer Koordination zugewiesen werden.', 1, 320, 'active'),
('c0000000-0000-0000-0000-270190000001', 'EUI.A.8.1', 'Inventory of OT assets', 'Inventar OT-Assets', 'The OT/PCS asset inventory records vendor, firmware version, network zone and safety classification for each asset.', 'OT/PCS-Asset-Inventar muss Hersteller, Firmware-Version, Netzwerkzone und Sicherheitsklassifizierung umfassen.', 1, 330, 'active'),
('c0000000-0000-0000-0000-270190000001', 'EUI.A.13.1', 'Network segmentation for OT', 'Netzwerksegmentierung OT', 'Strict zone-based segmentation between IT-Office, OT-Process, Safety and Field-Bus networks (Purdue model levels 0–4).', 'Strikte zonenbasierte Segmentierung zwischen IT-Office, OT-Prozess, Sicherheits- und Feldbus-Netzwerken (Purdue-Modell Ebenen 0–4).', 1, 340, 'active'),
('c0000000-0000-0000-0000-270190000001', 'EUI.A.14.2', 'Secure development for OT', 'Sichere Entwicklung für OT', 'Development of OT applications takes safety functions into account and must not cause regressions in protective relaying logic.', 'OT-Anwendungsentwicklung muss Sicherheitsfunktionen berücksichtigen und darf keine Regressionen bei Schutzlogik einführen.', 1, 350, 'active'),
('c0000000-0000-0000-0000-270190000001', 'EUI.A.16.1', 'Incident management for OT', 'Incident-Management für OT', 'OT incident handling assesses the impact on grid stability straight away and covers the notification to the BNetzA.', 'Incident-Handling-Verfahren für OT müssen unmittelbare Bewertung der Netzstabilitäts-Auswirkungen und BNetzA-Meldung einschließen.', 1, 360, 'active'),
('c0000000-0000-0000-0000-270190000001', 'EUI.A.17.1', 'BCM for energy utility', 'BCM für Energieversorgung', 'BCM scenarios cover grid blackout, cascading failures, ransomware on SCADA systems and physical attacks on substations.', 'BCM-Szenarien müssen Netz-Blackout, kaskadierende Ausfälle, Ransomware auf SCADA und physische Angriffe auf Umspannwerke einschließen.', 1, 370, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- Done. 11 ENR + 7 EUI guidance items = 18 ISO 27019 entries
