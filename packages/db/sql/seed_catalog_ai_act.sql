-- ============================================================================
-- ARCTOS Seed: EU AI Act (Regulation 2024/1689)
-- Source: Regulation (EU) 2024/1689 — Artificial Intelligence Act
-- Structure of the adopted Regulation: Chapters (I-XIII) and Articles, plus
-- Annex III. Covered: Chapters I-V, IX and XII and Annex III (~60 entries).
-- Codes: AIA-<chapter numeral>.<article>. [OP-499] The entries used to follow
-- the proposal's "Title" numbering; post-market monitoring is Chapter IX of
-- the adopted text, so AIA-VIII* became AIA-IX*.
-- ============================================================================

-- Create catalog container
INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-a1ac70000003',
  'EU AI Act',
  'Regulation (EU) 2024/1689 — European Artificial Intelligence Act. Harmonised rules on artificial intelligence covering prohibited practices, high-risk AI systems, transparency obligations, general-purpose AI models, governance and penalties.',
  'control', 'platform', 'eu_ai_act', '2024/1689', true, '{isms}'
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "eu_ai_act" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('eu_ai_act', 'EU-KI-Verordnung', 'Verordnung (EU) 2024/1689 – Verordnung über künstliche Intelligenz. Harmonisierte Vorschriften für künstliche Intelligenz zu verbotenen Praktiken, Hochrisiko-KI-Systemen, Transparenzpflichten, KI-Modellen mit allgemeinem Verwendungszweck, Governance und Sanktionen.')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

