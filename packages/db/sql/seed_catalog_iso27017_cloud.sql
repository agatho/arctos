-- ============================================================================
-- ARCTOS Seed: ISO/IEC 27017:2015 — Cloud Security Controls
-- Source: ISO/IEC 27017:2015 (Code of practice for information security
--         controls based on ISO/IEC 27002 for cloud services)
--
-- Structure: Controls are either (a) implementation guidance for existing
-- ISO 27002 controls in cloud context, or (b) cloud-specific extension
-- controls (CLD.x). This seed includes the 7 cloud-specific extension
-- controls plus the most important cloud implementation guidance items.
--
-- Target modules: isms (cloud connector workloads, SaaS metering)
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, language, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-270170000001',
  'ISO/IEC 27017:2015 Cloud Security',
  'Code of practice for information security controls based on ISO/IEC 27002 for cloud services. Includes 7 cloud-specific extension controls (CLD) plus cloud implementation guidance for ISO 27002 controls.',
  'control', 'platform', 'iso_27017_2015', '2015', 'en', true, '{isms,ics,tprm}'
) ON CONFLICT (id) DO NOTHING;

-- >>> [OP-527] German name of catalog "iso_27017_2015" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('iso_27017_2015', 'ISO/IEC 27017:2015 Cloud-Sicherheit', 'Leitfaden für Informationssicherheitsmaßnahmen für Cloud-Dienste auf Grundlage von ISO/IEC 27002. Enthält 7 cloudspezifische Zusatzmaßnahmen (CLD) sowie Umsetzungshinweise für die Cloud zu den Maßnahmen der ISO 27002.')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

-- ============================================================================
-- Cloud Extension Controls (CLD.x) — unique to ISO 27017
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, name_de, description, description_de, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-270170000001', 'CLD', 'Cloud-specific Extension Controls', 'Cloudspezifische Zusatzmaßnahmen', 'Controls unique to ISO 27017, additional to ISO 27002', 'Maßnahmen, die ISO 27017 zusätzlich zu ISO 27002 enthält', 0, 100, 'active'),
('c0000000-0000-0000-0000-270170000001', 'CLD.6.3.1', 'Shared roles and responsibilities within cloud computing environment', 'Geteilte Rollen und Verantwortlichkeiten in der Cloud', 'Customer and cloud provider settle together which security tasks each side owns, and write that division of responsibility down.', 'Kunde und Cloud-Anbieter legen gemeinsam fest, welche Sicherheitsaufgaben bei welcher Seite liegen, und halten diese Aufteilung schriftlich fest.', 1, 110, 'active'),
('c0000000-0000-0000-0000-270170000001', 'CLD.8.1.5', 'Removal of cloud service customer assets', 'Entfernung von Cloud-Kunden-Assets', 'When the service ends, everything the customer has placed with the provider is taken out of the provider''s environment and handed back without delay.', 'Endet der Dienst, wird alles, was der Kunde beim Anbieter hinterlegt hat, ohne Verzögerung aus dessen Umgebung entfernt und zurückgegeben.', 1, 120, 'active'),
('c0000000-0000-0000-0000-270170000001', 'CLD.9.5.1', 'Segregation in virtual computing environments', 'Trennung in virtuellen Rechenumgebungen', 'Isolates each customer''s virtual environment so that other tenants and unauthorised people cannot reach into it.', 'Isoliert die virtuelle Umgebung jedes Kunden, sodass andere Mandanten und unbefugte Personen keinen Zugriff darauf haben.', 1, 130, 'active'),
('c0000000-0000-0000-0000-270170000001', 'CLD.9.5.2', 'Virtual machine hardening', 'Härtung virtueller Maschinen', 'Virtual machines running in the cloud get a secure baseline configuration whose strictness matches what the business requires of them.', 'Virtuelle Maschinen in der Cloud erhalten eine sichere Grundkonfiguration, deren Strenge dem entspricht, was das Geschäft von ihnen verlangt.', 1, 140, 'active'),
('c0000000-0000-0000-0000-270170000001', 'CLD.12.1.5', 'Administrator''s operational security', 'Operative Sicherheit für Administratoren', 'Administrative work in the cloud environment follows written procedures, and its execution is watched so that errors or misuse are noticed.', 'Administrative Tätigkeiten in der Cloud-Umgebung folgen schriftlichen Verfahren, und ihre Ausführung wird beobachtet, damit Fehler oder Missbrauch auffallen.', 1, 150, 'active'),
('c0000000-0000-0000-0000-270170000001', 'CLD.12.4.5', 'Monitoring of cloud services', 'Überwachung von Cloud-Diensten', 'The customer is given the means to observe agreed aspects of how the cloud services it relies on are operating.', 'Der Kunde erhält die Mittel, vereinbarte Aspekte des Betriebs der von ihm genutzten Cloud-Dienste zu beobachten.', 1, 160, 'active'),
('c0000000-0000-0000-0000-270170000001', 'CLD.13.1.4', 'Alignment of security management for virtual and physical networks', 'Abstimmung Sicherheitsmanagement virtueller und physischer Netzwerke', 'Whenever virtual networks are set up, their configuration is checked against the physical network so both follow the provider''s network security policy consistently.', 'Bei jeder Einrichtung virtueller Netze wird deren Konfiguration mit dem physischen Netz abgeglichen, damit beide die Netzsicherheitsrichtlinie des Anbieters einheitlich umsetzen.', 1, 170, 'active'),

