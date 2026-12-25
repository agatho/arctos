-- Seed: COSO Internal Control — Integrated Framework (2013)
-- 5 Components, 17 Principles

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, language, is_active, target_modules)
VALUES (
  gen_random_uuid(),
  'COSO ICIF 2013 — Internal Control Framework',
  'Committee of Sponsoring Organizations: Internal Control — Integrated Framework (2013). 5 components with 17 principles for effective internal control systems.',
  'control',
  'platform',
  'coso_icif_2013',
  '2013',
  'en',
  true,
  ARRAY['ics', 'audit']
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "coso_icif_2013" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('coso_icif_2013', 'COSO ICIF 2013 – Rahmenwerk für interne Kontrollen', 'Committee of Sponsoring Organizations: Internal Control – Integrated Framework (2013). 5 Komponenten mit 17 Grundsätzen für wirksame interne Kontrollsysteme.')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

INSERT INTO catalog_entry (id, catalog_id, code, name, name_de, description, level, sort_order, status)
SELECT gen_random_uuid(), c.id, e.code, e.name, e.name_de, e.description, e.level, e.sort_order, 'active'
FROM catalog c
CROSS JOIN (VALUES
  -- Component 1: Control Environment
  ('CE', 'Control Environment', 'Kontrollumfeld', 'Set of standards, processes, and structures that provide the basis for carrying out internal control', 0, 1),
  ('CE-1', 'Principle 1: Integrity and Ethics', 'Prinzip 1: Integrität und Ethik', 'Organization demonstrates commitment to integrity and ethical values', 1, 2),
  ('CE-2', 'Principle 2: Board Independence', 'Prinzip 2: Unabhängigkeit des Vorstands', 'Board demonstrates independence from management and exercises oversight', 1, 3),
  ('CE-3', 'Principle 3: Organizational Structure', 'Prinzip 3: Organisationsstruktur', 'Management establishes structures, reporting lines, authorities and responsibilities', 1, 4),
  ('CE-4', 'Principle 4: Competence', 'Prinzip 4: Kompetenz', 'Organization demonstrates commitment to attract, develop, and retain competent individuals', 1, 5),
  ('CE-5', 'Principle 5: Accountability', 'Prinzip 5: Verantwortlichkeit', 'Organization holds individuals accountable for internal control responsibilities', 1, 6),
  -- Component 2: Risk Assessment
  ('RA', 'Risk Assessment', 'Risikobewertung', 'Dynamic and iterative process for identifying and assessing risks to achievement of objectives', 0, 7),
  ('RA-6', 'Principle 6: Clear Objectives', 'Prinzip 6: Klare Ziele', 'Organization specifies objectives with sufficient clarity to enable identification of risks', 1, 8),
  ('RA-7', 'Principle 7: Risk Identification', 'Prinzip 7: Risikoidentifikation', 'Organization identifies risks to the achievement of objectives and analyzes them', 1, 9),
  ('RA-8', 'Principle 8: Fraud Risk', 'Prinzip 8: Betrugsrisiko', 'Organization considers the potential for fraud in assessing risks', 1, 10),
  ('RA-9', 'Principle 9: Change Management', 'Prinzip 9: Änderungsmanagement', 'Organization identifies and assesses changes that could significantly impact the system of internal control', 1, 11),
  -- Component 3: Control Activities
  ('CA', 'Control Activities', 'Kontrollaktivitäten', 'Actions established through policies and procedures to help ensure management directives are carried out', 0, 12),
  ('CA-10', 'Principle 10: Control Selection', 'Prinzip 10: Kontrollauswahl', 'Organization selects and develops control activities that contribute to mitigation of risks', 1, 13),
  ('CA-11', 'Principle 11: Technology Controls', 'Prinzip 11: Technologiekontrollen', 'Organization selects and develops general control activities over technology', 1, 14),
  ('CA-12', 'Principle 12: Policies & Procedures', 'Prinzip 12: Richtlinien und Verfahren', 'Organization deploys control activities through policies and procedures', 1, 15),
  -- Component 4: Information & Communication
  ('IC', 'Information & Communication', 'Information und Kommunikation', 'Information is necessary for the entity to carry out internal control responsibilities', 0, 16),
  ('IC-13', 'Principle 13: Quality Information', 'Prinzip 13: Qualitätsinformationen', 'Organization obtains or generates and uses relevant, quality information', 1, 17),
  ('IC-14', 'Principle 14: Internal Communication', 'Prinzip 14: Interne Kommunikation', 'Organization internally communicates information necessary for internal control to function', 1, 18),
  ('IC-15', 'Principle 15: External Communication', 'Prinzip 15: Externe Kommunikation', 'Organization communicates with external parties regarding matters affecting internal control', 1, 19),
  -- Component 5: Monitoring Activities
  ('MA', 'Monitoring Activities', 'Überwachungsaktivitäten', 'Ongoing evaluations, separate evaluations, or combination to ascertain if components are present and functioning', 0, 20),
  ('MA-16', 'Principle 16: Ongoing/Separate Evaluations', 'Prinzip 16: Laufende/separate Bewertungen', 'Organization selects, develops, and performs ongoing and/or separate evaluations', 1, 21),
  ('MA-17', 'Principle 17: Deficiency Communication', 'Prinzip 17: Mängelmeldung', 'Organization evaluates and communicates internal control deficiencies in a timely manner', 1, 22)
) AS e(code, name, name_de, description, level, sort_order)
WHERE c.source = 'coso_icif_2013'
ON CONFLICT (catalog_id, code) DO NOTHING;

-- >>> [OP-492] translations for "coso_icif_2013" — generated from sql/catalog-i18n/coso_icif_2013.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('CE', NULL, 'Kontrollumfeld', NULL, 'Gesamtheit der Standards, Prozesse und Strukturen, auf denen die Durchführung der internen Kontrolle beruht.'),
  ('CE-1', NULL, 'Prinzip 1: Integrität und Ethik', NULL, 'Die Organisation bekennt sich erkennbar zu Integrität und ethischen Werten.'),
  ('CE-2', NULL, 'Prinzip 2: Unabhängigkeit des Aufsichtsorgans', NULL, 'Das Aufsichtsorgan ist vom Management unabhängig und nimmt seine Überwachungsfunktion wahr.'),
  ('CE-3', NULL, 'Prinzip 3: Organisationsstruktur', NULL, 'Das Management legt Strukturen, Berichtslinien, Befugnisse und Verantwortlichkeiten fest.'),
  ('CE-4', NULL, 'Prinzip 4: Kompetenz', NULL, 'Die Organisation setzt sich dafür ein, kompetente Mitarbeitende zu gewinnen, zu entwickeln und zu halten.'),
  ('CE-5', NULL, 'Prinzip 5: Verantwortlichkeit', NULL, 'Die Organisation zieht Personen für ihre Aufgaben im Rahmen der internen Kontrolle zur Rechenschaft.'),
  ('RA', NULL, 'Risikobewertung', NULL, 'Dynamischer und iterativer Prozess zur Ermittlung und Beurteilung von Risiken für die Zielerreichung.'),
  ('RA-6', NULL, 'Prinzip 6: Klare Ziele', NULL, 'Die Organisation formuliert ihre Ziele so klar, dass sich die zugehörigen Risiken ermitteln lassen.'),
  ('RA-7', NULL, 'Prinzip 7: Risikoidentifikation', NULL, 'Die Organisation ermittelt und analysiert Risiken für die Erreichung ihrer Ziele.'),
  ('RA-8', NULL, 'Prinzip 8: Betrugsrisiko', NULL, 'Die Organisation berücksichtigt bei der Risikobeurteilung die Möglichkeit von Betrug (Fraud).'),
  ('RA-9', NULL, 'Prinzip 9: Änderungsmanagement', NULL, 'Die Organisation ermittelt und beurteilt Veränderungen, die das interne Kontrollsystem wesentlich beeinflussen können.'),
  ('CA', NULL, 'Kontrollaktivitäten', NULL, 'In Richtlinien und Verfahren festgelegte Maßnahmen, die sicherstellen sollen, dass Vorgaben des Managements umgesetzt werden.'),
  ('CA-10', NULL, 'Prinzip 10: Kontrollauswahl', NULL, 'Die Organisation wählt Kontrollaktivitäten aus und entwickelt sie, um Risiken zu mindern.'),
  ('CA-11', NULL, 'Prinzip 11: Technologiekontrollen', NULL, 'Die Organisation wählt allgemeine Kontrollaktivitäten über die eingesetzte Technologie aus und entwickelt sie.'),
  ('CA-12', NULL, 'Prinzip 12: Richtlinien und Verfahren', NULL, 'Die Organisation setzt Kontrollaktivitäten über Richtlinien und Verfahren um.'),
  ('IC', NULL, 'Information und Kommunikation', NULL, 'Informationen, die die Organisation benötigt, um ihre Aufgaben im Rahmen der internen Kontrolle wahrzunehmen.'),
  ('IC-13', NULL, 'Prinzip 13: Qualitätsinformationen', NULL, 'Die Organisation beschafft oder erzeugt relevante, qualitativ hochwertige Informationen und nutzt sie.'),
  ('IC-14', NULL, 'Prinzip 14: Interne Kommunikation', NULL, 'Die Organisation kommuniziert intern die Informationen, die für das Funktionieren der internen Kontrolle erforderlich sind.'),
  ('IC-15', NULL, 'Prinzip 15: Externe Kommunikation', NULL, 'Die Organisation kommuniziert mit Externen über Sachverhalte, die die interne Kontrolle betreffen.'),
  ('MA', NULL, 'Überwachungsaktivitäten', NULL, 'Laufende Beurteilungen, gesonderte Beurteilungen oder eine Kombination davon, um festzustellen, ob die Komponenten vorhanden sind und funktionieren.'),
  ('MA-16', NULL, 'Prinzip 16: Laufende/separate Bewertungen', NULL, 'Die Organisation wählt laufende und/oder gesonderte Beurteilungen aus, entwickelt sie und führt sie durch.'),
  ('MA-17', NULL, 'Prinzip 17: Mängelmeldung', NULL, 'Die Organisation beurteilt Mängel der internen Kontrolle und kommuniziert sie zeitnah.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'coso_icif_2013'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