-- ============================================================================
-- Chapter I: General Provisions (Art. 1-4)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-I', 'General Provisions', 'Chapter I — Subject matter, scope, definitions and AI literacy (Art. 1-4)', 0, 100, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-I.1', 'Subject matter (Art. 1)', 'Lays down harmonised rules for the placing on the market, putting into service and use of AI systems, prohibitions, requirements for high-risk AI, transparency, GPAI models, and market monitoring.', 1, 101, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-I.2', 'Scope (Art. 2)', 'Applies to providers placing on the market or putting into service AI systems in the Union, deployers established in the Union, and providers/deployers in third countries where output is used in the Union.', 1, 102, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-I.3', 'Definitions (Art. 3)', 'Definitions of AI system, provider, deployer, authorised representative, importer, distributor, operator, placing on the market, putting into service, intended purpose, reasonably foreseeable misuse, and other key terms.', 1, 103, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-I.4', 'AI literacy (Art. 4)', 'Providers and deployers shall take measures to ensure a sufficient level of AI literacy among their staff and other persons dealing with the operation and use of AI systems on their behalf.', 1, 104, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Chapter II: Prohibited AI Practices (Art. 5)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-II', 'Prohibited AI Practices', 'Chapter II — AI practices that are prohibited under the AI Act (Art. 5)', 0, 200, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-II.5', 'Prohibited AI practices (Art. 5)', 'Overarching prohibition of certain AI practices that pose an unacceptable risk to fundamental rights, safety and democratic values.', 1, 201, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-II.5a', 'Subliminal manipulation (Art. 5(1)(a))', 'Prohibition of AI systems that deploy subliminal techniques beyond a persons consciousness or purposefully manipulative or deceptive techniques to materially distort behaviour causing significant harm.', 2, 202, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-II.5b', 'Exploitation of vulnerabilities (Art. 5(1)(b))', 'Prohibition of AI systems that exploit vulnerabilities of persons due to age, disability or specific social or economic situation to materially distort behaviour causing significant harm.', 2, 203, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-II.5c', 'Social scoring (Art. 5(1)(c))', 'Prohibition of AI systems for evaluation or classification of natural persons based on social behaviour or personal characteristics leading to detrimental or unfavourable treatment in unrelated contexts or disproportionate to behaviour.', 2, 204, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-II.5d', 'Predictive policing (Art. 5(1)(d))', 'Prohibition of AI systems for making risk assessments of natural persons to predict criminal offences solely based on profiling or personality traits, except when augmenting human assessment based on objective verifiable facts.', 2, 205, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-II.5e', 'Facial recognition scraping (Art. 5(1)(e))', 'Prohibition of AI systems that create or expand facial recognition databases through untargeted scraping of facial images from the internet or CCTV footage.', 2, 206, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-II.5f', 'Emotion inference in workplace and education (Art. 5(1)(f))', 'Prohibition of AI systems to infer emotions of natural persons in the areas of workplace and education institutions, except where intended for medical or safety reasons.', 2, 207, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-II.5g', 'Biometric categorisation (Art. 5(1)(g))', 'Prohibition of AI systems for biometric categorisation to deduce or infer race, political opinions, trade union membership, religious beliefs, sex life or sexual orientation from biometric data.', 2, 208, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-II.5h', 'Real-time remote biometric identification (Art. 5(1)(h))', 'Prohibition of real-time remote biometric identification in publicly accessible spaces for law enforcement, except for targeted search for victims, prevention of imminent threats, or identification of suspects of serious criminal offences.', 2, 209, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Chapter III: High-Risk AI Systems (Art. 6-49)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-III', 'High-Risk AI Systems', 'Chapter III — Requirements, obligations and conformity for high-risk AI systems (Art. 6-49)', 0, 300, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-III.6', 'Classification rules for high-risk AI (Art. 6)', 'An AI system is high-risk if it is a product or safety component covered by Union harmonisation legislation in Annex I, or falls within use cases in Annex III, unless it does not pose a significant risk of harm.', 1, 301, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-III.8', 'Compliance with requirements (Art. 8)', 'High-risk AI systems shall comply with requirements laid down in Chapter 2, taking into account their intended purpose and the generally acknowledged state of the art.', 1, 310, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-III.9', 'Risk management system (Art. 9)', 'A risk management system shall be established, implemented, documented and maintained as a continuous iterative process throughout the entire lifecycle of the high-risk AI system, including risk identification, estimation and mitigation.', 1, 320, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-III.9a', 'Risk identification, evaluation and testing (Art. 9(2)-(7))', 'Identification and analysis of foreseeable risks to health, safety or fundamental rights. Residual risks shall be judged acceptable. Testing shall include real-world conditions prior to market placement.', 2, 321, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-III.10', 'Data and data governance (Art. 10)', 'Training, validation and testing data sets shall meet quality criteria and be subject to data governance practices concerning design choices, data collection, preparation, bias examination and mitigation.', 1, 330, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-III.11', 'Technical documentation (Art. 11)', 'Technical documentation shall be drawn up before placing on the market, kept up to date, and demonstrate compliance with requirements. Content specified in Annex IV.', 1, 340, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-III.12', 'Record-keeping (Art. 12)', 'High-risk AI systems shall allow automatic recording of events (logs) over their lifetime, ensuring traceability of system functioning including operation periods, input data matches and human verification.', 1, 350, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-III.13', 'Transparency and provision of information (Art. 13)', 'Systems shall be sufficiently transparent to enable deployers to interpret output. Instructions for use shall include provider identity, capabilities, intended purpose, accuracy levels and human oversight measures.', 1, 360, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-III.14', 'Human oversight (Art. 14)', 'High-risk AI systems shall be designed to be effectively overseen by natural persons, enabling them to understand capacities, monitor operation, remain aware of automation bias, and override output.', 1, 370, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-III.15', 'Accuracy, robustness and cybersecurity (Art. 15)', 'Systems shall achieve appropriate levels of accuracy, robustness and cybersecurity throughout their lifecycle, including resilience against adversarial attacks and data poisoning.', 1, 380, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Chapter III Section 3: Obligations of providers, deployers and other parties (Art. 16-27)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-III.16', 'Obligations of providers (Art. 16)', 'Providers shall ensure compliance, implement a quality management system, keep documentation and logs, undertake conformity assessment, draw up EU declaration of conformity, and affix CE marking.', 1, 400, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-III.17', 'Quality management system (Art. 17)', 'Providers shall implement a quality management system covering regulatory compliance strategy, design and development techniques, testing and validation procedures, and resource management.', 1, 410, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-III.18', 'Documentation and log retention (Art. 18-19)', 'Technical documentation and quality management documentation shall be kept for 10 years. Automatically generated logs shall be kept at least 6 months.', 1, 420, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-III.20', 'Corrective actions and cooperation (Art. 20-21)', 'Providers finding non-conformity shall take corrective actions including withdrawal or recall. Upon request, providers shall cooperate with and provide information to competent authorities.', 1, 430, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-III.22', 'Importers, distributors and representatives (Art. 22-25)', 'Third-country providers shall appoint an authorised representative. Importers and distributors shall verify CE marking and documentation. Parties making substantial modifications become providers.', 1, 440, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-III.26', 'Obligations of deployers (Art. 26)', 'Deployers shall use systems in accordance with instructions, ensure human oversight by trained persons, ensure input data is relevant and representative, and monitor operation.', 1, 450, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-III.27', 'Fundamental rights impact assessment (Art. 27)', 'Public bodies and certain deployers shall carry out a fundamental rights impact assessment before putting a high-risk AI system into use.', 1, 460, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-III.49', 'Registration obligations (Art. 49)', 'Before placing on the market or putting into service, the provider or authorised representative shall register themselves and the system in the EU database (Art. 71).', 1, 470, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Annex III: High-Risk Use Case Areas
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-AIII', 'Annex III — High-Risk Use Cases', 'High-risk AI use case areas listed in Annex III of the AI Act', 0, 600, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-AIII.1', 'Biometrics (Annex III, 1)', 'Remote biometric identification systems, biometric categorisation by sensitive attributes, and emotion recognition systems.', 1, 601, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-AIII.2', 'Critical infrastructure (Annex III, 2)', 'AI as safety components in management and operation of critical digital infrastructure, road traffic, or supply of water, gas, heating and electricity.', 1, 602, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-AIII.3', 'Education and vocational training (Annex III, 3)', 'AI for determining access or admission, evaluating learning outcomes, assessing education level, and monitoring prohibited behaviour during tests.', 1, 603, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-AIII.4', 'Employment and workers management (Annex III, 4)', 'AI for recruitment, screening, evaluating candidates, and decisions on promotion, termination, task allocation or monitoring of workers.', 1, 604, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-AIII.5', 'Access to essential services (Annex III, 5)', 'AI for evaluating eligibility for public assistance, creditworthiness, risk assessment in life/health insurance, and classifying emergency calls.', 1, 605, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-AIII.6', 'Law enforcement (Annex III, 6)', 'AI for individual risk assessment, polygraphs, evidence reliability evaluation, profiling in criminal investigations, and crime analytics.', 1, 606, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-AIII.7', 'Migration, asylum and border control (Annex III, 7)', 'AI for assessment of irregular migration risks, security/health risks of persons seeking entry, and examination of asylum or visa applications.', 1, 607, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-AIII.8', 'Justice and democratic processes (Annex III, 8)', 'AI for assisting judicial authorities in researching and interpreting facts and law, and for influencing elections, referendums or voting behaviour.', 1, 608, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Chapter IV: Transparency Obligations (Art. 50)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-IV', 'Transparency Obligations', 'Chapter IV — Transparency obligations for providers and deployers of certain AI systems (Art. 50)', 0, 700, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-IV.50', 'Transparency obligations (Art. 50)', 'Transparency requirements for AI systems interacting with natural persons, generating synthetic content, or performing emotion recognition or biometric categorisation.', 1, 701, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-IV.50a', 'AI-human interaction disclosure (Art. 50(1))', 'Providers shall ensure natural persons are informed they are interacting with an AI system, unless obvious from circumstances.', 2, 702, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-IV.50b', 'Synthetic content marking (Art. 50(2))', 'Providers of AI systems generating synthetic audio, image, video or text shall ensure outputs are marked in a machine-readable format and detectable as artificially generated.', 2, 703, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-IV.50c', 'Deepfake and emotion recognition disclosure (Art. 50(3)-(4))', 'Deployers of deepfake-generating AI systems shall disclose artificial generation. Deployers of emotion recognition or biometric categorisation systems shall inform exposed persons and comply with data protection law.', 2, 704, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Chapter V: General-Purpose AI Models (Art. 51-56)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-V', 'General-Purpose AI Models', 'Chapter V — General-purpose AI models including those with systemic risk (Art. 51-56)', 0, 800, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-V.51', 'Classification of GPAI models (Art. 51)', 'A GPAI model is classified with systemic risk if it has high impact capabilities or the Commission determines so based on criteria in Annex XIII.', 1, 801, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-V.53', 'Obligations for GPAI model providers (Art. 53)', 'Providers shall maintain technical documentation, make information available to downstream providers, implement a copyright compliance policy, and publish a training data summary.', 1, 810, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-V.53a', 'Technical documentation and copyright (Art. 53(1)(a),(c))', 'GPAI providers shall maintain technical documentation per Annex XI, and put in place a copyright compliance policy including opt-out reservations under Directive (EU) 2019/790.', 2, 811, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-V.55', 'GPAI models with systemic risk (Art. 55)', 'Providers of systemic-risk GPAI models shall perform model evaluation, assess and mitigate systemic risks, track and report serious incidents, and ensure adequate cybersecurity.', 1, 820, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-V.55a', 'Model evaluation and systemic risk mitigation (Art. 55(1)(a)-(b))', 'Standardised model evaluation including adversarial testing, and assessment and mitigation of possible systemic risks at Union level.', 2, 821, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-V.56', 'Codes of practice (Art. 56)', 'The AI Office shall facilitate the drawing up of codes of practice at Union level covering obligations for GPAI model providers.', 1, 830, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Chapter IX: Post-market monitoring, information sharing and market surveillance (Art. 72-78 covered)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-IX', 'Monitoring and Enforcement', 'Chapter IX — Post-market monitoring, information sharing and market surveillance (Art. 72-78)', 0, 900, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-IX.72', 'Post-market monitoring (Art. 72)', 'Providers shall establish a post-market monitoring system to actively and systematically collect, document and analyse data on performance throughout the AI system lifetime.', 1, 901, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-IX.73', 'Reporting of serious incidents (Art. 73)', 'Providers shall report serious incidents to the market surveillance authorities: no later than 15 days after becoming aware, 10 days in the event of a death, and 2 days for a widespread infringement or a serious incident affecting critical infrastructure. An initial, incomplete report may be followed by a complete one.', 1, 910, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-IX.74', 'Market surveillance and authorities (Art. 74-78)', 'National market surveillance and fundamental rights authorities shall have powers to enforce the regulation, access data/documentation/source code, and request explanations from deployers. Confidentiality of trade secrets applies.', 1, 920, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Chapter XII: Penalties (Art. 99)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-XII', 'Penalties', 'Chapter XII — Penalties for non-compliance with the AI Act (Art. 99)', 0, 1000, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-XII.99', 'Penalties (Art. 99)', 'Member States shall lay down rules on penalties and take all measures necessary to ensure proper and effective implementation.', 1, 1001, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-XII.99a', 'Prohibited practices penalties (Art. 99(3))', 'Non-compliance with Art. 5 on prohibited AI practices: fines up to EUR 35 million or 7% of worldwide annual turnover, whichever is higher.', 2, 1002, 'active'),
('c0000000-0000-0000-0000-a1ac70000003', 'AIA-XII.99b', 'Other non-compliance penalties (Art. 99(4)-(5))', 'Non-compliance with high-risk or operator obligations: fines up to EUR 15 million or 3% turnover. Incorrect information to authorities: up to EUR 7.5 million or 1% turnover.', 2, 1003, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- >>> [OP-492] translations for "eu_ai_act" — generated from sql/catalog-i18n/eu_ai_act.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('AIA-I', NULL, 'Allgemeine Bestimmungen', NULL, 'Kapitel I — Gegenstand, Anwendungsbereich, Begriffsbestimmungen und KI-Kompetenz (Art. 1–4).'),
  ('AIA-I.1', NULL, 'Gegenstand (Art. 1)', NULL, 'Legt harmonisierte Vorschriften für das Inverkehrbringen, die Inbetriebnahme und die Verwendung von KI-Systemen fest, ferner Verbote, Anforderungen an Hochrisiko-KI, Transparenzpflichten, Regeln für KI-Modelle mit allgemeinem Verwendungszweck und die Marktbeobachtung.'),
  ('AIA-I.2', NULL, 'Anwendungsbereich (Art. 2)', NULL, 'Gilt für Anbieter, die KI-Systeme in der Union in Verkehr bringen oder in Betrieb nehmen, für in der Union niedergelassene Betreiber sowie für Anbieter und Betreiber in Drittländern, wenn die Ausgabe des Systems in der Union verwendet wird.'),
  ('AIA-I.3', NULL, 'Begriffsbestimmungen (Art. 3)', NULL, 'Begriffsbestimmungen unter anderem für KI-System, Anbieter, Betreiber, Bevollmächtigter, Einführer, Händler, Akteur, Inverkehrbringen, Inbetriebnahme, Zweckbestimmung und vernünftigerweise vorhersehbare Fehlanwendung.'),
  ('AIA-I.4', NULL, 'KI-Kompetenz (Art. 4)', NULL, 'Anbieter und Betreiber ergreifen Maßnahmen, um sicherzustellen, dass ihr Personal und andere Personen, die in ihrem Auftrag mit dem Betrieb und der Nutzung von KI-Systemen befasst sind, über ein ausreichendes Maß an KI-Kompetenz verfügen.'),
  ('AIA-II', NULL, 'Verbotene Praktiken im KI-Bereich', NULL, 'Kapitel II — Nach der KI-Verordnung verbotene KI-Praktiken (Art. 5).'),
  ('AIA-II.5', NULL, 'Verbotene Praktiken im KI-Bereich (Art. 5)', NULL, 'Übergreifendes Verbot bestimmter KI-Praktiken, die ein unannehmbares Risiko für Grundrechte, Sicherheit und demokratische Werte darstellen.'),
  ('AIA-II.5a', NULL, 'Unterschwellige Beeinflussung (Art. 5 Abs. 1 Buchst. a)', NULL, 'Verbot von KI-Systemen, die Techniken der unterschwelligen Beeinflussung außerhalb des Bewusstseins einer Person oder absichtlich manipulative oder täuschende Techniken einsetzen, um das Verhalten wesentlich zu verzerren und dadurch erheblichen Schaden zu verursachen.'),
  ('AIA-II.5b', NULL, 'Ausnutzung von Schwächen und Schutzbedürftigkeit (Art. 5 Abs. 1 Buchst. b)', NULL, 'Verbot von KI-Systemen, die eine Vulnerabilität oder Schutzbedürftigkeit von Personen aufgrund ihres Alters, einer Behinderung oder einer bestimmten sozialen oder wirtschaftlichen Situation ausnutzen, um ihr Verhalten wesentlich zu verzerren und dadurch erheblichen Schaden zu verursachen.'),
  ('AIA-II.5c', NULL, 'Soziale Bewertung (Social Scoring) (Art. 5 Abs. 1 Buchst. c)', NULL, 'Verbot von KI-Systemen zur Bewertung oder Einstufung natürlicher Personen auf Grundlage ihres sozialen Verhaltens oder persönlicher Merkmale, wenn dies zu einer Schlechterstellung oder Benachteiligung in sachfremden Zusammenhängen oder in einem dem Verhalten unangemessenen Ausmaß führt.'),
  ('AIA-II.5d', NULL, 'Vorhersage von Straftaten (Predictive Policing) (Art. 5 Abs. 1 Buchst. d)', NULL, 'Verbot von KI-Systemen, die Risikobewertungen natürlicher Personen vornehmen, um die Begehung von Straftaten ausschließlich auf Grundlage von Profiling oder Persönlichkeitsmerkmalen vorherzusagen, es sei denn, sie unterstützen eine menschliche Bewertung, die auf objektiven, überprüfbaren Tatsachen beruht.'),
  ('AIA-II.5e', NULL, 'Ungezieltes Auslesen von Gesichtsbildern (Art. 5 Abs. 1 Buchst. e)', NULL, 'Verbot von KI-Systemen, die Datenbanken zur Gesichtserkennung durch das ungezielte Auslesen von Gesichtsbildern aus dem Internet oder aus Überwachungsaufnahmen erstellen oder erweitern.'),
  ('AIA-II.5f', NULL, 'Emotionserkennung am Arbeitsplatz und in Bildungseinrichtungen (Art. 5 Abs. 1 Buchst. f)', NULL, 'Verbot von KI-Systemen zur Ableitung von Emotionen natürlicher Personen am Arbeitsplatz und in Bildungseinrichtungen, es sei denn, der Einsatz erfolgt aus medizinischen Gründen oder Sicherheitsgründen.'),
  ('AIA-II.5g', NULL, 'Biometrische Kategorisierung (Art. 5 Abs. 1 Buchst. g)', NULL, 'Verbot von KI-Systemen zur biometrischen Kategorisierung, um aus biometrischen Daten auf Rasse, politische Einstellungen, Gewerkschaftszugehörigkeit, religiöse Überzeugungen, Sexualleben oder sexuelle Ausrichtung zu schließen.'),
  ('AIA-II.5h', NULL, 'Biometrische Echtzeit-Fernidentifizierung (Art. 5 Abs. 1 Buchst. h)', NULL, 'Verbot der biometrischen Echtzeit-Fernidentifizierung in öffentlich zugänglichen Räumen zu Strafverfolgungszwecken, ausgenommen die gezielte Suche nach Opfern, die Abwehr unmittelbar drohender Gefahren oder die Identifizierung von Verdächtigen schwerer Straftaten.'),
  ('AIA-III', NULL, 'Hochrisiko-KI-Systeme', NULL, 'Kapitel III — Anforderungen, Pflichten und Konformität bei Hochrisiko-KI-Systemen (Art. 6–49).'),
  ('AIA-III.6', NULL, 'Einstufungsvorschriften für Hochrisiko-KI-Systeme (Art. 6)', NULL, 'Ein KI-System gilt als Hochrisiko-KI-System, wenn es ein Produkt oder Sicherheitsbauteil im Sinne der in Anhang I aufgeführten Harmonisierungsrechtsvorschriften der Union ist oder unter einen Anwendungsfall des Anhangs III fällt, sofern es nicht doch kein erhebliches Schadensrisiko birgt.'),
  ('AIA-III.8', NULL, 'Einhaltung der Anforderungen (Art. 8)', NULL, 'Hochrisiko-KI-Systeme erfüllen die Anforderungen des Abschnitts 2 unter Berücksichtigung ihrer Zweckbestimmung und des allgemein anerkannten Stands der Technik.'),
  ('AIA-III.9', NULL, 'Risikomanagementsystem (Art. 9)', NULL, 'Ein Risikomanagementsystem wird als kontinuierlicher, iterativer Prozess über den gesamten Lebenszyklus des Hochrisiko-KI-Systems eingerichtet, angewandt, dokumentiert und aufrechterhalten, einschließlich Ermittlung, Abschätzung und Minderung von Risiken.'),
  ('AIA-III.9a', NULL, 'Ermittlung, Bewertung und Tests von Risiken (Art. 9 Abs. 2–7)', NULL, 'Vorhersehbare Risiken für Gesundheit, Sicherheit oder Grundrechte werden ermittelt und analysiert. Restrisiken müssen als vertretbar beurteilt werden. Die Tests schließen vor dem Inverkehrbringen auch Tests unter Realbedingungen ein.'),
  ('AIA-III.10', NULL, 'Daten und Daten-Governance (Art. 10)', NULL, 'Trainings-, Validierungs- und Testdatensätze erfüllen Qualitätskriterien und unterliegen Verfahren der Daten-Governance in Bezug auf Konzeptentscheidungen, Datenerhebung, Datenaufbereitung sowie die Untersuchung und Minderung von Verzerrungen (Bias).'),
  ('AIA-III.11', NULL, 'Technische Dokumentation (Art. 11)', NULL, 'Die technische Dokumentation wird vor dem Inverkehrbringen erstellt, auf dem neuesten Stand gehalten und weist die Erfüllung der Anforderungen nach. Ihr Inhalt ist in Anhang IV festgelegt.'),
  ('AIA-III.12', NULL, 'Aufzeichnungspflichten (Art. 12)', NULL, 'Hochrisiko-KI-Systeme ermöglichen während ihrer gesamten Lebensdauer die automatische Aufzeichnung von Ereignissen (Protokolle), um die Rückverfolgbarkeit der Funktionsweise sicherzustellen, einschließlich Betriebszeiträumen, Treffern bei Eingabedaten und menschlicher Überprüfung.'),
  ('AIA-III.13', NULL, 'Transparenz und Bereitstellung von Informationen für die Betreiber (Art. 13)', NULL, 'Systeme sind so transparent, dass Betreiber die Ausgaben interpretieren können. Die Betriebsanleitung enthält die Identität des Anbieters, die Fähigkeiten, die Zweckbestimmung, die Genauigkeitsgrade und die Maßnahmen zur menschlichen Aufsicht.'),
  ('AIA-III.14', NULL, 'Menschliche Aufsicht (Art. 14)', NULL, 'Hochrisiko-KI-Systeme sind so konzipiert, dass sie von natürlichen Personen wirksam beaufsichtigt werden können; diese müssen die Fähigkeiten des Systems verstehen, seinen Betrieb überwachen, sich des Automatisierungsbias bewusst bleiben und Ausgaben übersteuern können.'),
  ('AIA-III.15', NULL, 'Genauigkeit, Robustheit und Cybersicherheit (Art. 15)', NULL, 'Systeme erreichen während ihres gesamten Lebenszyklus ein angemessenes Maß an Genauigkeit, Robustheit und Cybersicherheit, einschließlich Widerstandsfähigkeit gegen feindliche Angriffe (Adversarial Attacks) und Datenvergiftung.'),
  ('AIA-III.16', NULL, 'Pflichten der Anbieter von Hochrisiko-KI-Systemen (Art. 16)', NULL, 'Anbieter stellen die Konformität sicher, richten ein Qualitätsmanagementsystem ein, bewahren Dokumentation und Protokolle auf, führen die Konformitätsbewertung durch, stellen die EU-Konformitätserklärung aus und bringen die CE-Kennzeichnung an.'),
  ('AIA-III.17', NULL, 'Qualitätsmanagementsystem (Art. 17)', NULL, 'Anbieter richten ein Qualitätsmanagementsystem ein, das ein Konzept zur Einhaltung der Regulierungsvorschriften, Techniken für Entwurf und Entwicklung, Test- und Validierungsverfahren sowie das Ressourcenmanagement abdeckt.'),
  ('AIA-III.18', NULL, 'Aufbewahrung der Dokumentation und automatisch erzeugte Protokolle (Art. 18–19)', NULL, 'Die technische Dokumentation und die Dokumentation des Qualitätsmanagementsystems werden 10 Jahre lang aufbewahrt. Automatisch erzeugte Protokolle werden mindestens 6 Monate lang aufbewahrt.'),
  ('AIA-III.20', NULL, 'Korrekturmaßnahmen und Zusammenarbeit mit den Behörden (Art. 20–21)', NULL, 'Anbieter, die eine Nichtkonformität feststellen, ergreifen Korrekturmaßnahmen bis hin zur Rücknahme oder zum Rückruf. Auf Verlangen arbeiten sie mit den zuständigen Behörden zusammen und stellen ihnen Informationen bereit.'),
  ('AIA-III.22', NULL, 'Einführer, Händler und Bevollmächtigte (Art. 22–25)', NULL, 'Anbieter aus Drittländern benennen einen Bevollmächtigten. Einführer und Händler prüfen CE-Kennzeichnung und Dokumentation. Wer eine wesentliche Veränderung vornimmt, wird selbst zum Anbieter.'),
  ('AIA-III.26', NULL, 'Pflichten der Betreiber von Hochrisiko-KI-Systemen (Art. 26)', NULL, 'Betreiber verwenden die Systeme gemäß der Betriebsanleitung, übertragen die menschliche Aufsicht geschulten Personen, stellen sicher, dass die Eingabedaten relevant und repräsentativ sind, und überwachen den Betrieb.'),
  ('AIA-III.27', NULL, 'Grundrechte-Folgenabschätzung für Hochrisiko-KI-Systeme (Art. 27)', NULL, 'Öffentliche Stellen und bestimmte Betreiber führen vor der Inbetriebnahme eines Hochrisiko-KI-Systems eine Grundrechte-Folgenabschätzung durch.'),
  ('AIA-III.49', NULL, 'Registrierung (Art. 49)', NULL, 'Vor dem Inverkehrbringen oder der Inbetriebnahme registriert der Anbieter oder sein Bevollmächtigter sich selbst und das System in der EU-Datenbank (Art. 71).'),
  ('AIA-AIII', NULL, 'Anhang III — Hochrisiko-Anwendungsfälle', NULL, 'In Anhang III der KI-Verordnung aufgeführte Bereiche von Hochrisiko-Anwendungsfällen.'),
  ('AIA-AIII.1', NULL, 'Biometrie (Anhang III Nr. 1)', NULL, 'Systeme zur biometrischen Fernidentifizierung, zur biometrischen Kategorisierung nach sensiblen Merkmalen und zur Emotionserkennung.'),
  ('AIA-AIII.2', NULL, 'Kritische Infrastruktur (Anhang III Nr. 2)', NULL, 'KI als Sicherheitsbauteil im Management und Betrieb kritischer digitaler Infrastruktur, des Straßenverkehrs oder der Wasser-, Gas-, Wärme- und Stromversorgung.'),
  ('AIA-AIII.3', NULL, 'Allgemeine und berufliche Bildung (Anhang III Nr. 3)', NULL, 'KI zur Entscheidung über Zugang oder Zulassung, zur Bewertung von Lernergebnissen, zur Beurteilung des Bildungsniveaus und zur Überwachung verbotenen Verhaltens bei Prüfungen.'),
  ('AIA-AIII.4', NULL, 'Beschäftigung und Personalmanagement (Anhang III Nr. 4)', NULL, 'KI für Personalgewinnung, Vorauswahl und Bewertung von Bewerbern sowie für Entscheidungen über Beförderung, Kündigung, Aufgabenzuweisung oder die Überwachung von Beschäftigten.'),
  ('AIA-AIII.5', NULL, 'Zugang zu grundlegenden Diensten und Leistungen (Anhang III Nr. 5)', NULL, 'KI zur Prüfung des Anspruchs auf öffentliche Unterstützungsleistungen, zur Bewertung der Kreditwürdigkeit, zur Risikobewertung in der Lebens- und Krankenversicherung und zur Einstufung von Notrufen.'),
  ('AIA-AIII.6', NULL, 'Strafverfolgung (Anhang III Nr. 6)', NULL, 'KI für individuelle Risikobewertungen, als Lügendetektor, zur Bewertung der Verlässlichkeit von Beweismitteln, für Profiling bei strafrechtlichen Ermittlungen und für Kriminalitätsanalysen.'),
  ('AIA-AIII.7', NULL, 'Migration, Asyl und Grenzkontrolle (Anhang III Nr. 7)', NULL, 'KI zur Bewertung von Risiken irregulärer Migration, von Sicherheits- oder Gesundheitsrisiken einreisender Personen und zur Prüfung von Asyl- oder Visumanträgen.'),
  ('AIA-AIII.8', NULL, 'Rechtspflege und demokratische Prozesse (Anhang III Nr. 8)', NULL, 'KI zur Unterstützung von Justizbehörden bei der Ermittlung und Auslegung von Sachverhalten und Rechtsvorschriften sowie zur Beeinflussung von Wahlen, Referenden oder des Wahlverhaltens.'),
  ('AIA-IV', NULL, 'Transparenzpflichten', NULL, 'Kapitel IV — Transparenzpflichten für Anbieter und Betreiber bestimmter KI-Systeme (Art. 50).'),
  ('AIA-IV.50', NULL, 'Transparenzpflichten für Anbieter und Betreiber bestimmter KI-Systeme (Art. 50)', NULL, 'Transparenzanforderungen an KI-Systeme, die mit natürlichen Personen interagieren, synthetische Inhalte erzeugen oder Emotionserkennung bzw. biometrische Kategorisierung durchführen.'),
  ('AIA-IV.50a', NULL, 'Offenlegung der Interaktion mit KI (Art. 50 Abs. 1)', NULL, 'Anbieter stellen sicher, dass natürliche Personen darüber informiert werden, dass sie mit einem KI-System interagieren, sofern dies nicht aus den Umständen offensichtlich ist.'),
  ('AIA-IV.50b', NULL, 'Kennzeichnung synthetischer Inhalte (Art. 50 Abs. 2)', NULL, 'Anbieter von KI-Systemen, die synthetische Audio-, Bild-, Video- oder Textinhalte erzeugen, stellen sicher, dass die Ausgaben in einem maschinenlesbaren Format gekennzeichnet und als künstlich erzeugt erkennbar sind.'),
  ('AIA-IV.50c', NULL, 'Offenlegung von Deepfakes und Emotionserkennung (Art. 50 Abs. 3–4)', NULL, 'Betreiber von KI-Systemen, die Deepfakes erzeugen, legen offen, dass die Inhalte künstlich erzeugt wurden. Betreiber von Systemen zur Emotionserkennung oder biometrischen Kategorisierung informieren die betroffenen Personen und halten das Datenschutzrecht ein.'),
  ('AIA-V', NULL, 'KI-Modelle mit allgemeinem Verwendungszweck', NULL, 'Kapitel V — KI-Modelle mit allgemeinem Verwendungszweck einschließlich solcher mit systemischem Risiko (Art. 51–56).'),
  ('AIA-V.51', NULL, 'Einstufung von KI-Modellen mit allgemeinem Verwendungszweck mit systemischem Risiko (Art. 51)', NULL, 'Ein KI-Modell mit allgemeinem Verwendungszweck wird als Modell mit systemischem Risiko eingestuft, wenn es über Fähigkeiten mit hohem Wirkungsgrad verfügt oder die Kommission dies anhand der Kriterien in Anhang XIII feststellt.'),
  ('AIA-V.53', NULL, 'Pflichten der Anbieter von KI-Modellen mit allgemeinem Verwendungszweck (Art. 53)', NULL, 'Anbieter führen eine technische Dokumentation, stellen nachgelagerten Anbietern Informationen bereit, setzen eine Strategie zur Einhaltung des Urheberrechts um und veröffentlichen eine Zusammenfassung der Trainingsdaten.'),
  ('AIA-V.53a', NULL, 'Technische Dokumentation und Urheberrecht (Art. 53 Abs. 1 Buchst. a und c)', NULL, 'Anbieter von KI-Modellen mit allgemeinem Verwendungszweck führen eine technische Dokumentation gemäß Anhang XI und setzen eine Strategie zur Einhaltung des Urheberrechts um, einschließlich der Beachtung von Nutzungsvorbehalten (Opt-out) nach der Richtlinie (EU) 2019/790.'),
  ('AIA-V.55', NULL, 'Pflichten der Anbieter von KI-Modellen mit allgemeinem Verwendungszweck mit systemischem Risiko (Art. 55)', NULL, 'Anbieter von KI-Modellen mit allgemeinem Verwendungszweck mit systemischem Risiko führen Modellbewertungen durch, bewerten und mindern systemische Risiken, erfassen und melden schwerwiegende Vorfälle und gewährleisten eine angemessene Cybersicherheit.'),
  ('AIA-V.55a', NULL, 'Modellbewertung und Minderung systemischer Risiken (Art. 55 Abs. 1 Buchst. a–b)', NULL, 'Standardisierte Modellbewertung einschließlich Angriffstests (Adversarial Testing) sowie Bewertung und Minderung möglicher systemischer Risiken auf Unionsebene.'),
  ('AIA-V.56', NULL, 'Praxisleitfäden (Art. 56)', NULL, 'Das Büro für Künstliche Intelligenz (KI-Büro) fördert die Ausarbeitung von Praxisleitfäden auf Unionsebene, die die Pflichten der Anbieter von KI-Modellen mit allgemeinem Verwendungszweck abdecken.'),
  ('AIA-IX', NULL, 'Überwachung und Durchsetzung', NULL, 'Kapitel IX — Beobachtung nach dem Inverkehrbringen, Informationsaustausch und Marktüberwachung (Art. 72–78).'),
  ('AIA-IX.72', NULL, 'Beobachtung nach dem Inverkehrbringen (Art. 72)', NULL, 'Anbieter richten ein System zur Beobachtung nach dem Inverkehrbringen ein, um während der gesamten Lebensdauer des KI-Systems aktiv und systematisch Daten über dessen Leistung zu erheben, zu dokumentieren und zu analysieren.'),
  ('AIA-IX.73', NULL, 'Meldung schwerwiegender Vorfälle (Art. 73)', NULL, 'Anbieter melden schwerwiegende Vorfälle den Marktüberwachungsbehörden: spätestens 15 Tage nach Kenntnis, bei einem Todesfall 10 Tage, bei einem weitverbreiteten Verstoß oder einem schwerwiegenden Vorfall mit Bezug zu kritischer Infrastruktur 2 Tage. Auf eine erste, unvollständige Meldung kann eine vollständige folgen.'),
  ('AIA-IX.74', NULL, 'Marktüberwachung und Behörden (Art. 74–78)', NULL, 'Nationale Marktüberwachungsbehörden und Grundrechtsbehörden erhalten Befugnisse zur Durchsetzung der Verordnung, zum Zugang zu Daten, Dokumentation und Quellcode sowie zur Anforderung von Erläuterungen bei Betreibern. Die Vertraulichkeit von Geschäftsgeheimnissen bleibt gewahrt.'),
  ('AIA-XII', NULL, 'Sanktionen', NULL, 'Kapitel XII — Sanktionen bei Verstößen gegen die KI-Verordnung (Art. 99).'),
  ('AIA-XII.99', NULL, 'Sanktionen (Art. 99)', NULL, 'Die Mitgliedstaaten erlassen Vorschriften für Sanktionen und treffen alle Maßnahmen, die für deren ordnungsgemäße und wirksame Durchsetzung notwendig sind.'),
  ('AIA-XII.99a', NULL, 'Sanktionen bei verbotenen Praktiken (Art. 99 Abs. 3)', NULL, 'Verstöße gegen Art. 5 über verbotene KI-Praktiken: Geldbußen von bis zu 35 Mio. EUR oder 7 % des weltweiten Jahresumsatzes, je nachdem, welcher Betrag höher ist.'),
  ('AIA-XII.99b', NULL, 'Sanktionen bei sonstigen Verstößen (Art. 99 Abs. 4–5)', NULL, 'Verstöße gegen Pflichten für Hochrisiko-KI-Systeme oder Pflichten der Akteure: Geldbußen von bis zu 15 Mio. EUR oder 3 % des Umsatzes. Falsche Angaben gegenüber Behörden: bis zu 7,5 Mio. EUR oder 1 % des Umsatzes.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'eu_ai_act'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
