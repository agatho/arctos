-- ============================================================================
-- ARCTOS Seed: IDW Prüfungsstandards (IDW PS 980, 981, 982, 983) and
-- IDW Praxishinweis 1/2016 (Tax Compliance Management Systems)
-- Source: Institut der Wirtschaftsprüfer in Deutschland e.V.
-- [OP-499] There is no IDW PS 986. Tax CMS are audited under IDW PS 980; the
-- IDW Praxishinweis 1/2016 describes how. The former PS986* entries are now
-- PH1-2016*; IDW PS 983 (internal audit systems) completes the PS 98x set.
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-1dae95000000',
  'IDW Auditing Standards (PS 980/981/982/983, PH 1/2016)',
  'IDW auditing standards for compliance, risk management, internal control and internal audit systems, and the IDW practice note on tax compliance management systems.',
  'control', 'platform', 'idw_ps', '2022', true, '{ics,audit}'
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "idw_ps" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name = COALESCE(v.name, c.name),
    name_de = v.name_de,
    description = COALESCE(v.description, c.description),
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('idw_ps', 'IDW Auditing Standards (PS 980/981/982/983, PH 1/2016)', 'IDW Prüfungsstandards (PS 980/981/982/983, PH 1/2016)', NULL, 'IDW Prüfungsstandards für Compliance-Management-, Risikomanagement-, interne Kontroll- und interne Revisionssysteme sowie der IDW Praxishinweis zu Tax-Compliance-Management-Systemen.')
) AS v(source, name, name_de, description, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name, c.name_de, c.description, c.description_de)
      IS DISTINCT FROM (COALESCE(v.name, c.name), v.name_de,
                        COALESCE(v.description, c.description), v.description_de);
-- <<< [OP-527] end of generated catalog name