-- ============================================================================
-- Cloud Implementation Guidance for selected ISO 27002 controls
-- (Only the most cloud-relevant controls included; full ISO 27002 reference)
-- ============================================================================
('c0000000-0000-0000-0000-270170000001', 'CLD-IG', 'Cloud Implementation Guidance for ISO 27002', 'Cloud-Umsetzungsleitfaden zu ISO 27002', 'Cloud-specific implementation guidance for ISO 27002 controls', 'Cloudspezifische Umsetzungshinweise zu Maßnahmen der ISO 27002', 0, 200, 'active'),
('c0000000-0000-0000-0000-270170000001', '5.1.1-CLD', 'Policies for information security (cloud context)', 'IS-Richtlinien (Cloud-Kontext)', 'Cloud customer policies should include cloud usage; cloud provider policies should address shared responsibility models.', 'Cloud-Kunden-Richtlinien müssen Cloud-Nutzung adressieren; Cloud-Provider-Richtlinien müssen Shared-Responsibility-Modelle berücksichtigen.', 1, 210, 'active'),
('c0000000-0000-0000-0000-270170000001', '6.1.1-CLD', 'Information security roles in cloud', 'IS-Rollen in der Cloud', 'Roles reflect how responsibilities are split between cloud customer and cloud provider, and a responsibility matrix documents that split.', 'Rollen müssen die Cloud-Kunden/Provider-Trennung widerspiegeln; eine Verantwortungsmatrix ist zu dokumentieren.', 1, 220, 'active'),
('c0000000-0000-0000-0000-270170000001', '8.1.1-CLD', 'Inventory of cloud assets', 'Inventar von Cloud-Assets', 'The cloud customer keeps an inventory of the cloud services it uses and of the assets it stores in them.', 'Der Cloud-Kunde muss ein Inventar genutzter Cloud-Dienste und der dort gespeicherten Assets pflegen.', 1, 230, 'active'),
('c0000000-0000-0000-0000-270170000001', '8.2.2-CLD', 'Labeling of information in the cloud', 'Kennzeichnung von Informationen in der Cloud', 'Information classification labels must remain valid in cloud storage and transmission.', 'Klassifizierungslabels müssen auch in Cloud-Speicherung und -Übertragung erhalten bleiben.', 1, 240, 'active'),
('c0000000-0000-0000-0000-270170000001', '9.2.1-CLD', 'User registration in cloud services', 'Benutzerregistrierung in Cloud-Diensten', 'User lifecycle (joiner-mover-leaver) for cloud services must be coordinated with on-prem identity systems.', 'Benutzer-Lifecycle (joiner-mover-leaver) für Cloud-Dienste muss mit On-Prem-Identity-Systemen koordiniert werden.', 1, 250, 'active'),
('c0000000-0000-0000-0000-270170000001', '9.4.1-CLD', 'Information access restriction (cloud context)', 'Zugriffsbeschränkung Informationen (Cloud-Kontext)', 'Cloud-customer access controls must be reviewed periodically against the cloud-provider IAM.', 'Cloud-Kunden-Zugriffskontrollen müssen regelmäßig gegen das Provider-IAM abgeglichen werden.', 1, 260, 'active'),
('c0000000-0000-0000-0000-270170000001', '10.1.1-CLD', 'Cryptographic controls in the cloud', 'Kryptographische Maßnahmen in der Cloud', 'Customer-managed keys (BYOK/HYOK) where regulatory requirements demand control of encryption keys.', 'Kundenseitig verwaltete Schlüssel (BYOK/HYOK) bei regulatorischen Anforderungen an Schlüsselkontrolle.', 1, 270, 'active'),
('c0000000-0000-0000-0000-270170000001', '12.1.2-CLD', 'Change management of cloud services', 'Änderungsmanagement Cloud-Dienste', 'Cloud provider changes that affect customer security posture must be communicated and assessed.', 'Provider-Änderungen mit Auswirkung auf die Kunden-Sicherheitslage müssen kommuniziert und bewertet werden.', 1, 280, 'active'),
('c0000000-0000-0000-0000-270170000001', '12.4.1-CLD', 'Event logging in the cloud', 'Ereignisprotokollierung in der Cloud', 'The cloud customer configures logging to fit its internal monitoring, and the cloud provider makes audit logs available.', 'Der Cloud-Kunde muss Logging im Einklang mit internem Monitoring konfigurieren; der Provider muss Audit-Logs bereitstellen.', 1, 290, 'active'),
('c0000000-0000-0000-0000-270170000001', '13.1.1-CLD', 'Network security in cloud', 'Netzwerksicherheit Cloud', 'Network segmentation between tenants and security groups/NACLs must be configured by the customer.', 'Netzwerk-Segmentierung zwischen Mandanten sowie Security-Groups/NACLs müssen vom Kunden konfiguriert werden.', 1, 300, 'active'),
('c0000000-0000-0000-0000-270170000001', '14.1.1-CLD', 'Information security in cloud development', 'IS in Cloud-Entwicklung', 'Cloud-native applications must include IaC security review and supply-chain controls.', 'Cloud-native Anwendungen müssen IaC-Security-Review und Supply-Chain-Kontrollen beinhalten.', 1, 310, 'active'),
('c0000000-0000-0000-0000-270170000001', '15.1.1-CLD', 'Information security in supplier relationships (cloud)', 'IS in Lieferantenbeziehungen (Cloud)', 'Cloud-provider DDQ, SOC 2 reports, ISO 27001 certificates and exit clauses must be obtained and reviewed.', 'Cloud-Provider DDQ, SOC-2-Reports, ISO 27001-Zertifikate und Exit-Klauseln müssen eingeholt und überprüft werden.', 1, 320, 'active'),
('c0000000-0000-0000-0000-270170000001', '16.1.7-CLD', 'Collection of evidence (cloud)', 'Beweissicherung (Cloud)', 'Forensic evidence in shared cloud environments requires defined chain-of-custody with the provider.', 'Forensische Beweissicherung in geteilten Cloud-Umgebungen erfordert definierte Chain-of-Custody mit dem Provider.', 1, 330, 'active'),
('c0000000-0000-0000-0000-270170000001', '17.1.1-CLD', 'Continuity in cloud services', 'Kontinuität von Cloud-Diensten', 'BC/DR scenarios must include cloud-provider failure, regional outage and exit-on-demand.', 'BC/DR-Szenarien müssen Cloud-Provider-Ausfall, Regional-Outage und Exit-on-Demand abdecken.', 1, 340, 'active'),
('c0000000-0000-0000-0000-270170000001', '18.1.1-CLD', 'Identification of legal requirements in the cloud', 'Identifikation rechtlicher Anforderungen Cloud', 'Data residency, applicable law and export controls (incl. CLOUD Act) must be assessed per cloud region.', 'Daten-Residenz, anwendbares Recht und Exportkontrollen (inkl. CLOUD Act) müssen pro Cloud-Region bewertet werden.', 1, 350, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- Done. 7 CLD extension controls + 16 cloud implementation guidance items = 23 entries

-- >>> [OP-492] translations for "iso_27017_2015" — generated from sql/catalog-i18n/iso_27017_2015.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('CLD', 'Cloud-specific Extension Controls', 'Cloudspezifische Zusatzmaßnahmen', NULL, 'Maßnahmen, die ISO 27017 zusätzlich zu ISO 27002 enthält'),
  ('CLD-IG', 'Cloud Implementation Guidance for ISO 27002', 'Cloud-Umsetzungsleitfaden zu ISO 27002', NULL, 'Cloudspezifische Umsetzungshinweise zu Maßnahmen der ISO 27002')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'iso_27017_2015'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