-- ============================================================================
-- IDW PS 980: Principles for Proper Auditing of CMS
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-1dae95000000', 'PS980', 'IDW PS 980 — Compliance Management Systems', 'Principles for the proper auditing of compliance management systems. Defines 7 basic elements of an effective CMS.', 0, 100, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PS980-01', 'Compliance Culture', 'The tone at the top and management commitment that sets expectations for compliance behavior across the organization.', 1, 101, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PS980-02', 'Compliance Goals', 'The definition and documentation of specific compliance objectives derived from the regulatory and business environment.', 1, 102, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PS980-03', 'Compliance Risks', 'Systematic identification, assessment, and prioritization of compliance risks relevant to the organization.', 1, 103, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PS980-04', 'Compliance Program', 'Measures and controls designed to mitigate identified compliance risks, including policies, procedures, and training.', 1, 104, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PS980-05', 'Compliance Organization', 'Organizational structures, roles, responsibilities, and resources allocated to the compliance function.', 1, 105, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PS980-06', 'Compliance Communication', 'Communication processes ensuring that compliance requirements, expectations, and findings are shared with relevant stakeholders.', 1, 106, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PS980-07', 'Compliance Monitoring and Improvement', 'Ongoing monitoring, review, and continuous improvement of the compliance management system, including handling of compliance violations.', 1, 107, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- IDW PS 981: Principles for Proper Auditing of RMS
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-1dae95000000', 'PS981', 'IDW PS 981 — Risk Management Systems', 'Principles for the proper auditing of risk management systems. Defines the core elements for an effective RMS.', 0, 200, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PS981-01', 'Risk Culture', 'The attitudes, values, and behaviors that characterize how the organization considers risk in its daily activities and decision-making.', 1, 201, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PS981-02', 'Risk Strategy', 'The strategic framework defining risk appetite, risk tolerance, and the overall approach to managing risk across the organization.', 1, 202, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PS981-03', 'Risk Identification', 'Systematic processes for identifying existing and emerging risks that could affect the achievement of organizational objectives.', 1, 203, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PS981-04', 'Risk Assessment', 'Analysis and evaluation of identified risks in terms of likelihood and impact, using qualitative and quantitative methods.', 1, 204, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PS981-05', 'Risk Management and Control', 'Definition and implementation of risk responses including avoidance, mitigation, transfer, and acceptance, along with corresponding controls.', 1, 205, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PS981-06', 'Risk Monitoring', 'Continuous monitoring of risk exposures, control effectiveness, and changes in the risk profile, including key risk indicators.', 1, 206, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PS981-07', 'Risk Reporting', 'Regular and ad-hoc risk reporting to management and governance bodies, ensuring transparency and informed decision-making.', 1, 207, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- IDW PS 982: Principles for Proper Auditing of ICS
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-1dae95000000', 'PS982', 'IDW PS 982 — Internal Control Systems', 'Principles for the proper auditing of internal control systems. Based on the COSO Internal Control framework elements.', 0, 300, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PS982-01', 'Control Environment', 'The organizational structures, policies, standards, and processes that provide the basis for carrying out internal control across the entity.', 1, 301, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PS982-02', 'Risk Assessment', 'The entitys process for identifying and analyzing risks to the achievement of objectives, forming a basis for determining how risks should be managed.', 1, 302, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PS982-03', 'Control Activities', 'The policies and procedures that help ensure management directives are carried out, including approvals, authorizations, verifications, reconciliations, and segregation of duties.', 1, 303, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PS982-04', 'Information and Communication', 'The systems and processes that support the identification, capture, and exchange of information in a form and timeframe that enables people to carry out their responsibilities.', 1, 304, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PS982-05', 'Monitoring Activities', 'Ongoing evaluations, separate evaluations, or some combination of both used to ascertain whether each of the five components of internal control is present and functioning.', 1, 305, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- IDW PS 983: Principles for Proper Auditing of Internal Audit Systems
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-1dae95000000', 'PS983', 'IDW PS 983 — Internal Audit Systems', 'Principles for the proper auditing of internal audit systems (the internal audit function and its processes).', 0, 350, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- IDW Praxishinweis 1/2016: Tax CMS designed and audited under IDW PS 980
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-1dae95000000', 'PH1-2016', 'IDW PH 1/2016 — Tax Compliance Management Systems', 'IDW practice note on designing and auditing a tax compliance management system under IDW PS 980, applying the seven basic CMS elements to taxes.', 0, 400, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PH1-2016-01', 'Tax Compliance Culture', 'The overall attitude and commitment of management and employees towards tax compliance, including tone at the top.', 1, 401, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PH1-2016-02', 'Tax Compliance Goals', 'Clear definition of tax compliance objectives, including timely and correct filing of tax returns and payment of tax liabilities.', 1, 402, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PH1-2016-03', 'Tax Compliance Risks', 'Systematic identification, assessment, and prioritization of tax risks across all relevant tax types and jurisdictions.', 1, 403, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PH1-2016-04', 'Tax Compliance Program', 'Measures and procedures to mitigate identified tax risks, including process descriptions, checklists, and internal guidelines.', 1, 404, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PH1-2016-05', 'Tax Compliance Organization', 'Organizational structures, clear assignment of roles and responsibilities, and adequate resources for tax compliance functions.', 1, 405, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PH1-2016-06', 'Tax Compliance Communication', 'Communication processes for tax-relevant information, changes in tax legislation, and dissemination of tax compliance policies.', 1, 406, 'active'),
('c0000000-0000-0000-0000-1dae95000000', 'PH1-2016-07', 'Tax Compliance Monitoring and Improvement', 'Ongoing monitoring of tax compliance processes, evaluation of the Tax CMS effectiveness, and continuous improvement measures.', 1, 407, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- >>> [OP-492] translations for "idw_ps" — generated from sql/catalog-i18n/idw_ps.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('PS980', NULL, 'IDW PS 980 – Ordnungsmäßige Prüfung von Compliance-Management-Systemen', NULL, 'Grundsätze für die ordnungsmäßige Prüfung von Compliance-Management-Systemen (CMS); beschreibt sieben Grundelemente eines wirksamen CMS.'),
  ('PS980-01', NULL, 'Compliance-Kultur', NULL, 'Die Haltung der Unternehmensleitung („Tone at the Top“) und ihr Bekenntnis, mit denen Erwartungen an regelkonformes Verhalten in der gesamten Organisation gesetzt werden.'),
  ('PS980-02', NULL, 'Compliance-Ziele', NULL, 'Festlegung und Dokumentation konkreter Compliance-Ziele, die aus dem regulatorischen und geschäftlichen Umfeld abgeleitet werden.'),
  ('PS980-03', NULL, 'Compliance-Risiken', NULL, 'Systematische Identifikation, Beurteilung und Priorisierung der für die Organisation relevanten Compliance-Risiken.'),
  ('PS980-04', NULL, 'Compliance-Programm', NULL, 'Maßnahmen und Kontrollen zur Begrenzung der erkannten Compliance-Risiken, etwa Richtlinien, Verfahren und Schulungen.'),
  ('PS980-05', NULL, 'Compliance-Organisation', NULL, 'Aufbauorganisation, Rollen, Verantwortlichkeiten und Ressourcen, die der Compliance-Funktion zugeordnet sind.'),
  ('PS980-06', NULL, 'Compliance-Kommunikation', NULL, 'Kommunikationsprozesse, über die Compliance-Anforderungen, Erwartungen und Feststellungen an die relevanten Beteiligten weitergegeben werden.'),
  ('PS980-07', NULL, 'Compliance-Überwachung und Verbesserung', NULL, 'Laufende Überwachung, Überprüfung und kontinuierliche Verbesserung des Compliance-Management-Systems einschließlich des Umgangs mit Compliance-Verstößen.'),
  ('PS981', NULL, 'IDW PS 981 – Ordnungsmäßige Prüfung von Risikomanagementsystemen', NULL, 'Grundsätze für die ordnungsmäßige Prüfung von Risikomanagementsystemen (RMS); beschreibt die Kernelemente eines wirksamen RMS.'),
  ('PS981-01', NULL, 'Risikokultur', NULL, 'Einstellungen, Werte und Verhaltensweisen, die prägen, wie die Organisation Risiken im Tagesgeschäft und bei Entscheidungen berücksichtigt.'),
  ('PS981-02', NULL, 'Risikostrategie', NULL, 'Strategischer Rahmen, der Risikobereitschaft, Risikotoleranz und das grundsätzliche Vorgehen beim Umgang mit Risiken in der gesamten Organisation festlegt.'),
  ('PS981-03', NULL, 'Risikoidentifikation', NULL, 'Systematische Prozesse, mit denen bestehende und neu entstehende Risiken erkannt werden, die die Erreichung der Unternehmensziele gefährden können.'),
  ('PS981-04', NULL, 'Risikobewertung', NULL, 'Analyse und Bewertung der erkannten Risiken nach Eintrittswahrscheinlichkeit und Auswirkung mit qualitativen und quantitativen Methoden.'),
  ('PS981-05', NULL, 'Risikosteuerung und -kontrolle', NULL, 'Festlegung und Umsetzung von Maßnahmen zur Risikobewältigung – Vermeidung, Minderung, Überwälzung und Akzeptanz – samt zugehöriger Kontrollen.'),
  ('PS981-06', NULL, 'Risikoüberwachung', NULL, 'Fortlaufende Überwachung der Risikopositionen, der Wirksamkeit von Kontrollen und der Veränderungen im Risikoprofil, einschließlich Risikofrühwarnindikatoren.'),
  ('PS981-07', NULL, 'Risikoberichterstattung', NULL, 'Regelmäßige und anlassbezogene Risikoberichte an Geschäftsleitung und Aufsichtsgremien, die Transparenz und fundierte Entscheidungen ermöglichen.'),
  ('PS982', NULL, 'IDW PS 982 – Ordnungsmäßige Prüfung des internen Kontrollsystems des internen und externen Berichtswesens', NULL, 'Grundsätze für die ordnungsmäßige Prüfung interner Kontrollsysteme (IKS); orientiert sich an den Komponenten des COSO-Rahmenwerks für interne Kontrolle.'),
  ('PS982-01', NULL, 'Kontrollumfeld', NULL, 'Organisationsstrukturen, Richtlinien, Standards und Prozesse, die die Grundlage für interne Kontrollen in der gesamten Einheit bilden.'),
  ('PS982-02', NULL, 'Risikobeurteilung', NULL, 'Verfahren der Einheit, Risiken für die Zielerreichung zu erkennen und zu analysieren, als Grundlage dafür, wie diese Risiken gesteuert werden sollen.'),
  ('PS982-03', NULL, 'Kontrollaktivitäten', NULL, 'Richtlinien und Verfahren, die die Umsetzung von Vorgaben der Geschäftsleitung absichern, etwa Genehmigungen, Berechtigungen, Prüfungen, Abstimmungen und Funktionstrennung.'),
  ('PS982-04', NULL, 'Information und Kommunikation', NULL, 'Systeme und Prozesse, mit denen Informationen so erkannt, erfasst und ausgetauscht werden, dass Mitarbeitende ihre Aufgaben rechtzeitig und angemessen wahrnehmen können.'),
  ('PS982-05', NULL, 'Überwachungsaktivitäten', NULL, 'Laufende und gesonderte Beurteilungen oder eine Kombination aus beidem, mit denen festgestellt wird, ob alle fünf Komponenten der internen Kontrolle vorhanden sind und funktionieren.'),
  ('PS983', NULL, 'IDW PS 983 – Ordnungsmäßige Prüfung von Internen Revisionssystemen', NULL, 'Grundsätze für die ordnungsmäßige Prüfung von Internen Revisionssystemen (Interne Revision und ihre Prozesse).'),
  ('PH1-2016', NULL, 'IDW PH 1/2016 – Tax Compliance Management Systeme', NULL, 'IDW-Praxishinweis zur Ausgestaltung und Prüfung eines Tax Compliance Management Systems nach IDW PS 980; überträgt die sieben Grundelemente eines CMS auf Steuern.'),
  ('PH1-2016-01', NULL, 'Steuerliche Compliance-Kultur', NULL, 'Grundhaltung und Bekenntnis von Geschäftsleitung und Mitarbeitenden zur Einhaltung steuerlicher Pflichten, einschließlich des „Tone at the Top“.'),
  ('PH1-2016-02', NULL, 'Steuerliche Compliance-Ziele', NULL, 'Klare Festlegung der Ziele für die steuerliche Compliance, etwa die fristgerechte und richtige Abgabe von Steuererklärungen und Zahlung von Steuerschulden.'),
  ('PH1-2016-03', NULL, 'Steuerliche Compliance-Risiken', NULL, 'Systematische Identifikation, Beurteilung und Priorisierung steuerlicher Risiken über alle relevanten Steuerarten und Steuerhoheitsgebiete.'),
  ('PH1-2016-04', NULL, 'Steuerliches Compliance-Programm', NULL, 'Maßnahmen und Verfahren zur Begrenzung erkannter steuerlicher Risiken, etwa Prozessbeschreibungen, Checklisten und interne Arbeitsanweisungen.'),
  ('PH1-2016-05', NULL, 'Steuerliche Compliance-Organisation', NULL, 'Aufbauorganisation, eindeutige Zuordnung von Rollen und Verantwortlichkeiten sowie angemessene Ressourcen für die steuerliche Compliance-Funktion.'),
  ('PH1-2016-06', NULL, 'Steuerliche Compliance-Kommunikation', NULL, 'Kommunikationsprozesse für steuerlich relevante Informationen, Änderungen der Steuergesetzgebung und die Verbreitung steuerlicher Compliance-Vorgaben.'),
  ('PH1-2016-07', NULL, 'Steuerliche Compliance-Überwachung und Verbesserung', NULL, 'Laufende Überwachung der Tax-Compliance-Prozesse, Beurteilung der Wirksamkeit des Tax CMS und Maßnahmen zur kontinuierlichen Verbesserung.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'idw_ps'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
