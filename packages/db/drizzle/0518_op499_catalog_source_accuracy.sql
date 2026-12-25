-- 0518_op499_catalog_source_accuracy.sql
--
-- Migration: 0518_op499_catalog_source_accuracy
-- Breaking: no
-- Estimated-Duration: 5
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op499-catalog-source-accuracy
--
-- [OP-499] Corrections to the platform reference catalogs. A fresh install
-- gets them from the seed files; this migration brings existing instances to
-- the same state. Reference rows only (scope = 'platform'), matched by
-- catalog source + entry code; organisation data is touched only where it
-- stores an entry code as text and the entry was renamed.
--
--   1. Code renames (entry id unchanged, so every UUID reference follows):
--      DORA Art. 19(2) voluntary notification was filed as "Art. 23"
--      (DORA-III.23 -> DORA-III.19b); AI Act post-market monitoring is
--      Chapter IX of Regulation (EU) 2024/1689, not "Title VIII"
--      (AIA-VIII* -> AIA-IX*); there is no IDW PS 986 — tax CMS fall under
--      IDW PS 980 and IDW Praxishinweis 1/2016 (PS986* -> PH1-2016*); BSI
--      IT-Grundschutz Bausteine aligned with the Kompendium, Edition 2023
--      (OPS.1.1.2 -> OPS.1.1.3, then OPS.1.1.1 -> OPS.1.1.2, OPS.2.4 ->
--      OPS.1.2.5, CON.11 -> CON.11.1). Text references follow the rename in
--      framework_mapping, framework_mapping_rule, control_framework_coverage,
--      soa_ai_suggestion and process_framework_mapping, and the typed tables
--      control_catalog_entry / risk_catalog_entry are renamed alike.
--   2. BSI entries with no counterpart in the Kompendium (IND.3 and its two
--      requirements, the requirements listed under APP.7 and CON.11) are set
--      to status 'deprecated' instead of deleted, so that links an
--      organisation made to them stay intact; the catalog views list active
--      entries only.
--   3. New entry IDW PS 983 (internal audit systems).
--   4. English texts, levels and sort orders as in the corrected seeds:
--      OWASP ASVS V3.7.1/V7.1.2/V7.2.1, CIS 3.11/3.12, the corrected DORA,
--      AI Act, IDW and BSI entries, and own-words descriptions in place of
--      normative wording for ISO/IEC 27001 Annex A, ISO/IEC 27002, ISO 22301,
--      ISO/IEC 27017/27018/27019/27701/42001, COBIT 2019, CSA CCM, IEC 62443,
--      PCI DSS, SWIFT CSCF, SOC 2 and TISAX. Per catalog:
--   eu_ai_act: 8 entries (seed_catalog_ai_act.sql)
--   bsi_itgs_bausteine: 11 entries (seed_catalog_bsi_grundschutz.sql)
--   cis_controls_v8: 2 entries (seed_catalog_cis_controls_v8.sql)
--   cobit_2019: 45 entries (seed_catalog_cobit2019.sql)
--   csa_ccm_v4: 94 entries (seed_catalog_csa_ccm_v4.sql)
--   eu_dora: 1 entries (seed_catalog_dora.sql)
--   idw_ps: 2 entries (seed_catalog_idw_ps.sql)
--   iec_62443: 42 entries (seed_catalog_iec_62443.sql)
--   isae3402_soc2: 50 entries (seed_catalog_isae3402_soc2.sql)
--   iso_22301_2019: 25 entries (seed_catalog_iso22301.sql)
--   iso_27001_2022_annex_a: 93 entries (seed_catalog_iso27001_annex_a.sql)
--   iso27002_2022: 93 entries (seed_catalog_iso27002_2022.sql)
--   iso_27017_2015: 10 entries (seed_catalog_iso27017_cloud.sql)
--   iso_27018_2019: 34 entries (seed_catalog_iso27018_pii_cloud.sql)
--   iso_27019_2017: 16 entries (seed_catalog_iso27019_energy.sql)
--   iso_27701_2019: 52 entries (seed_catalog_iso27701_pims.sql)
--   iso_42001_2023: 60 entries (seed_catalog_iso42001_ai.sql)
--   owasp_asvs: 3 entries (seed_catalog_owasp_asvs.sql)
--   pci_dss_v4: 53 entries (seed_catalog_pci_dss_v4.sql)
--   swift_cscf_v2024: 38 entries (seed_catalog_swift_csp.sql)
--   vda_isa_tisax: 69 entries (seed_catalog_tisax.sql)
--   5. German texts of the corrected catalogs (the OP-492 blocks from
--      packages/db/sql/catalog-i18n/<source>.json, as appended to the seeds),
--      CIS implementation-group metadata, the IDW catalog name, and the
--      typed-table projection by source + code.
--   6. Seven ISO/IEC 42001 -> AI Act mappings the v5 mapping seed never
--      created (it used codes the AI Act catalog does not have).
--
-- Idempotent: inserts skip existing rows, renames run only while the old code exists and the new one
-- does not, and text references move only when the entry itself was renamed
-- in the same run; every UPDATE skips rows that already hold the target
-- value, so a second run changes nothing and writes no audit row. On a fresh
-- database (migrations before seeds) the catalogs are empty and every
-- statement is a no-op.


-- 1. Code renames
DO $$
DECLARE
  r record;
  v_id uuid;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (0, 'eu_dora', 'DORA-III.23', 'DORA-III.19b'),
      (1, 'eu_ai_act', 'AIA-VIII', 'AIA-IX'),
      (2, 'eu_ai_act', 'AIA-VIII.72', 'AIA-IX.72'),
      (3, 'eu_ai_act', 'AIA-VIII.73', 'AIA-IX.73'),
      (4, 'eu_ai_act', 'AIA-VIII.74', 'AIA-IX.74'),
      (5, 'idw_ps', 'PS986', 'PH1-2016'),
      (6, 'idw_ps', 'PS986-01', 'PH1-2016-01'),
      (7, 'idw_ps', 'PS986-02', 'PH1-2016-02'),
      (8, 'idw_ps', 'PS986-03', 'PH1-2016-03'),
      (9, 'idw_ps', 'PS986-04', 'PH1-2016-04'),
      (10, 'idw_ps', 'PS986-05', 'PH1-2016-05'),
      (11, 'idw_ps', 'PS986-06', 'PH1-2016-06'),
      (12, 'idw_ps', 'PS986-07', 'PH1-2016-07'),
      (13, 'bsi_itgs_bausteine', 'OPS.1.1.2', 'OPS.1.1.3'),
      (14, 'bsi_itgs_bausteine', 'OPS.1.1.2.A1', 'OPS.1.1.3.A1'),
      (15, 'bsi_itgs_bausteine', 'OPS.1.1.2.A2', 'OPS.1.1.3.A2'),
      (16, 'bsi_itgs_bausteine', 'OPS.1.1.1', 'OPS.1.1.2'),
      (17, 'bsi_itgs_bausteine', 'OPS.1.1.1.A1', 'OPS.1.1.2.A1'),
      (18, 'bsi_itgs_bausteine', 'OPS.1.1.1.A2', 'OPS.1.1.2.A2'),
      (19, 'bsi_itgs_bausteine', 'OPS.2.4', 'OPS.1.2.5'),
      (20, 'bsi_itgs_bausteine', 'OPS.2.4.A1', 'OPS.1.2.5.A1'),
      (21, 'bsi_itgs_bausteine', 'OPS.2.4.A2', 'OPS.1.2.5.A2'),
      (22, 'bsi_itgs_bausteine', 'CON.11', 'CON.11.1')
    ) AS t(ord, source, old_code, new_code) ORDER BY ord
  LOOP
    UPDATE catalog_entry AS ce SET code = r.new_code
    FROM catalog AS c
    WHERE c.id = ce.catalog_id AND c.source = r.source AND c.scope = 'platform'
      AND ce.code = r.old_code
      AND NOT EXISTS (SELECT 1 FROM catalog_entry AS x
                      WHERE x.catalog_id = ce.catalog_id AND x.code = r.new_code)
    RETURNING ce.id INTO v_id;
    CONTINUE WHEN v_id IS NULL;

    UPDATE control_catalog_entry AS e SET code = r.new_code
    FROM control_catalog AS cc
    WHERE cc.id = e.catalog_id AND cc.source = r.source AND e.code = r.old_code
      AND NOT EXISTS (SELECT 1 FROM control_catalog_entry AS x
                      WHERE x.catalog_id = e.catalog_id AND x.code = r.new_code);
    UPDATE risk_catalog_entry AS e SET code = r.new_code
    FROM risk_catalog AS rc
    WHERE rc.id = e.catalog_id AND rc.source = r.source AND e.code = r.old_code
      AND NOT EXISTS (SELECT 1 FROM risk_catalog_entry AS x
                      WHERE x.catalog_id = e.catalog_id AND x.code = r.new_code);

    UPDATE framework_mapping AS fm SET source_control_id = r.new_code
    WHERE fm.source_framework = r.source AND fm.source_control_id = r.old_code
      AND NOT EXISTS (SELECT 1 FROM framework_mapping AS x
                      WHERE x.source_framework = fm.source_framework
                        AND x.source_control_id = r.new_code
                        AND x.target_framework = fm.target_framework
                        AND x.target_control_id = fm.target_control_id);
    UPDATE framework_mapping AS fm SET target_control_id = r.new_code
    WHERE fm.target_framework = r.source AND fm.target_control_id = r.old_code
      AND NOT EXISTS (SELECT 1 FROM framework_mapping AS x
                      WHERE x.source_framework = fm.source_framework
                        AND x.source_control_id = fm.source_control_id
                        AND x.target_framework = fm.target_framework
                        AND x.target_control_id = r.new_code);
    UPDATE framework_mapping_rule SET source_control_id = r.new_code
    WHERE source_framework = r.source AND source_control_id = r.old_code;
    UPDATE framework_mapping_rule SET target_control_id = r.new_code
    WHERE target_framework = r.source AND target_control_id = r.old_code;
    UPDATE control_framework_coverage AS cfc SET framework_control_id = r.new_code
    WHERE cfc.framework = r.source AND cfc.framework_control_id = r.old_code
      AND NOT EXISTS (SELECT 1 FROM control_framework_coverage AS x
                      WHERE x.org_id = cfc.org_id AND x.control_id = cfc.control_id
                        AND x.framework = cfc.framework
                        AND x.framework_control_id = r.new_code);
    UPDATE soa_ai_suggestion SET framework_control_ref = r.new_code
    WHERE framework = r.source AND framework_control_ref = r.old_code;
    UPDATE process_framework_mapping SET entry_code = r.new_code
    WHERE catalog_entry_id = v_id AND entry_code = r.old_code;
  END LOOP;
END $$;

-- 2. Entries without a counterpart in the BSI Kompendium
UPDATE catalog_entry AS ce SET status = 'deprecated'
FROM catalog AS c, (VALUES
  ('bsi_itgs_bausteine', 'CON.11.A1'),
  ('bsi_itgs_bausteine', 'APP.7.A1'),
  ('bsi_itgs_bausteine', 'APP.7.A2'),
  ('bsi_itgs_bausteine', 'IND.3.A1'),
  ('bsi_itgs_bausteine', 'IND.3.A2'),
  ('bsi_itgs_bausteine', 'IND.3')
) AS v(source, code)
WHERE c.source = v.source AND c.scope = 'platform'
  AND ce.catalog_id = c.id AND ce.code = v.code
  AND ce.status IS DISTINCT FROM 'deprecated';

-- 3. New entry
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status)
SELECT c.id, 'PS983', 'IDW PS 983 — Internal Audit Systems',
       'Principles for the proper auditing of internal audit systems (the internal audit function and its processes).', 0, 350, 'active'
FROM catalog AS c
WHERE c.source = 'idw_ps' AND c.scope = 'platform'
ON CONFLICT (catalog_id, code) DO NOTHING;

-- 4. English texts, levels and sort orders

-- eu_ai_act: 8 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    description = v.description,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('AIA-I', 'General Provisions', 'Chapter I — Subject matter, scope, definitions and AI literacy (Art. 1-4)', 0, 100),
  ('AIA-II', 'Prohibited AI Practices', 'Chapter II — AI practices that are prohibited under the AI Act (Art. 5)', 0, 200),
  ('AIA-III', 'High-Risk AI Systems', 'Chapter III — Requirements, obligations and conformity for high-risk AI systems (Art. 6-49)', 0, 300),
  ('AIA-IV', 'Transparency Obligations', 'Chapter IV — Transparency obligations for providers and deployers of certain AI systems (Art. 50)', 0, 700),
  ('AIA-V', 'General-Purpose AI Models', 'Chapter V — General-purpose AI models including those with systemic risk (Art. 51-56)', 0, 800),
  ('AIA-IX', 'Monitoring and Enforcement', 'Chapter IX — Post-market monitoring, information sharing and market surveillance (Art. 72-78)', 0, 900),
  ('AIA-IX.73', 'Reporting of serious incidents (Art. 73)', 'Providers shall report serious incidents to the market surveillance authorities: no later than 15 days after becoming aware, 10 days in the event of a death, and 2 days for a widespread infringement or a serious incident affecting critical infrastructure. An initial, incomplete report may be followed by a complete one.', 1, 910),
  ('AIA-XII', 'Penalties', 'Chapter XII — Penalties for non-compliance with the AI Act (Art. 99)', 0, 1000)
) AS v(code, name, description, level, sort_order)
WHERE c.source = 'eu_ai_act'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.description, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.description, v.level::int, v.sort_order::int);

-- bsi_itgs_bausteine: 11 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    description = v.description,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('ORP.3', 'Awareness and training in information security', 'Security awareness programs and targeted training for employees', 1, 220),
  ('ORP.5', 'Compliance management (requirements management)', 'Identification and fulfillment of legal, regulatory and contractual requirements', 1, 240),
  ('CON', 'Concepts and Procedures', 'Security concepts and topic-specific policies', 0, 300),
  ('CON.11.1', 'Classified information protection (VS-NfD)', 'Handling of classified information at the VS-NfD level (restricted, for official use only) in line with the classified information regulations', 1, 380),
  ('OPS.1.1.2', 'Proper IT administration', 'Regulated, traceable and secure performance of IT administration tasks', 1, 401),
  ('OPS.1.2.5', 'Remote maintenance', 'Secure remote access for maintenance of IT systems', 1, 415),
  ('OPS.1.2.5.A1', 'Planning remote maintenance', 'Remote maintenance shall be planned and authorized', 2, 416),
  ('OPS.1.2.5.A2', 'Secure connection for remote maintenance', 'Connections for remote maintenance shall be secured using encryption and authentication', 2, 417),
  ('DER.2.2', 'Provisions for IT forensics', 'IT forensic investigation procedures and evidence handling', 1, 520),
  ('APP.7', 'Development of custom software', 'Security requirements for software developed specifically for the organisation, from planning and requirements to acceptance and operation', 1, 640),
  ('INF.5', 'Room or cabinet for technical infrastructure', 'Security of technical equipment rooms (electrical, network, HVAC)', 1, 920)
) AS v(code, name, description, level, sort_order)
WHERE c.source = 'bsi_itgs_bausteine'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.description, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.description, v.level::int, v.sort_order::int);

-- cis_controls_v8: 2 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    description = v.description,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('CIS-03.11', 'Encrypt Sensitive Data at Rest', 'Encrypt sensitive data at rest on servers, applications, and databases. IG2.', 1, 311),
  ('CIS-03.12', 'Segment Data Processing and Storage Based on Sensitivity', 'Separate the processing and storage of data by sensitivity level, so that sensitive data is not handled on assets meant for less sensitive data. IG2.', 1, 312)
) AS v(code, name, description, level, sort_order)
WHERE c.source = 'cis_controls_v8'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.description, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.description, v.level::int, v.sort_order::int);

-- cobit_2019: 45 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    description = v.description,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('EDM', 'Evaluate, Direct and Monitor', 'Governance domain in which the governing body weighs strategic options for I&T, gives direction to senior management on the chosen course, and keeps watch over results and compliance.', 0, 100),
  ('EDM01', 'Ensured Governance Framework Setting and Maintenance', 'The governing body works out what governance of enterprise I&T needs to cover and sets up, and keeps current, the structures, principles and practices that make that governance work.', 1, 101),
  ('EDM02', 'Ensured Benefits Delivery', 'Makes sure that I&T investments, services and assets actually produce business value, and that this value is obtained at a cost the enterprise considers reasonable.', 1, 102),
  ('EDM03', 'Ensured Risk Optimization', 'Ensures the enterprise risk appetite and tolerance are clear and known throughout the organisation, and that I&T-related threats to enterprise value are recognised and kept under management.', 1, 103),
  ('EDM04', 'Ensured Resource Optimization', 'Governance oversight that enough people, processes and technology are in place for I&T to serve enterprise objectives, while keeping the cost of those resources as low as is sensible.', 1, 104),
  ('EDM05', 'Ensured Stakeholder Engagement', 'Keeps stakeholders informed through open reporting on I&T performance and conformance; stakeholders agree the targets, the measures used and any corrective actions.', 1, 105),
  ('APO', 'Align, Plan and Organize', 'Management domain covering how I&T is organised, how its strategy is set, and the planning and support activities around it.', 0, 200),
  ('APO01', 'Managed I&T Management Framework', 'Sets out how enterprise I&T is governed and managed day to day, and puts in place the roles, decision rights and mechanisms needed to run information and technology use across the enterprise.', 1, 201),
  ('APO02', 'Managed Strategy', 'Builds a complete picture of where the business and its I&T stand today, where they should go, and which initiatives will move the enterprise from the current to the target state.', 1, 202),
  ('APO03', 'Managed Enterprise Architecture', 'The enterprise defines a shared architecture spanning business processes, information, data, applications and technology, so that business and I&T strategies can be put into practice efficiently.', 1, 203),
  ('APO04', 'Managed Innovation', 'Scans for and exploits new I&T developments to drive business innovation, strengthen competitive position and make operations more effective and efficient.', 1, 204),
  ('APO05', 'Managed Portfolio', 'Turns the agreed investment direction into a managed portfolio of programmes and services that fits the enterprise architecture vision and the intended portfolio profile.', 1, 205),
  ('APO06', 'Managed Budget and Costs', 'Covers the financial side of I&T in both business and IT functions: budgeting, cost and benefit tracking, and setting spending priorities through a formal budget process.', 1, 206),
  ('APO07', 'Managed Human Resources', 'Applies a structured approach to staffing I&T so that the organisation structure, assignment of people, decision rights and skill levels are fit for purpose.', 1, 207),
  ('APO08', 'Managed Relationships', 'Runs the relationship between business and I&T in a formal, transparent manner, keeping both sides focused on the same goal of successful enterprise outcomes.', 1, 208),
  ('APO09', 'Managed Service Agreements', 'Matches I&T services and their service levels to what the enterprise needs, from identifying and specifying services through design, publication and agreement to ongoing monitoring.', 1, 209),
  ('APO10', 'Managed Vendors', 'Oversees I&T services obtained from suppliers of every kind, including how suppliers are chosen, how relationships and contracts are handled, and how supplier performance is reviewed.', 1, 210),
  ('APO11', 'Managed Quality', 'Quality expectations are set and communicated for processes, procedures and their outcomes; quality measures are gathered and analysed to drive ongoing improvement.', 1, 211),
  ('APO12', 'Managed Risk', 'An ongoing cycle of finding, evaluating and lowering I&T-related risk so that it stays inside the tolerance limits agreed by enterprise management.', 1, 212),
  ('APO13', 'Managed Security', 'The organisation sets up, runs and oversees a management system for information security.', 1, 213),
  ('APO14', 'Managed Data', 'Puts lasting, effective management in place for the data assets the enterprise depends on to meet its objectives.', 1, 214),
  ('BAI', 'Build, Acquire and Implement', 'Management domain dealing with how I&T solutions are specified, obtained and put in place, and how they are embedded in business processes.', 0, 300),
  ('BAI01', 'Managed Programs', 'Every programme in the investment portfolio is run in a coordinated way under the enterprise''s standard programme management method and kept in line with strategy.', 1, 301),
  ('BAI02', 'Managed Requirements Definition', 'Before anything is bought or built, candidate solutions are identified and requirements analysed to confirm they fit strategic needs for processes, applications, information and technology architecture.', 1, 302),
  ('BAI03', 'Managed Solutions Identification and Build', 'Designs, develops, procures or co-sources the chosen solutions with suppliers and keeps them aligned with enterprise requirements over time.', 1, 303),
  ('BAI04', 'Managed Availability and Capacity', 'Weighs present and expected demand for availability, performance and capacity against the cost of providing the service, aiming for an economical balance.', 1, 304),
  ('BAI05', 'Managed Organizational Change', 'Raises the chance that organisational change sticks, happens quickly and carries less risk, addressing the whole change life cycle and everyone affected by it.', 1, 305),
  ('BAI06', 'Managed IT Changes', 'All changes to business processes, applications and infrastructure, standard and emergency ones included, go through a controlled change procedure.', 1, 306),
  ('BAI07', 'Managed IT Change Acceptance and Transitioning', 'New solutions are formally accepted and brought into operation, covering rollout planning, system and data conversion, acceptance tests, communication, release, go-live support and a post-implementation review.', 1, 307),
  ('BAI08', 'Managed Knowledge', 'The organisation keeps knowledge that is relevant, current, checked and dependable readily available so that processes run well and decisions are well informed.', 1, 308),
  ('BAI09', 'Managed Assets', 'Tracks I&T assets from acquisition to disposal so that they give value at optimal cost, stay in working order, are inventoried and physically safeguarded, and critical assets stay dependable and available.', 1, 309),
  ('BAI10', 'Managed Configuration', 'Records the key resources and capabilities behind I&T services and how they relate, including collecting configuration data, setting baselines, verifying and auditing records and keeping the repository up to date.', 1, 310),
  ('BAI11', 'Managed Projects', 'Projects started anywhere in the enterprise follow the standard project management approach, are coordinated with each other and stay aligned with enterprise strategy.', 1, 311),
  ('DSS', 'Deliver, Service and Support', 'Management domain concerned with running and supporting I&T services in operation, security services included.', 0, 400),
  ('DSS01', 'Managed Operations', 'Plans and carries out the operational work needed to deliver in-house and outsourced I&T services, following standard operating procedures and performing the monitoring they require.', 1, 401),
  ('DSS02', 'Managed Service Requests and Incidents', 'Handles user requests and incidents of every type promptly and effectively: requests are logged and fulfilled; incidents are logged, investigated, diagnosed, escalated and resolved so normal service returns.', 1, 402),
  ('DSS03', 'Managed Problems', 'Problems are identified and categorised and their root causes found, so that they are resolved in time to stop incidents recurring and improvement suggestions can be made.', 1, 403),
  ('DSS04', 'Managed Continuity', 'Maintains a continuity plan that lets business and I&T respond to incidents and disruptions, keep critical processes and required services running, and keep information available at an acceptable level.', 1, 404),
  ('DSS05', 'Managed Security Services', 'Protects enterprise information so security risk stays within the level the enterprise accepts under its security policy, by managing security roles and access rights and monitoring security.', 1, 405),
  ('DSS06', 'Managed Business Process Controls', 'Defines and keeps up suitable controls in business processes, in-house or outsourced, so that the information they handle meets all relevant information control requirements.', 1, 406),
  ('MEA', 'Monitor, Evaluate and Assess', 'Management domain for tracking performance, checking conformance and providing assurance over I&T.', 0, 500),
  ('MEA01', 'Managed Performance and Conformance Monitoring', 'Gathers, checks and assesses business, I&T and process goals and metrics, tracks whether processes meet their agreed performance and conformance targets, and reports results regularly and on time.', 1, 501),
  ('MEA02', 'Managed System of Internal Control', 'Keeps the control environment under continuous review through self-assessments and independent assurance, so that management can spot control weaknesses and inefficiencies and start improvements.', 1, 502),
  ('MEA03', 'Managed Compliance with External Requirements', 'Checks that I&T processes and the business processes they support meet legal, regulatory and contractual obligations, and gains assurance that those obligations were identified and are being met.', 1, 503),
  ('MEA04', 'Managed Assurance', 'Helps the organisation plan, scope, carry out and follow up assurance reviews efficiently and effectively, guided by a roadmap that matches its overall assurance approach.', 1, 504)
) AS v(code, name, description, level, sort_order)
WHERE c.source = 'cobit_2019'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.description, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.description, v.level::int, v.sort_order::int);

-- csa_ccm_v4: 94 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    description = v.description,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('A&A-01', 'Audit and Assurance Policy and Procedures', 'Sets out written, approved rules for how audit and assurance work is done, makes them known to the people involved, puts them into practice and reviews and updates them over time.', 1, 101),
  ('A&A-02', 'Independent Assessments', 'Has audit and assurance assessments carried out by independent parties on a regular schedule, using recognised standards as the yardstick.', 1, 102),
  ('A&A-03', 'Risk Based Planning Assessment', 'Plans independent audits and assurance assessments according to risk, so that review effort goes first to the areas where exposure is greatest.', 1, 103),
  ('A&A-04', 'Requirements Compliance', 'Checks that the organisation actually meets the standards, laws, regulations and contractual commitments that apply to it.', 1, 104),
  ('A&A-05', 'Audit Management Process', 'Runs a defined audit management process that covers planning, risk analysis, assessment of security controls and reporting of results.', 1, 105),
  ('A&A-06', 'Remediation', 'Keeps a risk-prioritised corrective action plan so that audit findings are tracked and fixed rather than left open.', 1, 106),
  ('AIS-01', 'Application and Interface Security Policy and Procedures', 'Provides governing policies and procedures for the security of applications and their interfaces.', 1, 201),
  ('AIS-02', 'Application Security Baseline Requirements', 'Maintains documented minimum security requirements that the various kinds of applications must meet.', 1, 202),
  ('AIS-03', 'Application Security Metrics', 'Measures application security with defined technical and operational indicators so that progress and weaknesses become visible.', 1, 203),
  ('AIS-04', 'Secure Application Design and Development', 'Builds security into how applications are designed, developed, deployed and run, and checks that these processes work as intended.', 1, 204),
  ('AIS-05', 'Automated Application Security Testing', 'Uses automated security testing of applications and periodically assesses whether that testing process is effective.', 1, 205),
  ('AIS-06', 'Automated Secure Application Deployment', 'Releases applications through standardised, automated deployment capabilities that keep releases secure and in line with requirements.', 1, 206),
  ('AIS-07', 'Application Vulnerability Remediation', 'Follows a defined process for fixing security vulnerabilities found in applications.', 1, 207),
  ('BCR-01', 'Business Continuity Management Policy and Procedures', 'Provides the governing policies and procedures for business continuity management.', 1, 301),
  ('BCR-02', 'Risk Assessment and Impact Analysis', 'Analyses how disruptions would affect the business, so that continuity priorities rest on known impacts.', 1, 302),
  ('BCR-03', 'Business Continuity Strategy', 'Defines strategies that limit the effect of disruptions, help the organisation withstand them and support recovery afterwards.', 1, 303),
  ('BCR-04', 'Business Continuity Planning', 'Maintains approved business continuity plans that are written down, shared with those involved, applied, reviewed and kept current.', 1, 304),
  ('BCR-05', 'Documentation', 'Gathers or produces the documents that continuity management depends on and keeps them identifiable and available.', 1, 305),
  ('BCR-06', 'Business Continuity Exercises', 'Rehearses and tests continuity plans on a regular schedule to confirm that they work in practice.', 1, 306),
  ('BCR-07', 'Communication', 'Keeps stakeholders and participants informed throughout continuity and resilience activities through established communication channels.', 1, 307),
  ('BCR-08', 'Backup', 'Makes regular backups of data held in the cloud so that it can be restored after loss or damage.', 1, 308),
  ('BCR-09', 'Disaster Response Plan', 'Keeps an approved, documented plan for responding to disasters, makes it known to those concerned and keeps it up to date.', 1, 309),
  ('BCR-10', 'Response Plan Exercise', 'Practises the disaster response plan on a regular schedule to prove it can be carried out.', 1, 310),
  ('BCR-11', 'Equipment Redundancy', 'Adds redundant equipment where needed so that services stay available if a component fails.', 1, 311),
  ('CCC-01', 'Change Management Policy and Procedures', 'Keeps documented, current policies and procedures that govern how changes are managed.', 1, 401),
  ('CCC-02', 'Quality Testing', 'Puts changes through a defined path of quality checks, approval and testing before they take effect.', 1, 402),
  ('CCC-03', 'Change Management Technology', 'Controls the risks that come with making changes to the organisation''s assets.', 1, 403),
  ('CCC-04', 'Unauthorized Change Protection', 'Prevents assets from being added, removed, updated or administered without authorisation.', 1, 404),
  ('CCC-05', 'Change Agreements', 'Ensures customer contracts contain the provider''s terms on how changes are agreed and handled.', 1, 405),
  ('CCC-06', 'Change Management Baseline', 'Defines reference baselines against which authorised changes are made and tracked.', 1, 406),
  ('CCC-07', 'Detection of Baseline Deviation', 'Detects drift from approved baselines and raises alerts early so that deviations can be dealt with.', 1, 407),
  ('CCC-08', 'Exception Management', 'Handles exceptions to the normal change process, including emergency changes, through a defined procedure.', 1, 408),
  ('CCC-09', 'Change Restoration', 'Has a defined way to reverse changes quickly when they turn out to cause harm.', 1, 409),
  ('CEK-01', 'Encryption and Key Management Policy and Procedures', 'Provides the governing policies for the use of encryption and the management of cryptographic keys.', 1, 501),
  ('CEK-03', 'Data Encryption', 'Sets the technical, operational and procedural requirements for using cryptography to protect data.', 1, 502),
  ('CEK-07', 'Encryption Algorithm', 'Restricts encryption to approved algorithms used with keys of adequate strength.', 1, 503),
  ('CEK-09', 'Key Generation', 'Creates cryptographic keys only through approved, secure generation methods.', 1, 504),
  ('CEK-13', 'Key Storage', 'Keeps cryptographic keys in dedicated, tightly access-controlled storage such as key vaults or hardware security modules.', 1, 505),
  ('CEK-19', 'Key Rotation', 'Rotates cryptographic keys through defined processes and technical measures, and checks that rotation works as intended.', 1, 506),
  ('DCS-01', 'Off-site Equipment Disposal Policy', 'Lays down policies for disposing of equipment that is used outside the organisation''s premises.', 1, 601),
  ('DCS-04', 'Secure Disposal', 'Disposes of equipment that holds data using recognised secure methods so that no data can be recovered.', 1, 602),
  ('DCS-08', 'Equipment Identification', 'Keeps equipment identifiable through manufacturer serial numbers recorded in inventories.', 1, 603),
  ('DCS-09', 'Secure Area Authorization', 'Limits entry to secure areas to staff who have been authorised for it.', 1, 604),
  ('DSP-01', 'Security and Privacy Policy and Procedures', 'Keeps current policies and procedures covering the security and privacy of personal and other sensitive data.', 1, 701),
  ('DSP-04', 'Data Classification', 'Assigns data, and the objects that contain it, to classes according to its type, value, sensitivity and criticality.', 1, 702),
  ('DSP-05', 'Data Flow Documentation', 'Documents data flows to show which data is processed, stored or transmitted and in which locations.', 1, 703),
  ('DSP-06', 'Data Ownership and Stewardship', 'Records who owns and who looks after each relevant set of personal and sensitive data.', 1, 704),
  ('DSP-10', 'Sensitive Data Transfer', 'Governs transfers of sensitive data through defined processes that are put in place and periodically evaluated.', 1, 705),
  ('DSP-17', 'Sensitive Data Protection', 'Shields personal data from access by anyone who is not authorised to see it.', 1, 706),
  ('GRC-01', 'Governance Program Policy and Procedures', 'Sets up and sustains a governance and information security programme for the organisation.', 1, 801),
  ('GRC-04', 'Policy Exception Process', 'Handles deviations from information security policies through an approved exception process that is consistently followed.', 1, 802),
  ('GRC-05', 'Information Security Program', 'Builds and runs an information security programme for the organisation.', 1, 803),
  ('GRC-06', 'Governance Responsibility Model', 'Documents who is responsible for governance, risk management and compliance activities.', 1, 804),
  ('HRS-01', 'Background Screening Policy and Procedures', 'Lays down policies for screening the background of personnel.', 1, 901),
  ('HRS-04', 'Employment Termination', 'Controls what happens to information access rights and organisational assets when someone leaves employment.', 1, 902),
  ('HRS-09', 'Security Awareness Training', 'Trains personnel so that they are aware of security and privacy matters.', 1, 903),
  ('HRS-11', 'Personal & Sensitive Data Awareness and Training', 'Informs personnel of the legal, regulatory and contractual obligations that relate to their role.', 1, 904),
  ('IAM-01', 'Identity and Access Management Policy and Procedures', 'Provides the governing policies for identity and access management.', 1, 1001),
  ('IAM-02', 'Strong Password Policy', 'Defines a policy that requires the use of strong passwords.', 1, 1002),
  ('IAM-04', 'Identity Inventory', 'Keeps a list of all identities that have access to organisational assets.', 1, 1003),
  ('IAM-08', 'User Access Review', 'Reviews access rights to systems and data at regular intervals and corrects them where needed.', 1, 1004),
  ('IAM-09', 'Segregation of Duties', 'Splits duties between different people to lower the risk of conflicts of interest.', 1, 1005),
  ('IAM-14', 'Strong Authentication', 'Requires multi-factor authentication for every account that can reach in-scope systems.', 1, 1006),
  ('IPY-01', 'Interoperability and Portability Policy and Procedures', 'Provides the governing policies for interoperability and data portability.', 1, 1101),
  ('IPY-02', 'Application Interface Availability', 'Offers cloud customers programming interfaces they can use to work with the service.', 1, 1102),
  ('IPY-03', 'Secure Interoperability and Portability Management', 'Uses secure methods for access between providers and between customers when systems interoperate or data is moved.', 1, 1103),
  ('IPY-04', 'Data Portability Contractual Obligations', 'Makes sure cloud customers can take their data out of the service in widely used standard formats.', 1, 1104),
  ('IVS-01', 'IVS Policy and Procedures', 'Provides the governing policies for infrastructure and virtualisation security.', 1, 1201),
  ('IVS-03', 'Network Security', 'Secures network traffic entering, leaving and moving laterally within the environment.', 1, 1202),
  ('IVS-04', 'OS Hardening and Base Controls', 'Hardens host and guest operating systems, hypervisors and the infrastructure control plane.', 1, 1203),
  ('IVS-06', 'Segmentation and Segregation', 'Separates in-scope from out-of-scope environments through fine-grained network segmentation.', 1, 1204),
  ('IVS-07', 'Migration to Cloud Environments', 'Moves workloads into cloud environments only against defined migration criteria.', 1, 1205),
  ('IVS-08', 'Network Architecture Documentation', 'Records and documents the network architectures in use.', 1, 1206),
  ('LOG-01', 'Logging and Monitoring Policy and Procedures', 'Provides the governing policies for logging and monitoring.', 1, 1301),
  ('LOG-02', 'Audit Logs Protection', 'Prevents unauthorised access to audit logs.', 1, 1302),
  ('LOG-03', 'Security Monitoring and Alerting', 'Determines which events are security-relevant and watches for them.', 1, 1303),
  ('LOG-05', 'Audit Logs Retention and Review', 'Fixes how long audit logs are kept and looks through them at regular intervals.', 1, 1304),
  ('LOG-08', 'Log Records', 'Determines which records must be kept to support audits and compliance.', 1, 1305),
  ('SEF-01', 'Security Incident Management Policy and Procedures', 'Provides the governing policies for handling security incidents.', 1, 1401),
  ('SEF-03', 'Incident Response Plans', 'Maintains approved, written incident response plans and makes them known to those who need them.', 1, 1402),
  ('SEF-05', 'Incident Response Testing', 'Tests incident response plans and procedures on a regular schedule.', 1, 1403),
  ('SEF-08', 'Incident Communication', 'Gives guidance on how the different stakeholders communicate with each other during an incident.', 1, 1404),
  ('STA-01', 'SSRM Policy and Procedures', 'Lays down policies for the shared security responsibility model across the supply chain.', 1, 1501),
  ('STA-04', 'Shared Responsibility Documentation', 'Describes the shared security responsibility model in the material provided to customers.', 1, 1502),
  ('STA-05', 'Supply Chain Risk Assessment', 'Assesses the risks posed by partners in the supply chain.', 1, 1503),
  ('STA-09', 'Primary Service and Contractual Agreement', 'Binds supply chain partners through contractual agreements.', 1, 1504),
  ('TVM-01', 'Threat and Vulnerability Management Policy and Procedures', 'Provides the governing policies for managing threats and vulnerabilities.', 1, 1601),
  ('TVM-03', 'Vulnerability Remediation Schedule', 'Sets a timetable for how quickly security patches are applied.', 1, 1602),
  ('TVM-07', 'Vulnerability Management Reporting', 'Defines measures for vulnerability management, tracks them and reports the results.', 1, 1603),
  ('TVM-08', 'Vulnerability Identification', 'Uses automated tooling to find vulnerabilities.', 1, 1604),
  ('UEM-01', 'Universal Endpoint Management Policy and Procedures', 'Provides the governing policies for managing all kinds of endpoints.', 1, 1701),
  ('UEM-03', 'Compatibility', 'Keeps endpoints compatible with the infrastructure they connect to.', 1, 1702),
  ('UEM-08', 'Endpoint Security Configuration', 'Applies the required security configuration settings to endpoints.', 1, 1703),
  ('UEM-12', 'Anti-Malware Detection and Prevention', 'Sets up anti-malware software on endpoints.', 1, 1704)
) AS v(code, name, description, level, sort_order)
WHERE c.source = 'csa_ccm_v4'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.description, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.description, v.level::int, v.sort_order::int);

-- eu_dora: 1 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    description = v.description,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('DORA-III.19b', 'Voluntary notification of significant cyber threats (Art. 19(2))', 'Financial entities may voluntarily notify competent authorities of significant cyber threats when they consider the threat relevant to the financial system, service users or clients.', 2, 322)
) AS v(code, name, description, level, sort_order)
WHERE c.source = 'eu_dora'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.description, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.description, v.level::int, v.sort_order::int);

-- idw_ps: 2 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    description = v.description,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('PS983', 'IDW PS 983 — Internal Audit Systems', 'Principles for the proper auditing of internal audit systems (the internal audit function and its processes).', 0, 350),
  ('PH1-2016', 'IDW PH 1/2016 — Tax Compliance Management Systems', 'IDW practice note on designing and auditing a tax compliance management system under IDW PS 980, applying the seven basic CMS elements to taxes.', 0, 400)
) AS v(code, name, description, level, sort_order)
WHERE c.source = 'idw_ps'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.description, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.description, v.level::int, v.sort_order::int);

-- iec_62443: 42 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    description = v.description,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('FR1', 'Identification and Authentication Control (IAC)', 'Foundational area covering how people, software processes and devices prove who they are before the control system lets them in.', 0, 100),
  ('FR2', 'Use Control (UC)', 'Foundational area ensuring that, once identified, each user or process can only carry out the actions its granted privileges allow.', 0, 200),
  ('FR3', 'System Integrity (SI)', 'Foundational area aimed at keeping the automation and control system free from unauthorised tampering with its software, data and communications.', 0, 300),
  ('FR4', 'Data Confidentiality (DC)', 'Foundational area keeping sensitive information secret, both while it travels over communication links and while it sits in storage.', 0, 400),
  ('FR5', 'Restricted Data Flow (RDF)', 'Foundational area that splits the control system into zones joined by conduits so that only needed traffic passes between them.', 0, 500),
  ('FR6', 'Timely Response to Events (TRE)', 'Foundational area about reacting to security breaches: informing the right parties, preserving evidence and correcting the situation in good time.', 0, 600),
  ('FR7', 'Resource Availability (RA)', 'Foundational area keeping essential control system services running despite attacks or overload that would degrade or deny them.', 0, 700),
  ('SR 1.1', 'Human user identification and authentication', 'Every person using the control system is uniquely identified and verified on each interface through which they can reach it.', 1, 110),
  ('SR 1.2', 'Software process and device identification and authentication', 'Software processes and devices connecting to the control system have their identity established and verified before they communicate.', 1, 120),
  ('SR 1.4', 'Identifier management', 'The system supports the full lifecycle of user identifiers, from setting them up and changing them to disabling and deleting them.', 1, 130),
  ('SR 1.5', 'Authenticator management', 'Passwords, keys, tokens and other authenticators are handed out, changed periodically and withdrawn under a controlled process.', 1, 140),
  ('SR 1.7', 'Strength of password-based authentication', 'Rules for password length and complexity are configurable and enforced so that weak passwords are rejected.', 1, 150),
  ('SR 1.13', 'Access via untrusted networks', 'Any access from untrusted networks is monitored and restricted, for example by requiring a VPN connection and multi-factor login.', 1, 160),
  ('SR 2.1', 'Authorization enforcement', 'A mechanism checks every request by an identified user against assigned permissions and blocks actions that are not authorised.', 1, 210),
  ('SR 2.2', 'Wireless use control', 'Wireless links to the control system are permitted only where approved, are watched, and are subject to enforced usage limits.', 1, 220),
  ('SR 2.4', 'Mobile code', 'Scripts, macros and other code that can move between systems and run automatically are limited according to defined rules.', 1, 230),
  ('SR 2.5', 'Session lock', 'Users or the system can lock an idle or unattended session so that nobody else can continue working in it.', 1, 240),
  ('SR 2.8', 'Auditable events', 'Security-relevant activity on all system components is captured in audit records for later review.', 1, 250),
  ('SR 2.10', 'Response to audit-processing failures', 'Defines what happens when audit logging breaks down, such as raising an alert, overwriting the oldest records or stopping the function.', 1, 260),
  ('SR 2.11', 'Timestamps', 'Audit records carry accurate time information drawn from a synchronised clock source so events can be correlated.', 1, 270),
  ('SR 3.1', 'Communication integrity', 'Data sent across networks is safeguarded so that unauthorised alteration in transit is prevented or detected.', 1, 310),
  ('SR 3.2', 'Malicious code protection', 'Mechanisms are in place to spot malicious software and stop it from affecting the control system.', 1, 320),
  ('SR 3.3', 'Security functionality verification', 'Security functions are checked to confirm that they actually work as intended, and problems found are reported.', 1, 330),
  ('SR 3.4', 'Software and information integrity', 'Unauthorised changes to software and stored information are recognised, and the system can react when such changes are found.', 1, 340),
  ('SR 3.8', 'Session integrity', 'Communication sessions are safeguarded so that they cannot be taken over, replayed or otherwise manipulated by an attacker.', 1, 350),
  ('SR 4.1', 'Information confidentiality', 'Information that needs protecting is kept confidential both while stored and while being transmitted.', 1, 410),
  ('SR 4.2', 'Information persistence', 'Storage media can be wiped of their information before they are reused or taken out of service.', 1, 420),
  ('SR 4.3', 'Use of cryptography', 'Wherever encryption or other cryptographic protection is used, it relies on algorithms and key sizes endorsed by recognised standards.', 1, 430),
  ('SR 5.1', 'Network segmentation', 'The network is divided into zones and conduits, with the split based on the results of the risk assessment.', 1, 510),
  ('SR 5.2', 'Zone boundary protection', 'Traffic crossing zone boundaries passes through enforcement points such as firewalls that apply the defined policy.', 1, 520),
  ('SR 5.3', 'General-purpose person-to-person communication restrictions', 'Messaging and similar general-purpose communication between people is restricted or blocked within the control system.', 1, 530),
  ('SR 6.1', 'Audit log accessibility', 'Authorised staff and tools can read the audit logs, while the logs themselves cannot be altered through that access.', 1, 610),
  ('SR 6.2', 'Continuous monitoring', 'Security monitoring runs continuously so that suspicious activity and breaches can be detected and reported.', 1, 620),
  ('SR 7.1', 'Denial of service protection', 'The system withstands denial-of-service situations and keeps operating, at least in a degraded mode, while under such stress.', 1, 710),
  ('SR 7.2', 'Resource management', 'Memory, processing and network resources are controlled so that misuse of them cannot exhaust what the system needs.', 1, 720),
  ('SR 7.3', 'Control system backup', 'Both user data and system data, such as configuration and application state, can be backed up regularly.', 1, 730),
  ('SR 7.4', 'Control system recovery and reconstitution', 'After a disruption or failure the system can be restored to a known secure state and brought back into operation.', 1, 740),
  ('SR 7.6', 'Network and security configuration settings', 'Network and security settings in use can be identified and recorded, giving a documented baseline of the configuration.', 1, 750),
  ('CR 1.1', 'Component-level human-user identification and authentication', 'At component level, each human user is uniquely identified and verified before being granted access to the component.', 1, 810),
  ('CR 3.4', 'Software and information integrity (component)', 'The component is able to check whether its firmware and software are genuine and have not been modified.', 1, 820),
  ('CR 7.1', 'Component DoS protection', 'The component keeps its essential functions running even when it is flooded or otherwise targeted by denial-of-service traffic.', 1, 830),
  ('CR 7.6', 'Component network and security configuration settings', 'The component can report and document the network and security settings it is configured with.', 1, 840)
) AS v(code, name, description, level, sort_order)
WHERE c.source = 'iec_62443'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.description, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.description, v.level::int, v.sort_order::int);

-- isae3402_soc2: 50 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    description = v.description,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('CC1', 'Control Environment', 'Criteria on the organisation''s foundation for internal control: the norms, processes and structures that shape how control is carried out everywhere in the entity.', 1, 101),
  ('CC1.1', 'COSO Principle 1: Demonstrates Commitment to Integrity and Ethical Values', 'Leadership sets and lives a clear tone on honesty and ethical behaviour, and the organisation expects the same commitment from its people.', 2, 1011),
  ('CC1.2', 'COSO Principle 2: Exercises Oversight Responsibility', 'The board stays independent of management and actively supervises how internal control is designed and operated.', 2, 1012),
  ('CC1.3', 'COSO Principle 3: Establishes Structure, Authority, and Responsibility', 'Under board oversight, management defines the organisational structure, reporting lines, and the authorities and responsibilities needed to pursue objectives.', 2, 1013),
  ('CC1.4', 'COSO Principle 4: Demonstrates Commitment to Competence', 'The organisation attracts, develops and keeps people with the skills and competence their roles require.', 2, 1014),
  ('CC1.5', 'COSO Principle 5: Enforces Accountability', 'People are held responsible for the internal control duties assigned to them, with accountability enforced through the organisation''s structures.', 2, 1015),
  ('CC2', 'Communication and Information', 'Criteria on how information needed for internal control to work is shared inside the organisation and with outside parties.', 1, 102),
  ('CC2.1', 'COSO Principle 13: Uses Relevant Information', 'The organisation collects or produces information that is relevant and of good quality and uses it so internal control can operate.', 2, 1021),
  ('CC2.2', 'COSO Principle 14: Communicates Internally', 'Information about internal control, including its objectives and who is responsible for what, is shared within the organisation.', 2, 1022),
  ('CC2.3', 'COSO Principle 15: Communicates Externally', 'The organisation exchanges information with external parties on matters that affect how internal control works.', 2, 1023),
  ('CC3', 'Risk Assessment', 'Criteria on how the organisation recognises and evaluates risks that could prevent it from reaching its objectives.', 1, 103),
  ('CC3.1', 'COSO Principle 6: Specifies Suitable Objectives', 'Objectives are stated clearly enough that the risks threatening them can be identified and evaluated.', 2, 1031),
  ('CC3.2', 'COSO Principle 7: Identifies and Analyzes Risk', 'Risks to the organisation''s objectives are identified and analysed, and the analysis is used to decide how each risk will be handled.', 2, 1032),
  ('CC3.3', 'COSO Principle 8: Assesses Fraud Risk', 'When assessing risks to its objectives, the organisation explicitly takes the possibility of fraud into account.', 2, 1033),
  ('CC3.4', 'COSO Principle 9: Identifies and Analyzes Significant Change', 'The organisation spots and evaluates changes, internal or external, that could materially affect its system of internal control.', 2, 1034),
  ('CC4', 'Monitoring Activities', 'Criteria on continuous and periodic reviews that check whether each part of internal control exists and works as intended.', 1, 104),
  ('CC4.1', 'COSO Principle 16: Selects and Develops Ongoing and Separate Evaluations', 'Ongoing monitoring, separate reviews or both are chosen, built and carried out to confirm the components of internal control are in place and operating.', 2, 1041),
  ('CC4.2', 'COSO Principle 17: Evaluates and Communicates Deficiencies', 'Control weaknesses are assessed and reported promptly to the people responsible for putting them right.', 2, 1042),
  ('CC5', 'Control Activities', 'Criteria on the policies, procedures and resulting actions that make sure management''s instructions for reducing risk are actually followed.', 1, 105),
  ('CC5.1', 'COSO Principle 10: Selects and Develops Control Activities', 'The organisation chooses and builds control activities that help bring risks to its objectives down to acceptable levels.', 2, 1051),
  ('CC5.2', 'COSO Principle 11: Selects and Develops General Controls over Technology', 'General IT controls over technology are selected and developed so that technology supports, rather than endangers, the achievement of objectives.', 2, 1052),
  ('CC5.3', 'COSO Principle 12: Deploys through Policies and Procedures', 'Control activities are put into practice through policies stating what is expected and procedures that carry those policies out.', 2, 1053),
  ('CC6', 'Logical and Physical Access Controls', 'Criteria on limiting logical and physical access to the system to authorised users and guarding it against unauthorised access.', 1, 106),
  ('CC7', 'System Operations', 'Criteria on spotting and monitoring unusual activity in system operations and deciding which events must be handled as security incidents.', 1, 107),
  ('CC8', 'Change Management', 'Criteria on governing changes to infrastructure, data, software and procedures so that unauthorised changes are prevented.', 1, 108),
  ('CC9', 'Risk Mitigation', 'Criteria on choosing and building activities that mitigate risk, including controls over vendors and business partners.', 1, 109),
  ('A', 'Availability', 'Trust services category about keeping the system available for operation and use to the extent promised or agreed.', 0, 200),
  ('A1', 'System Availability', 'Additional criteria for availability: capacity management, environmental protection, backup and recovery, and testing of recovery so that availability commitments can be met.', 1, 201),
  ('A1.1', 'Current Processing Capacity', 'The organisation tracks and evaluates how much processing capacity system components use and have, so that demand can be managed and capacity added when needed.', 2, 2011),
  ('A1.2', 'Environmental Protections', 'Environmental safeguards, supporting software, data backups and recovery infrastructure are authorised, designed or acquired, put in place, run, maintained and monitored.', 2, 2012),
  ('A1.3', 'Recovery Testing', 'The procedures in the recovery plan are tested to confirm the system can be restored in line with the organisation''s objectives.', 2, 2013),
  ('PI', 'Processing Integrity', 'Trust services category about system processing being complete, valid, accurate, timely and authorised so the organisation''s objectives are met.', 0, 300),
  ('PI1', 'Processing Completeness, Accuracy, and Timeliness', 'Additional criteria for processing integrity: policies and procedures that keep inputs, processing and outputs complete, accurate, timely and authorised.', 1, 301),
  ('PI1.1', 'Input Processing', 'Policies and procedures govern system inputs so that data entering processing is complete, correct and received on time.', 2, 3011),
  ('PI1.2', 'System Processing', 'Policies and procedures make sure the system processes data completely, validly, correctly, on time and only as authorised.', 2, 3012),
  ('PI1.3', 'Output Processing', 'Policies and procedures make sure what the system produces is complete, correct and delivered on time.', 2, 3013),
  ('PI1.4', 'Error and Exception Handling', 'Policies and procedures define what counts as an error or exception and how such cases are detected and dealt with.', 2, 3014),
  ('C', 'Confidentiality', 'Trust services category about protecting information classified as confidential in line with commitments and agreements.', 0, 400),
  ('C1', 'Confidential Information Protection', 'Additional criteria for confidentiality: confidential information is recognised, kept safe and handled so the organisation''s confidentiality objectives are met.', 1, 401),
  ('C1.1', 'Identification of Confidential Information', 'The organisation recognises which information is confidential, keeps it protected and sets how long it is to be retained.', 2, 4011),
  ('C1.2', 'Disposal of Confidential Information', 'Confidential information is destroyed or disposed of in a way that keeps the organisation''s confidentiality objectives intact.', 2, 4012),
  ('P', 'Privacy', 'Trust services category about handling personal information across its life cycle, from collection and use to retention, disclosure and disposal, in line with the organisation''s objectives.', 0, 500),
  ('P1', 'Notice and Communication of Objectives', 'Data subjects are told how the organisation handles their personal information, so privacy objectives are supported by transparent notice.', 1, 501),
  ('P2', 'Choice and Consent', 'Data subjects learn what choices they have about how their personal information is collected, used, kept, shared and disposed of, and the organisation obtains their consent.', 1, 502),
  ('P3', 'Collection', 'Personal information is gathered only for the purposes stated in the privacy notice.', 1, 503),
  ('P4', 'Use, Retention, and Disposal', 'Use and retention of personal information stay within the purposes given in the notice, and the information is disposed of once it is no longer required.', 1, 504),
  ('P5', 'Access', 'Data subjects can see the personal information held about them and ask for it to be corrected, with a mechanism for obtaining consent for changes.', 1, 505),
  ('P6', 'Disclosure and Notification', 'Personal information goes to third parties only with the data subject''s consent, and data subjects are informed about incidents and breaches affecting them.', 1, 506),
  ('P7', 'Quality', 'The organisation keeps personal information correct, current, complete and relevant to the privacy objectives it pursues.', 1, 507),
  ('P8', 'Monitoring and Enforcement', 'Compliance with privacy policies and procedures is monitored, and there is a process for handling privacy complaints and disputes.', 1, 508)
) AS v(code, name, description, level, sort_order)
WHERE c.source = 'isae3402_soc2'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.description, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.description, v.level::int, v.sort_order::int);

-- iso_22301_2019: 25 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    description = v.description,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('4.1', 'Understanding the organization and its context', 'Identifies the internal and external factors that matter to the organisation''s mission and could help or hinder what its business continuity system is meant to achieve.', 1, 401),
  ('4.2', 'Understanding the needs and expectations of interested parties', 'Names the stakeholders relevant to business continuity, what they require, and the legal and regulatory obligations that apply.', 1, 402),
  ('4.3', 'Determining the scope of the BCMS', 'Decides which parts of the organisation, products and services the continuity system covers, taking account of its context and stakeholder requirements.', 1, 403),
  ('4.4', 'Business continuity management system', 'The organisation sets up and runs its business continuity system, keeps it current and develops it further, including the processes it needs and how they interact.', 1, 404),
  ('5.1', 'Leadership and commitment', 'Senior leadership takes visible ownership of business continuity: it sees that policy and objectives exist, that resources are provided and that the system delivers its intended results.', 1, 501),
  ('5.2', 'Policy', 'Senior leadership issues a business continuity policy suited to the organisation that frames its objectives and commits it to meeting applicable requirements and to ongoing improvement.', 1, 502),
  ('5.3', 'Organizational roles, responsibilities and authorities', 'Leadership makes clear who holds which continuity role and authority, and makes these assignments known throughout the organisation.', 1, 503),
  ('6.1', 'Actions to address risks and opportunities', 'Looks at the risks and opportunities that could affect whether the continuity system works, and plans action to avoid or lessen unwanted effects and to support improvement.', 1, 601),
  ('6.2', 'Business continuity objectives and plans to achieve them', 'Sets measurable continuity goals for relevant functions and levels that are consistent with the policy, tracked, shared with those concerned and updated when needed.', 1, 602),
  ('6.3', 'Planning of changes', 'Changes to the continuity management system are made according to a plan rather than ad hoc, so that they happen in an orderly way.', 1, 603),
  ('7.1', 'Resources', 'Works out and supplies the resources required to set up, run, maintain and improve business continuity management.', 1, 701),
  ('7.2', 'Competence', 'Defines what skills people need when their work affects continuity performance, and makes sure they have them through education, training or experience.', 1, 702),
  ('7.3', 'Awareness', 'People working for the organisation know the continuity policy, how they contribute to making the system effective and what happens if they do not follow it.', 1, 703),
  ('7.4', 'Communication', 'Plans internal and external communication about business continuity: the topics, timing, audiences and channels to use.', 1, 704),
  ('7.5', 'Documented information', 'Keeps the documents and records that the continuity system needs to work effectively, both those the standard calls for and those the organisation itself considers necessary.', 1, 705),
  ('8.1', 'Operational planning and control', 'Plans, runs and controls the processes that deliver business continuity and the actions decided in planning, managing planned changes and looking into unplanned ones.', 1, 801),
  ('8.2', 'Business impact analysis and risk assessment', 'A documented, repeatable process sets the context, works out how disruptions would affect the business (BIA) and rates the risk of those disruptions occurring.', 1, 802),
  ('8.3', 'Business continuity strategies and solutions', 'Based on the BIA and risk assessment results, the organisation picks continuity strategies and solutions that protect priority activities, stabilise and restore operations and limit the damage.', 1, 803),
  ('8.4', 'Business continuity plans and procedures', 'Continuity plans and procedures are created and kept current so the organisation can handle a disruption, keep priority activities going within the BIA recovery objectives and return to normal.', 1, 804),
  ('8.5', 'Exercise programme', 'A programme of realistic, scenario-based exercises checks that continuity strategies and solutions meet the objectives, with findings captured in reports after each exercise.', 1, 805),
  ('9.1', 'Monitoring, measurement, analysis and evaluation', 'Decides what aspects of business continuity are tracked and measured, which methods are used, and at what points the results are reviewed and assessed.', 1, 901),
  ('9.2', 'Internal audit', 'Regular internal audits check whether the continuity system meets the organisation''s own requirements and those of the standard, and whether it is properly in place and maintained.', 1, 902),
  ('9.3', 'Management review', 'Senior leadership periodically checks that the continuity system is still appropriate and effective, considering open actions, changes in context and continuity performance.', 1, 903),
  ('10.1', 'Nonconformity and corrective action', 'When something does not conform, the organisation deals with it, looks for the causes, takes action to stop it recurring, checks the action worked and adjusts the system if needed.', 1, 1001),
  ('10.2', 'Continual improvement', 'Uses policy, objectives, audit results, analysis of monitored events, corrective actions and management review findings to keep making business continuity management better.', 1, 1002)
) AS v(code, name, description, level, sort_order)
WHERE c.source = 'iso_22301_2019'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.description, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.description, v.level::int, v.sort_order::int);

-- iso_27001_2022_annex_a: 93 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    description = v.description,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('A.5.1', 'Policies for information security', 'The organisation sets out an overall security policy plus supporting topic policies, has leadership approve them, makes sure staff and relevant outside parties know and confirm them, and revisits them periodically or after major change.', 1, 501),
  ('A.5.2', 'Information security roles and responsibilities', 'Makes clear which security roles exist in the organisation and who holds each of them, so that every security task has a named owner.', 1, 502),
  ('A.5.3', 'Segregation of duties', 'Keeps tasks and areas of responsibility that conflict with one another in separate hands, reducing the chance of error, misuse or fraud going unnoticed.', 1, 503),
  ('A.5.4', 'Management responsibilities', 'Leadership expects and makes sure that everyone working for the organisation follows its security policy, the topic policies and the related procedures in their daily work.', 1, 504),
  ('A.5.5', 'Contact with authorities', 'The organisation builds and keeps up working relationships with the public authorities that matter for its security, such as regulators and law enforcement.', 1, 505),
  ('A.5.6', 'Contact with special interest groups', 'Maintains ongoing links with security forums, specialist interest groups and professional bodies to exchange knowledge and stay informed about security practice.', 1, 506),
  ('A.5.7', 'Threat intelligence', 'Gathers and evaluates information about threats to the organisation''s information security so that it gains usable insight into the current threat landscape.', 1, 507),
  ('A.5.8', 'Information security in project management', 'Ensures that security considerations are a built-in part of how projects are run, from initiation through delivery, regardless of project type.', 1, 508),
  ('A.5.9', 'Inventory of information and other associated assets', 'The organisation records its information and related assets, together with their owners, in an inventory and keeps that record current.', 1, 509),
  ('A.5.10', 'Acceptable use of information and other associated assets', 'Documents and applies rules on how information and related assets may be used and how they are to be handled, so permitted use is clear to everyone.', 1, 510),
  ('A.5.11', 'Return of assets', 'Makes sure that staff and other parties hand back all organisational assets they hold when their role changes or their employment, contract or agreement ends.', 1, 511),
  ('A.5.12', 'Classification of information', 'Information is sorted into protection levels according to the organisation''s needs for confidentiality, integrity and availability and the expectations of relevant interested parties.', 1, 512),
  ('A.5.13', 'Labelling of information', 'Puts into practice procedures for marking information that match the organisation''s chosen classification scheme, so its protection level is visible.', 1, 513),
  ('A.5.14', 'Information transfer', 'Defines rules, procedures or agreements covering every channel used to move information, both inside the organisation and to or from external parties.', 1, 514),
  ('A.5.15', 'Access control', 'Sets up and enforces rules governing physical and logical access to information and related assets, derived from business and security requirements.', 1, 515),
  ('A.5.16', 'Identity management', 'Governs identities across their whole life, from creation through changes to removal, so each identity can be traced to a person or system.', 1, 516),
  ('A.5.17', 'Authentication information', 'A managed process governs how passwords and other authentication secrets are issued and handled, including guidance to staff on keeping them safe.', 1, 517),
  ('A.5.18', 'Access rights', 'Access rights to information and related assets are granted, periodically checked, adjusted and revoked in line with the organisation''s access control policy and rules.', 1, 518),
  ('A.5.19', 'Information security in supplier relationships', 'The organisation establishes and follows processes to control security risks that arise from using products or services delivered by suppliers.', 1, 519),
  ('A.5.20', 'Addressing information security within supplier agreements', 'Agrees the security requirements that apply with each supplier, tailored to the kind of relationship, and records them in the arrangement with that supplier.', 1, 520),
  ('A.5.21', 'Managing information security in the ICT supply chain', 'Puts processes in place to handle security risks stemming from the supply chain behind the ICT products and services the organisation relies on.', 1, 521),
  ('A.5.22', 'Monitoring, review and change management of supplier services', 'Regularly tracks, reviews and assesses how suppliers deliver services and protect information, and manages changes to those practices.', 1, 522),
  ('A.5.23', 'Information security for use of cloud services', 'Sets up processes for obtaining, using, administering and leaving cloud services that reflect the organisation''s own security requirements.', 1, 523),
  ('A.5.24', 'Information security incident management planning and preparation', 'Prepares the organisation to handle security incidents by setting up and communicating an incident management process along with clear roles and responsibilities.', 1, 524),
  ('A.5.25', 'Assessment and decision on information security events', 'Each reported security event is evaluated by the organisation, which then decides whether it should be treated as a security incident.', 1, 525),
  ('A.5.26', 'Response to information security incidents', 'Handles security incidents by following documented response procedures, so that the organisation reacts in a consistent and controlled way.', 1, 526),
  ('A.5.27', 'Learning from information security incidents', 'Uses lessons learned from past security incidents to reinforce and improve the organisation''s security controls.', 1, 527),
  ('A.5.28', 'Collection of evidence', 'Defines and applies procedures for identifying, gathering, acquiring and preserving evidence connected with security events, so it remains usable for later action.', 1, 528),
  ('A.5.29', 'Information security during disruption', 'Plans how the organisation keeps information security at a suitable level while operations are disrupted, for example during a crisis or outage.', 1, 529),
  ('A.5.30', 'ICT readiness for business continuity', 'Plans, implements, maintains and tests the readiness of ICT services so they support the organisation''s business continuity objectives and ICT continuity needs.', 1, 530),
  ('A.5.31', 'Legal, statutory, regulatory and contractual requirements', 'Identifies and documents the legal, regulatory and contractual obligations relevant to security, together with how the organisation meets them, and keeps this record current.', 1, 531),
  ('A.5.32', 'Intellectual property rights', 'The organisation has suitable procedures in place to respect and safeguard intellectual property rights, such as licences and copyrights.', 1, 532),
  ('A.5.33', 'Protection of records', 'Protects records against being lost, destroyed, falsified, or accessed or disclosed without authorisation, keeping them reliable for as long as they are needed.', 1, 533),
  ('A.5.34', 'Privacy and protection of PII', 'Identifies and fulfils the privacy and personal data protection requirements that apply to the organisation through law, regulation and contracts.', 1, 534),
  ('A.5.35', 'Independent review of information security', 'Has the organisation''s approach to information security and its implementation, covering people, processes and technology, reviewed by an independent party periodically and after significant change.', 1, 535),
  ('A.5.36', 'Compliance with policies, rules and standards for information security', 'Regularly checks whether the security policy, topic policies, rules and standards adopted by the organisation are actually being followed.', 1, 536),
  ('A.5.37', 'Documented operating procedures', 'Documents the operating procedures for information processing facilities and makes them available to the staff who rely on them.', 1, 537),
  ('A.6.1', 'Screening', 'Verifies the background of prospective staff before they join and on an ongoing basis, in line with law and ethics and proportionate to business needs, information sensitivity and assessed risk.', 1, 601),
  ('A.6.2', 'Terms and conditions of employment', 'Employment contracts set out the information security responsibilities of both the employee and the organisation, so obligations are agreed from the start.', 1, 602),
  ('A.6.3', 'Information security awareness, education and training', 'Gives staff and relevant interested parties security awareness, education and training suited to their role, together with regular updates on the security policies and procedures.', 1, 603),
  ('A.6.4', 'Disciplinary process', 'Establishes and communicates a formal disciplinary process for dealing with staff and other relevant parties who breach the security policy.', 1, 604),
  ('A.6.5', 'Responsibilities after termination or change of employment', 'Defines which security obligations continue after someone leaves or changes role, communicates them to the persons concerned and enforces them.', 1, 605),
  ('A.6.6', 'Confidentiality or non-disclosure agreements', 'Identifies and documents confidentiality or non-disclosure agreements that reflect the organisation''s protection needs, reviews them regularly and has staff and relevant parties sign them.', 1, 606),
  ('A.6.7', 'Remote working', 'Applies security measures for staff working away from the organisation''s premises, protecting information that is accessed, processed or stored remotely.', 1, 607),
  ('A.6.8', 'Information security event reporting', 'Gives staff a way to report observed or suspected security events promptly through suitable channels, so the organisation learns of them early.', 1, 608),
  ('A.7.1', 'Physical security perimeters', 'The organisation draws clear boundaries around sites and zones that hold information or related assets and uses those boundaries as a physical barrier against unauthorised access.', 1, 701),
  ('A.7.2', 'Physical entry', 'Restricts who can physically enter protected areas by controlling doors, gates, delivery points and other access points, so only authorised people get in.', 1, 702),
  ('A.7.3', 'Securing offices, rooms and facilities', 'Plans and puts in place physical protection for individual offices, rooms and facilities so that the information and equipment inside them are kept safe.', 1, 703),
  ('A.7.4', 'Physical security monitoring', 'Keeps sites under ongoing surveillance, for example with alarms, cameras or guards, to detect and respond to attempts at unauthorised physical entry.', 1, 704),
  ('A.7.5', 'Protecting against physical and environmental threats', 'Assesses and guards infrastructure against natural hazards such as fire, flood or storms as well as deliberate or accidental physical harm, through planned and implemented protective measures.', 1, 705),
  ('A.7.6', 'Working in secure areas', 'Sets out and applies rules for people working inside protected areas so that their presence and activities do not put the information and assets there at risk.', 1, 706),
  ('A.7.7', 'Clear desk and clear screen', 'The organisation sets and enforces rules that papers and removable media are put away and that unattended screens are locked or cleared, preventing casual disclosure.', 1, 707),
  ('A.7.8', 'Equipment siting and protection', 'Places equipment in suitable, safe locations and shields it from environmental risks, damage and unauthorised access.', 1, 708),
  ('A.7.9', 'Security of assets off-premises', 'Ensures that devices and other assets used or kept outside the organisation''s own premises, such as laptops taken home or on travel, receive adequate protection.', 1, 709),
  ('A.7.10', 'Storage media', 'Handles storage media securely at every stage from purchase through use and transport to disposal, following the organisation''s classification and handling rules.', 1, 710),
  ('A.7.11', 'Supporting utilities', 'Protects information processing facilities against outages of power, cooling, telecommunications and other supporting services, for example through backup supplies and monitoring.', 1, 711),
  ('A.7.12', 'Cabling security', 'Routes and shields power and data cabling, including cables for supporting services, so that it cannot easily be tapped, disrupted or damaged.', 1, 712),
  ('A.7.13', 'Equipment maintenance', 'Services and maintains equipment properly, in line with requirements, so that it keeps information available and does not compromise its integrity or confidentiality.', 1, 713),
  ('A.7.14', 'Secure disposal or re-use of equipment', 'Before equipment with storage is thrown away or reused, checks are made that any sensitive data and licensed software on it have been removed or securely wiped.', 1, 714),
  ('A.8.1', 'User endpoint devices', 'Secures laptops, phones, desktops and other end-user devices so that the information they hold, process or give access to stays protected.', 1, 801),
  ('A.8.2', 'Privileged access rights', 'Limits elevated administrator and superuser rights to those who need them and controls how such rights are granted, used and reviewed.', 1, 802),
  ('A.8.3', 'Information access restriction', 'Grants access to information and related assets only as permitted by the organisation''s access control policy, preventing unauthorised use.', 1, 803),
  ('A.8.4', 'Access to source code', 'Controls who may read or change source code, development tools and software libraries, so that code cannot be altered or exposed without authorisation.', 1, 804),
  ('A.8.5', 'Secure authentication', 'Puts in place robust login methods and procedures, such as strong passwords or multi-factor authentication, matched to the sensitivity of what is accessed and the access control policy.', 1, 805),
  ('A.8.6', 'Capacity management', 'Tracks how computing, storage and network resources are used and scales them to meet present and anticipated demand, avoiding shortages that affect availability.', 1, 806),
  ('A.8.7', 'Protection against malware', 'Defends systems against viruses and other malicious software with technical safeguards, combined with user awareness so staff recognise and avoid malware threats.', 1, 807),
  ('A.8.8', 'Management of technical vulnerabilities', 'Collects information on technical weaknesses in the systems in use, assesses how exposed the organisation is to them and takes suitable action such as patching or mitigation.', 1, 808),
  ('A.8.9', 'Configuration management', 'Defines secure baseline settings for hardware, software, services and networks, documents and applies them, and keeps them under monitoring and periodic review.', 1, 809),
  ('A.8.10', 'Information deletion', 'Removes information from systems, devices and other storage once it is no longer needed, reducing the risk of unnecessary exposure.', 1, 810),
  ('A.8.11', 'Data masking', 'Hides or obscures sensitive data, for example through pseudonymisation or anonymisation, as required by access control and related policies, business needs and applicable law.', 1, 811),
  ('A.8.12', 'Data leakage prevention', 'Uses measures to detect and stop sensitive information from leaving the organisation without authorisation via systems, networks or other devices that handle it.', 1, 812),
  ('A.8.13', 'Information backup', 'Keeps backups of information, software and systems in line with the backup policy and tests them regularly to confirm they can be restored.', 1, 813),
  ('A.8.14', 'Redundancy of information processing facilities', 'Builds enough duplicate capacity into information processing facilities that services stay available when a component fails, in line with availability needs.', 1, 814),
  ('A.8.15', 'Logging', 'Records user activity, exceptions, faults and other relevant events in logs, which are kept, safeguarded against tampering and reviewed.', 1, 815),
  ('A.8.16', 'Monitoring activities', 'Watches networks, systems and applications for unusual behaviour and acts on what is found to assess whether a security incident may be occurring.', 1, 816),
  ('A.8.17', 'Clock synchronization', 'Aligns the system clocks of the organisation''s information processing systems with approved reference time sources, so that logs and events can be correlated reliably.', 1, 817),
  ('A.8.18', 'Use of privileged utility programs', 'Strictly limits and controls the use of utility programs that are able to bypass system or application security controls.', 1, 818),
  ('A.8.19', 'Installation of software on operational systems', 'Controls how software is installed on live systems through defined procedures and measures, preventing unauthorised or insecure installations.', 1, 819),
  ('A.8.20', 'Networks security', 'Protects networks and network devices through secure configuration, management and control, so that information in connected systems and applications is safeguarded.', 1, 820),
  ('A.8.21', 'Security of network services', 'Determines the security features, service levels and requirements for network services, whether in-house or outsourced, puts them in place and monitors them.', 1, 821),
  ('A.8.22', 'Segregation of networks', 'Divides networks into separate segments for different groups of services, users and systems to limit the spread of attacks and unauthorised access.', 1, 822),
  ('A.8.23', 'Web filtering', 'Controls which external websites can be reached, for example by blocking known malicious sites, to lower the risk of exposure to harmful content.', 1, 823),
  ('A.8.24', 'Use of cryptography', 'Establishes and applies rules on how encryption and other cryptographic techniques are used effectively, including how cryptographic keys are managed.', 1, 824),
  ('A.8.25', 'Secure development life cycle', 'Sets and follows rules that build security into the whole process of developing software and systems.', 1, 825),
  ('A.8.26', 'Application security requirements', 'Determines, documents and approves the security requirements an application needs to meet, both when it is built in-house and when it is bought.', 1, 826),
  ('A.8.27', 'Secure system architecture and engineering principles', 'Defines and documents principles for designing and building secure systems, keeps them up to date and applies them in all system development work.', 1, 827),
  ('A.8.28', 'Secure coding', 'Developers follow secure coding practices when writing software, reducing the likelihood of security flaws in the code.', 1, 828),
  ('A.8.29', 'Security testing in development and acceptance', 'Defines security testing activities and carries them out as part of development and before systems are accepted into use.', 1, 829),
  ('A.8.30', 'Outsourced development', 'When system development is outsourced, the organisation steers the supplier''s work and monitors and reviews it to make sure its security needs are met.', 1, 830),
  ('A.8.31', 'Separation of development, test and production environments', 'Keeps development, test and live environments apart and protects each of them, so that work in one cannot compromise another.', 1, 831),
  ('A.8.32', 'Change management', 'Applies a controlled change management process to changes in information systems and processing facilities, so that changes are assessed, approved and tracked.', 1, 832),
  ('A.8.33', 'Test information', 'Chooses data used for testing carefully and protects and manages it, particularly where it is derived from real or sensitive information.', 1, 833),
  ('A.8.34', 'Protection of information systems during audit testing', 'Plans audits and other assurance tests on live systems and agrees them in advance between the testers and responsible management, minimising disruption to operations.', 1, 834)
) AS v(code, name, description, level, sort_order)
WHERE c.source = 'iso_27001_2022_annex_a'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.description, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.description, v.level::int, v.sort_order::int);

-- iso27002_2022: 93 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    description = v.description,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('A.5.1', 'Policies for information security', 'The organisation sets out an overall security policy plus supporting topic policies, has leadership approve them, makes sure staff and relevant outside parties know and confirm them, and revisits them periodically or after major change.', 1, 101),
  ('A.5.2', 'Information security roles and responsibilities', 'Makes clear which security roles exist in the organisation and who holds each of them, so that every security task has a named owner.', 1, 102),
  ('A.5.3', 'Segregation of duties', 'Keeps tasks and areas of responsibility that conflict with one another in separate hands, reducing the chance of error, misuse or fraud going unnoticed.', 1, 103),
  ('A.5.4', 'Management responsibilities', 'Leadership expects and makes sure that everyone working for the organisation follows its security policy, the topic policies and the related procedures in their daily work.', 1, 104),
  ('A.5.5', 'Contact with authorities', 'The organisation builds and keeps up working relationships with the public authorities that matter for its security, such as regulators and law enforcement.', 1, 105),
  ('A.5.6', 'Contact with special interest groups', 'Maintains ongoing links with security forums, specialist interest groups and professional bodies to exchange knowledge and stay informed about security practice.', 1, 106),
  ('A.5.7', 'Threat intelligence', 'Gathers and evaluates information about threats to the organisation''s information security so that it gains usable insight into the current threat landscape.', 1, 107),
  ('A.5.8', 'Information security in project management', 'Ensures that security considerations are a built-in part of how projects are run, from initiation through delivery, regardless of project type.', 1, 108),
  ('A.5.9', 'Inventory of information and other associated assets', 'The organisation records its information and related assets, together with their owners, in an inventory and keeps that record current.', 1, 109),
  ('A.5.10', 'Acceptable use of information and other associated assets', 'Documents and applies rules on how information and related assets may be used and how they are to be handled, so permitted use is clear to everyone.', 1, 110),
  ('A.5.11', 'Return of assets', 'Makes sure that staff and other parties hand back all organisational assets they hold when their role changes or their employment, contract or agreement ends.', 1, 111),
  ('A.5.12', 'Classification of information', 'Information is sorted into protection levels according to the organisation''s needs for confidentiality, integrity and availability and the expectations of relevant interested parties.', 1, 112),
  ('A.5.13', 'Labelling of information', 'Puts into practice procedures for marking information that match the organisation''s chosen classification scheme, so its protection level is visible.', 1, 113),
  ('A.5.14', 'Information transfer', 'Defines rules, procedures or agreements covering every channel used to move information, both inside the organisation and to or from external parties.', 1, 114),
  ('A.5.15', 'Access control', 'Sets up and enforces rules governing physical and logical access to information and related assets, derived from business and security requirements.', 1, 115),
  ('A.5.16', 'Identity management', 'Governs identities across their whole life, from creation through changes to removal, so each identity can be traced to a person or system.', 1, 116),
  ('A.5.17', 'Authentication information', 'A managed process governs how passwords and other authentication secrets are issued and handled, including guidance to staff on keeping them safe.', 1, 117),
  ('A.5.18', 'Access rights', 'Access rights to information and related assets are granted, periodically checked, adjusted and revoked in line with the organisation''s access control policy and rules.', 1, 118),
  ('A.5.19', 'Information security in supplier relationships', 'The organisation establishes and follows processes to control security risks that arise from using products or services delivered by suppliers.', 1, 119),
  ('A.5.20', 'Addressing information security within supplier agreements', 'Agrees the security requirements that apply with each supplier, tailored to the kind of relationship, and records them in the arrangement with that supplier.', 1, 120),
  ('A.5.21', 'Managing information security in the ICT supply chain', 'Puts processes in place to handle security risks stemming from the supply chain behind the ICT products and services the organisation relies on.', 1, 121),
  ('A.5.22', 'Monitoring, review and change management of supplier services', 'Regularly tracks, reviews and assesses how suppliers deliver services and protect information, and manages changes to those practices.', 1, 122),
  ('A.5.23', 'Information security for use of cloud services', 'Sets up processes for obtaining, using, administering and leaving cloud services that reflect the organisation''s own security requirements.', 1, 123),
  ('A.5.24', 'Information security incident management planning and preparation', 'Prepares the organisation to handle security incidents by setting up and communicating an incident management process along with clear roles and responsibilities.', 1, 124),
  ('A.5.25', 'Assessment and decision on information security events', 'Each reported security event is evaluated by the organisation, which then decides whether it should be treated as a security incident.', 1, 125),
  ('A.5.26', 'Response to information security incidents', 'Handles security incidents by following documented response procedures, so that the organisation reacts in a consistent and controlled way.', 1, 126),
  ('A.5.27', 'Learning from information security incidents', 'Uses lessons learned from past security incidents to reinforce and improve the organisation''s security controls.', 1, 127),
  ('A.5.28', 'Collection of evidence', 'Defines and applies procedures for identifying, gathering, acquiring and preserving evidence connected with security events, so it remains usable for later action.', 1, 128),
  ('A.5.29', 'Information security during disruption', 'Plans how the organisation keeps information security at a suitable level while operations are disrupted, for example during a crisis or outage.', 1, 129),
  ('A.5.30', 'ICT readiness for business continuity', 'Plans, implements, maintains and tests the readiness of ICT services so they support the organisation''s business continuity objectives and ICT continuity needs.', 1, 130),
  ('A.5.31', 'Legal, statutory, regulatory and contractual requirements', 'Identifies and documents the legal, regulatory and contractual obligations relevant to security, together with how the organisation meets them, and keeps this record current.', 1, 131),
  ('A.5.32', 'Intellectual property rights', 'The organisation has suitable procedures in place to respect and safeguard intellectual property rights, such as licences and copyrights.', 1, 132),
  ('A.5.33', 'Protection of records', 'Protects records against being lost, destroyed, falsified, or accessed or disclosed without authorisation, keeping them reliable for as long as they are needed.', 1, 133),
  ('A.5.34', 'Privacy and protection of PII', 'Identifies and fulfils the privacy and personal data protection requirements that apply to the organisation through law, regulation and contracts.', 1, 134),
  ('A.5.35', 'Independent review of information security', 'Has the organisation''s approach to information security and its implementation, covering people, processes and technology, reviewed by an independent party periodically and after significant change.', 1, 135),
  ('A.5.36', 'Compliance with policies, rules and standards', 'Regularly checks whether the security policy, topic policies, rules and standards adopted by the organisation are actually being followed.', 1, 136),
  ('A.5.37', 'Documented operating procedures', 'Documents the operating procedures for information processing facilities and makes them available to the staff who rely on them.', 1, 137),
  ('A.6.1', 'Screening', 'Verifies the background of prospective staff before they join and on an ongoing basis, in line with law and ethics and proportionate to business needs, information sensitivity and assessed risk.', 1, 201),
  ('A.6.2', 'Terms and conditions of employment', 'Employment contracts set out the information security responsibilities of both the employee and the organisation, so obligations are agreed from the start.', 1, 202),
  ('A.6.3', 'Information security awareness, education and training', 'Gives staff and relevant interested parties security awareness, education and training suited to their role, together with regular updates on the security policies and procedures.', 1, 203),
  ('A.6.4', 'Disciplinary process', 'Establishes and communicates a formal disciplinary process for dealing with staff and other relevant parties who breach the security policy.', 1, 204),
  ('A.6.5', 'Responsibilities after termination or change of employment', 'Defines which security obligations continue after someone leaves or changes role, communicates them to the persons concerned and enforces them.', 1, 205),
  ('A.6.6', 'Confidentiality or non-disclosure agreements', 'Identifies and documents confidentiality or non-disclosure agreements that reflect the organisation''s protection needs, reviews them regularly and has staff and relevant parties sign them.', 1, 206),
  ('A.6.7', 'Remote working', 'Applies security measures for staff working away from the organisation''s premises, protecting information that is accessed, processed or stored remotely.', 1, 207),
  ('A.6.8', 'Information security event reporting', 'Gives staff a way to report observed or suspected security events promptly through suitable channels, so the organisation learns of them early.', 1, 208),
  ('A.7.1', 'Physical security perimeters', 'The organisation draws clear boundaries around sites and zones that hold information or related assets and uses those boundaries as a physical barrier against unauthorised access.', 1, 301),
  ('A.7.2', 'Physical entry', 'Restricts who can physically enter protected areas by controlling doors, gates, delivery points and other access points, so only authorised people get in.', 1, 302),
  ('A.7.3', 'Securing offices, rooms and facilities', 'Plans and puts in place physical protection for individual offices, rooms and facilities so that the information and equipment inside them are kept safe.', 1, 303),
  ('A.7.4', 'Physical security monitoring', 'Keeps sites under ongoing surveillance, for example with alarms, cameras or guards, to detect and respond to attempts at unauthorised physical entry.', 1, 304),
  ('A.7.5', 'Protecting against physical and environmental threats', 'Assesses and guards infrastructure against natural hazards such as fire, flood or storms as well as deliberate or accidental physical harm, through planned and implemented protective measures.', 1, 305),
  ('A.7.6', 'Working in secure areas', 'Sets out and applies rules for people working inside protected areas so that their presence and activities do not put the information and assets there at risk.', 1, 306),
  ('A.7.7', 'Clear desk and clear screen', 'The organisation sets and enforces rules that papers and removable media are put away and that unattended screens are locked or cleared, preventing casual disclosure.', 1, 307),
  ('A.7.8', 'Equipment siting and protection', 'Places equipment in suitable, safe locations and shields it from environmental risks, damage and unauthorised access.', 1, 308),
  ('A.7.9', 'Security of assets off-premises', 'Ensures that devices and other assets used or kept outside the organisation''s own premises, such as laptops taken home or on travel, receive adequate protection.', 1, 309),
  ('A.7.10', 'Storage media', 'Handles storage media securely at every stage from purchase through use and transport to disposal, following the organisation''s classification and handling rules.', 1, 310),
  ('A.7.11', 'Supporting utilities', 'Protects information processing facilities against outages of power, cooling, telecommunications and other supporting services, for example through backup supplies and monitoring.', 1, 311),
  ('A.7.12', 'Cabling security', 'Routes and shields power and data cabling, including cables for supporting services, so that it cannot easily be tapped, disrupted or damaged.', 1, 312),
  ('A.7.13', 'Equipment maintenance', 'Services and maintains equipment properly, in line with requirements, so that it keeps information available and does not compromise its integrity or confidentiality.', 1, 313),
  ('A.7.14', 'Secure disposal or re-use of equipment', 'Before equipment with storage is thrown away or reused, checks are made that any sensitive data and licensed software on it have been removed or securely wiped.', 1, 314),
  ('A.8.1', 'User endpoint devices', 'Secures laptops, phones, desktops and other end-user devices so that the information they hold, process or give access to stays protected.', 1, 401),
  ('A.8.2', 'Privileged access rights', 'Limits elevated administrator and superuser rights to those who need them and controls how such rights are granted, used and reviewed.', 1, 402),
  ('A.8.3', 'Information access restriction', 'Grants access to information and related assets only as permitted by the organisation''s access control policy, preventing unauthorised use.', 1, 403),
  ('A.8.4', 'Access to source code', 'Controls who may read or change source code, development tools and software libraries, so that code cannot be altered or exposed without authorisation.', 1, 404),
  ('A.8.5', 'Secure authentication', 'Puts in place robust login methods and procedures, such as strong passwords or multi-factor authentication, matched to the sensitivity of what is accessed and the access control policy.', 1, 405),
  ('A.8.6', 'Capacity management', 'Tracks how computing, storage and network resources are used and scales them to meet present and anticipated demand, avoiding shortages that affect availability.', 1, 406),
  ('A.8.7', 'Protection against malware', 'Defends systems against viruses and other malicious software with technical safeguards, combined with user awareness so staff recognise and avoid malware threats.', 1, 407),
  ('A.8.8', 'Management of technical vulnerabilities', 'Collects information on technical weaknesses in the systems in use, assesses how exposed the organisation is to them and takes suitable action such as patching or mitigation.', 1, 408),
  ('A.8.9', 'Configuration management', 'Defines secure baseline settings for hardware, software, services and networks, documents and applies them, and keeps them under monitoring and periodic review.', 1, 409),
  ('A.8.10', 'Information deletion', 'Removes information from systems, devices and other storage once it is no longer needed, reducing the risk of unnecessary exposure.', 1, 410),
  ('A.8.11', 'Data masking', 'Hides or obscures sensitive data, for example through pseudonymisation or anonymisation, as required by access control and related policies, business needs and applicable law.', 1, 411),
  ('A.8.12', 'Data leakage prevention', 'Uses measures to detect and stop sensitive information from leaving the organisation without authorisation via systems, networks or other devices that handle it.', 1, 412),
  ('A.8.13', 'Information backup', 'Keeps backups of information, software and systems in line with the backup policy and tests them regularly to confirm they can be restored.', 1, 413),
  ('A.8.14', 'Redundancy of information processing facilities', 'Builds enough duplicate capacity into information processing facilities that services stay available when a component fails, in line with availability needs.', 1, 414),
  ('A.8.15', 'Logging', 'Records user activity, exceptions, faults and other relevant events in logs, which are kept, safeguarded against tampering and reviewed.', 1, 415),
  ('A.8.16', 'Monitoring activities', 'Watches networks, systems and applications for unusual behaviour and acts on what is found to assess whether a security incident may be occurring.', 1, 416),
  ('A.8.17', 'Clock synchronization', 'Aligns the system clocks of the organisation''s information processing systems with approved reference time sources, so that logs and events can be correlated reliably.', 1, 417),
  ('A.8.18', 'Use of privileged utility programs', 'Strictly limits and controls the use of utility programs that are able to bypass system or application security controls.', 1, 418),
  ('A.8.19', 'Installation of software on operational systems', 'Controls how software is installed on live systems through defined procedures and measures, preventing unauthorised or insecure installations.', 1, 419),
  ('A.8.20', 'Networks security', 'Protects networks and network devices through secure configuration, management and control, so that information in connected systems and applications is safeguarded.', 1, 420),
  ('A.8.21', 'Security of network services', 'Determines the security features, service levels and requirements for network services, whether in-house or outsourced, puts them in place and monitors them.', 1, 421),
  ('A.8.22', 'Segregation of networks', 'Divides networks into separate segments for different groups of services, users and systems to limit the spread of attacks and unauthorised access.', 1, 422),
  ('A.8.23', 'Web filtering', 'Controls which external websites can be reached, for example by blocking known malicious sites, to lower the risk of exposure to harmful content.', 1, 423),
  ('A.8.24', 'Use of cryptography', 'Establishes and applies rules on how encryption and other cryptographic techniques are used effectively, including how cryptographic keys are managed.', 1, 424),
  ('A.8.25', 'Secure development life cycle', 'Sets and follows rules that build security into the whole process of developing software and systems.', 1, 425),
  ('A.8.26', 'Application security requirements', 'Determines, documents and approves the security requirements an application needs to meet, both when it is built in-house and when it is bought.', 1, 426),
  ('A.8.27', 'Secure system architecture and engineering principles', 'Defines and documents principles for designing and building secure systems, keeps them up to date and applies them in all system development work.', 1, 427),
  ('A.8.28', 'Secure coding', 'Developers follow secure coding practices when writing software, reducing the likelihood of security flaws in the code.', 1, 428),
  ('A.8.29', 'Security testing in development and acceptance', 'Defines security testing activities and carries them out as part of development and before systems are accepted into use.', 1, 429),
  ('A.8.30', 'Outsourced development', 'When system development is outsourced, the organisation steers the supplier''s work and monitors and reviews it to make sure its security needs are met.', 1, 430),
  ('A.8.31', 'Separation of development, test and production environments', 'Keeps development, test and live environments apart and protects each of them, so that work in one cannot compromise another.', 1, 431),
  ('A.8.32', 'Change management', 'Applies a controlled change management process to changes in information systems and processing facilities, so that changes are assessed, approved and tracked.', 1, 432),
  ('A.8.33', 'Test information', 'Chooses data used for testing carefully and protects and manages it, particularly where it is derived from real or sensitive information.', 1, 433),
  ('A.8.34', 'Protection of information systems during audit testing', 'Plans audits and other assurance tests on live systems and agrees them in advance between the testers and responsible management, minimising disruption to operations.', 1, 434)
) AS v(code, name, description, level, sort_order)
WHERE c.source = 'iso27002_2022'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.description, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.description, v.level::int, v.sort_order::int);

-- iso_27017_2015: 10 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    name_de = v.name_de,
    description = v.description,
    description_de = v.description_de,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('CLD.6.3.1', 'Shared roles and responsibilities within cloud computing environment', 'Geteilte Rollen und Verantwortlichkeiten in der Cloud', 'Customer and cloud provider settle together which security tasks each side owns, and write that division of responsibility down.', 'Kunde und Cloud-Anbieter legen gemeinsam fest, welche Sicherheitsaufgaben bei welcher Seite liegen, und halten diese Aufteilung schriftlich fest.', 1, 110),
  ('CLD.8.1.5', 'Removal of cloud service customer assets', 'Entfernung von Cloud-Kunden-Assets', 'When the service ends, everything the customer has placed with the provider is taken out of the provider''s environment and handed back without delay.', 'Endet der Dienst, wird alles, was der Kunde beim Anbieter hinterlegt hat, ohne Verzögerung aus dessen Umgebung entfernt und zurückgegeben.', 1, 120),
  ('CLD.9.5.1', 'Segregation in virtual computing environments', 'Trennung in virtuellen Rechenumgebungen', 'Isolates each customer''s virtual environment so that other tenants and unauthorised people cannot reach into it.', 'Isoliert die virtuelle Umgebung jedes Kunden, sodass andere Mandanten und unbefugte Personen keinen Zugriff darauf haben.', 1, 130),
  ('CLD.9.5.2', 'Virtual machine hardening', 'Härtung virtueller Maschinen', 'Virtual machines running in the cloud get a secure baseline configuration whose strictness matches what the business requires of them.', 'Virtuelle Maschinen in der Cloud erhalten eine sichere Grundkonfiguration, deren Strenge dem entspricht, was das Geschäft von ihnen verlangt.', 1, 140),
  ('CLD.12.1.5', 'Administrator''s operational security', 'Operative Sicherheit für Administratoren', 'Administrative work in the cloud environment follows written procedures, and its execution is watched so that errors or misuse are noticed.', 'Administrative Tätigkeiten in der Cloud-Umgebung folgen schriftlichen Verfahren, und ihre Ausführung wird beobachtet, damit Fehler oder Missbrauch auffallen.', 1, 150),
  ('CLD.12.4.5', 'Monitoring of cloud services', 'Überwachung von Cloud-Diensten', 'The customer is given the means to observe agreed aspects of how the cloud services it relies on are operating.', 'Der Kunde erhält die Mittel, vereinbarte Aspekte des Betriebs der von ihm genutzten Cloud-Dienste zu beobachten.', 1, 160),
  ('CLD.13.1.4', 'Alignment of security management for virtual and physical networks', 'Abstimmung Sicherheitsmanagement virtueller und physischer Netzwerke', 'Whenever virtual networks are set up, their configuration is checked against the physical network so both follow the provider''s network security policy consistently.', 'Bei jeder Einrichtung virtueller Netze wird deren Konfiguration mit dem physischen Netz abgeglichen, damit beide die Netzsicherheitsrichtlinie des Anbieters einheitlich umsetzen.', 1, 170),
  ('6.1.1-CLD', 'Information security roles in cloud', 'IS-Rollen in der Cloud', 'Roles reflect how responsibilities are split between cloud customer and cloud provider, and a responsibility matrix documents that split.', 'Rollen müssen die Cloud-Kunden/Provider-Trennung widerspiegeln; eine Verantwortungsmatrix ist zu dokumentieren.', 1, 220),
  ('8.1.1-CLD', 'Inventory of cloud assets', 'Inventar von Cloud-Assets', 'The cloud customer keeps an inventory of the cloud services it uses and of the assets it stores in them.', 'Der Cloud-Kunde muss ein Inventar genutzter Cloud-Dienste und der dort gespeicherten Assets pflegen.', 1, 230),
  ('12.4.1-CLD', 'Event logging in the cloud', 'Ereignisprotokollierung in der Cloud', 'The cloud customer configures logging to fit its internal monitoring, and the cloud provider makes audit logs available.', 'Der Cloud-Kunde muss Logging im Einklang mit internem Monitoring konfigurieren; der Provider muss Audit-Logs bereitstellen.', 1, 290)
) AS v(code, name, name_de, description, description_de, level, sort_order)
WHERE c.source = 'iso_27017_2015'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.name_de, v.description, v.description_de, v.level::int, v.sort_order::int);

-- iso_27018_2019: 34 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    name_de = v.name_de,
    description = v.description,
    description_de = v.description_de,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('A.1.1', 'Obligation to co-operate regarding PII principals'' rights', 'Mitwirkungspflicht bei Rechten der Betroffenen', 'The cloud provider equips its customers with the functions they need to honour the rights that individuals hold over their personal data.', 'Der Cloud-Anbieter stellt seinen Kunden die Funktionen bereit, die sie zur Wahrung der Rechte benötigen, die Personen an ihren personenbezogenen Daten zustehen.', 1, 110),
  ('A.2', 'Purpose Legitimacy and Specification', 'Zweckbindung und Zweckangabe', 'Theme covering purpose binding: the cloud processor handles personal data only for the purposes its customer has set.', 'Themenbereich Zweckbindung: Der Cloud-Auftragsverarbeiter verarbeitet personenbezogene Daten nur zu den Zwecken, die sein Kunde vorgegeben hat.', 0, 200),
  ('A.2.1', 'Public cloud PII processor''s purpose', 'Zweck des öffentlichen Cloud-PII-Verarbeiters', 'Personal data entrusted under contract is used only as the cloud customer instructs, never for goals the provider sets on its own.', 'Vertraglich anvertraute personenbezogene Daten werden nur nach Weisung des Cloud-Kunden genutzt, nie für Ziele, die der Anbieter selbst festlegt.', 1, 210),
  ('A.2.2', 'Public cloud PII processor''s commercial use', 'Kommerzielle Nutzung verboten', 'The provider does not exploit customer personal data for its own marketing or advertising unless the customer has expressly agreed.', 'Der Anbieter verwertet personenbezogene Kundendaten nicht für eigenes Marketing oder eigene Werbung, sofern der Kunde dem nicht ausdrücklich zugestimmt hat.', 1, 220),
  ('A.3', 'Collection Limitation', 'Erhebungsbegrenzung', 'Theme covering collection limitation: only the personal data actually needed for the service is gathered.', 'Themenbereich Erhebungsbegrenzung: Es werden nur die personenbezogenen Daten erhoben, die für den Dienst tatsächlich benötigt werden.', 0, 300),
  ('A.4', 'Data Minimization', 'Datenminimierung', 'Theme covering data minimisation: technical and organisational measures keep the volume of personal data held as small as possible.', 'Themenbereich Datenminimierung: Technische und organisatorische Maßnahmen halten den Bestand an personenbezogenen Daten so klein wie möglich.', 0, 400),
  ('A.4.1', 'Secure erasure of temporary files', 'Sichere Löschung temporärer Dateien', 'Working and temporary files that contain personal data are wiped or destroyed by a fixed deadline so they do not accumulate in the cloud environment.', 'Arbeits- und temporäre Dateien mit personenbezogenen Daten werden bis zu einer festen Frist gelöscht oder vernichtet, damit sie sich in der Cloud-Umgebung nicht ansammeln.', 1, 410),
  ('A.5', 'Use, Retention and Disclosure Limitation', 'Verwendungs-, Aufbewahrungs- und Offenlegungsbegrenzung', 'Theme covering limits on use, retention and disclosure: personal data stays within what the contract with the customer covers.', 'Themenbereich Grenzen für Nutzung, Aufbewahrung und Weitergabe: Personenbezogene Daten bleiben im Rahmen dessen, was der Vertrag mit dem Kunden abdeckt.', 0, 500),
  ('A.5.1', 'PII disclosure notification', 'Benachrichtigung bei PII-Offenlegung', 'If a law-enforcement body legally compels disclosure of customer personal data, the provider tells the customer, except where the law forbids doing so.', 'Verlangt eine Strafverfolgungsbehörde rechtsverbindlich die Herausgabe personenbezogener Kundendaten, informiert der Anbieter den Kunden, es sei denn, das Gesetz untersagt dies.', 1, 510),
  ('A.5.2', 'Recording of PII disclosures', 'Dokumentation von PII-Offenlegungen', 'The provider logs every handover of personal data to a third party, capturing the data concerned, the recipient and the date.', 'Der Anbieter protokolliert jede Übergabe personenbezogener Daten an Dritte und erfasst dabei die betroffenen Daten, den Empfänger und das Datum.', 1, 520),
  ('A.6', 'Accuracy and Quality', 'Richtigkeit und Qualität', 'Theme covering data quality: personal data held in the service is kept correct and current.', 'Themenbereich Datenqualität: Die im Dienst gespeicherten personenbezogenen Daten werden richtig und aktuell gehalten.', 0, 600),
  ('A.7', 'Openness, Transparency and Notice', 'Offenheit, Transparenz und Benachrichtigung', 'Theme covering transparency: customers can see how and by whom their personal data is processed.', 'Themenbereich Transparenz: Kunden können nachvollziehen, wie und von wem ihre personenbezogenen Daten verarbeitet werden.', 0, 700),
  ('A.7.1', 'Disclosure of sub-contracted PII processing', 'Offenlegung von Unterauftragsverarbeitern', 'Customers learn which subcontractors would process their personal data before those subcontractors start doing so.', 'Kunden erfahren, welche Unterauftragnehmer ihre personenbezogenen Daten verarbeiten würden, bevor diese damit beginnen.', 1, 710),
  ('A.8', 'Individual Participation and Access', 'Recht der Betroffenen auf Zugang', 'Theme covering individual participation: data subjects can reach and review the personal data held about them.', 'Themenbereich Mitwirkung der Betroffenen: Personen können die über sie gespeicherten Daten einsehen und prüfen.', 0, 800),
  ('A.9', 'Accountability', 'Rechenschaftspflicht', 'Theme covering accountability: the provider can show who is responsible for each part of the processing and how it is controlled.', 'Themenbereich Rechenschaft: Der Anbieter kann zeigen, wer für welchen Teil der Verarbeitung verantwortlich ist und wie dieser gesteuert wird.', 0, 900),
  ('A.9.1', 'Notification of PII breach', 'Meldung von PII-Verletzungen', 'A breach affecting customer personal data is reported to the customer within a timeframe agreed in advance.', 'Eine Verletzung, die personenbezogene Kundendaten betrifft, wird dem Kunden innerhalb einer vorab vereinbarten Frist gemeldet.', 1, 910),
  ('A.9.2', 'Retention period for administrative security policies', 'Aufbewahrung administrativer Sicherheitsrichtlinien', 'Administrative security policies for personal data processing are reviewed regularly, and superseded versions are kept for a set period.', 'Administrative Sicherheitsrichtlinien zur Verarbeitung personenbezogener Daten werden regelmäßig überprüft; abgelöste Fassungen werden für einen festgelegten Zeitraum aufbewahrt.', 1, 920),
  ('A.9.3', 'PII return, transfer and disposal', 'Rückgabe, Transfer und Entsorgung von PII', 'When the contract ends, the provider gives back, hands over or securely destroys the customer''s personal data, following the customer''s instructions.', 'Endet der Vertrag, gibt der Anbieter die personenbezogenen Daten des Kunden zurück, übergibt sie weiter oder vernichtet sie sicher, jeweils nach Weisung des Kunden.', 1, 930),
  ('A.10', 'Information Security', 'Informationssicherheit', 'Theme covering security safeguards: personal data in the cloud is protected by controls suited to the risk.', 'Themenbereich Sicherheitsvorkehrungen: Personenbezogene Daten in der Cloud werden durch risikogerechte Maßnahmen geschützt.', 0, 1000),
  ('A.10.1', 'Confidentiality / non-disclosure agreements', 'Vertraulichkeits-/Geheimhaltungsvereinbarungen', 'Provider staff who can reach personal data are bound by a signed confidentiality or non-disclosure agreement.', 'Mitarbeitende des Anbieters, die Zugriff auf personenbezogene Daten haben, sind durch eine unterzeichnete Vertraulichkeits- oder Geheimhaltungsvereinbarung gebunden.', 1, 1010),
  ('A.10.2', 'Restriction of creation of hardcopy material', 'Beschränkung der Erstellung von Hardcopy-Material', 'Printouts and other paper copies containing personal data are produced only where there is a real need.', 'Ausdrucke und andere Papierkopien mit personenbezogenen Daten werden nur erstellt, wenn dafür ein echter Bedarf besteht.', 1, 1020),
  ('A.10.3', 'Control and logging of data restoration', 'Kontrolle und Protokollierung der Datenwiederherstellung', 'Restoring data from backups follows a defined procedure, and each restoration attempt is logged.', 'Die Wiederherstellung von Daten aus Sicherungen folgt einem festgelegten Verfahren, und jeder Wiederherstellungsvorgang wird protokolliert.', 1, 1030),
  ('A.10.4', 'Protecting data on storage media leaving the premises', 'Schutz von Daten auf Speichermedien, die das Gelände verlassen', 'Personal data leaving the site on portable physical media, or sent across networks, is protected with encryption.', 'Personenbezogene Daten, die auf tragbaren physischen Datenträgern das Gelände verlassen oder über Netze versendet werden, sind durch Verschlüsselung geschützt.', 1, 1040),
  ('A.10.5', 'Use of unencrypted portable storage media and devices', 'Nutzung unverschlüsselter tragbarer Speichermedien', 'Portable storage media and devices without encryption are not used to move personal data unless an explicit approval exists.', 'Unverschlüsselte tragbare Speichermedien und Geräte werden ohne ausdrückliche Freigabe nicht zum Transport personenbezogener Daten genutzt.', 1, 1050),
  ('A.10.6', 'Encryption of PII in transit', 'Verschlüsselung von PII bei Übertragung', 'Personal data sent over public networks is encrypted with recognised, industry-standard algorithms.', 'Personenbezogene Daten, die über öffentliche Netze gesendet werden, werden mit anerkannten Industriestandard-Algorithmen verschlüsselt.', 1, 1060),
  ('A.10.7', 'Secure disposal of hardcopy materials', 'Sichere Entsorgung von Hardcopy-Material', 'Paper records holding personal data are destroyed securely once they are no longer required.', 'Papierunterlagen mit personenbezogenen Daten werden sicher vernichtet, sobald sie nicht mehr benötigt werden.', 1, 1070),
  ('A.10.8', 'Unique use of user IDs', 'Eindeutige Verwendung von User-IDs', 'Each user ID belongs to one named person, so that actions can be traced; shared accounts are avoided.', 'Jede Benutzerkennung gehört genau einer benannten Person, damit Aktionen nachvollziehbar bleiben; gemeinsam genutzte Konten werden vermieden.', 1, 1080),
  ('A.10.9', 'Records of authorized users', 'Aufzeichnungen autorisierter Benutzer', 'The provider keeps an up-to-date list of the users who are authorised to access personal data.', 'Der Anbieter führt eine aktuelle Liste der Benutzer, die zum Zugriff auf personenbezogene Daten berechtigt sind.', 1, 1090),
  ('A.10.10', 'User ID management', 'User-ID-Management', 'User IDs that are no longer required are promptly disabled or deleted.', 'Nicht mehr benötigte Benutzerkennungen werden zeitnah gesperrt oder gelöscht.', 1, 1100),
  ('A.10.11', 'Contract measures', 'Vertragsmaßnahmen', 'The contract between cloud provider and customer states the minimum technical and organisational safeguards the provider puts in place.', 'Der Vertrag zwischen Cloud-Anbieter und Kunde nennt die technischen und organisatorischen Mindestschutzmaßnahmen, die der Anbieter umsetzt.', 1, 1110),
  ('A.10.12', 'Sub-contracted PII processing', 'PII-Verarbeitung durch Unterauftragsverarbeiter', 'Subcontracts for processing personal data pass on the same obligations the provider accepted in its contract with the customer.', 'Unteraufträge zur Verarbeitung personenbezogener Daten geben dieselben Pflichten weiter, die der Anbieter im Vertrag mit dem Kunden übernommen hat.', 1, 1120),
  ('A.10.13', 'Access to data on pre-used data storage space', 'Zugang zu Daten auf wiederverwendetem Speicher', 'Storage that is handed to a new tenant is cleared first, so no leftover personal data of a previous tenant can be read.', 'Speicher, der einem neuen Mandanten zugeteilt wird, wird zuvor bereinigt, sodass keine Restdaten eines früheren Mandanten lesbar sind.', 1, 1130),
  ('A.11.1', 'Geographical location of PII', 'Geografischer Standort von PII', 'The provider states and documents the countries where customer personal data may be stored, so customers know its possible locations.', 'Der Anbieter benennt und dokumentiert die Länder, in denen personenbezogene Kundendaten gespeichert werden dürfen, damit Kunden die möglichen Standorte kennen.', 1, 1210),
  ('A.11.2', 'Intended destination of PII', 'Beabsichtigtes Ziel von PII', 'Personal data sent to a third country is handled in line with the data-transfer rules that apply to that transfer.', 'In ein Drittland übermittelte personenbezogene Daten werden im Einklang mit den für diese Übermittlung geltenden Transferregeln behandelt.', 1, 1220)
) AS v(code, name, name_de, description, description_de, level, sort_order)
WHERE c.source = 'iso_27018_2019'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.name_de, v.description, v.description_de, v.level::int, v.sort_order::int);

-- iso_27019_2017: 16 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    name_de = v.name_de,
    description = v.description,
    description_de = v.description_de,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('ENR.6.1.6', 'Identification of risks related to external parties', 'Identifikation von Risiken durch Dritte (PCS)', 'Looks at what can go wrong when outside parties get access to process control systems, and manages those risks before and during such access.', 'Betrachtet, was schiefgehen kann, wenn externe Parteien Zugang zu Prozessleitsystemen erhalten, und steuert diese Risiken vor und während eines solchen Zugangs.', 1, 110),
  ('ENR.6.1.7', 'Identification of risks related to non-utility users', 'Identifikation von Risiken durch Nicht-EVU-Nutzer', 'Assesses the risks posed by people who use utility systems without being the utility''s own employees, and decides how each risk is treated.', 'Bewertet die Risiken durch Personen, die Systeme des Versorgers nutzen, ohne bei ihm selbst angestellt zu sein, und entscheidet über die Behandlung jedes Risikos.', 1, 120),
  ('ENR.7.1.4', 'Equipment in non-controlled areas', 'Betriebsmittel in nicht überwachten Bereichen', 'Equipment spread across remote, unattended sites such as substations and field devices receives protection tailored to the lack of on-site supervision.', 'Betriebsmittel an entfernten, unbesetzten Standorten wie Umspannwerken und Feldgeräten erhalten einen Schutz, der auf die fehlende Aufsicht vor Ort zugeschnitten ist.', 1, 130),
  ('ENR.7.2.4', 'Securing communication networks', 'Sicherung von Kommunikationsnetzen', 'Networks that carry process control traffic, such as SCADA and telecontrol links based on IEC 60870/61850, are given dedicated security measures.', 'Netze, die Prozessleit-Verkehr transportieren, etwa SCADA- und Fernwirkverbindungen auf Basis von IEC 60870/61850, erhalten eigene Sicherheitsmaßnahmen.', 1, 140),
  ('ENR.10.1.1', 'Cryptographic controls in process control', 'Kryptographische Maßnahmen in der Prozessleittechnik', 'Encryption and other cryptographic measures for process control are chosen so they respect real-time behaviour, system performance and the limits of legacy protocols.', 'Verschlüsselung und andere kryptographische Maßnahmen für die Prozessleittechnik werden so gewählt, dass sie Echtzeitverhalten, Systemleistung und die Grenzen älterer Protokolle berücksichtigen.', 1, 150),
  ('ENR.11.2.4', 'Maintenance of equipment in geographically distributed areas', 'Wartung verteilter Betriebsmittel', 'Maintenance visits to process control equipment at remote or widely spread sites include checks of the equipment''s security state.', 'Wartungseinsätze an Prozessleit-Geräten an entfernten oder weit verteilten Standorten umfassen auch eine Prüfung des Sicherheitszustands der Geräte.', 1, 160),
  ('ENR.12.1.5', 'Recovery procedures for process control', 'Wiederherstellungsverfahren für Prozessleittechnik', 'Recovery plans for process control are built so that grid operation and protective relaying keep working, or come back, during restoration.', 'Wiederherstellungspläne für die Prozessleittechnik sind so angelegt, dass Netzbetrieb und Schutztechnik während der Wiederherstellung weiterlaufen oder schnell zurückkehren.', 1, 170),
  ('ENR.12.6.3', 'Software installation in process control systems', 'Software-Installation in Prozessleitsystemen', 'New or updated software is put onto process control systems only within change windows that the vendor has validated.', 'Neue oder aktualisierte Software wird auf Prozessleitsystemen nur innerhalb von Änderungsfenstern eingespielt, die der Hersteller validiert hat.', 1, 180),
  ('ENR.13.2.5', 'Security of communications between control centres', 'Sicherheit der Leitstellen-Kommunikation', 'Links between control centres, for example between grid operators, are protected using means such as mutual TLS, IPsec or dedicated lines.', 'Verbindungen zwischen Leitstellen, etwa zwischen Netzbetreibern, werden mit Mitteln wie gegenseitigem TLS, IPsec oder dedizierten Leitungen geschützt.', 1, 190),
  ('ENR.16.1.3', 'Reporting of weak points in process control', 'Meldung von Schwachstellen in Prozessleittechnik', 'Sets up a reporting path for weaknesses found in process control systems, including onward reporting to bodies such as CERT-Bund or E-ISAC.', 'Richtet einen Meldeweg für Schwachstellen in Prozessleitsystemen ein, einschließlich der Weitermeldung an Stellen wie CERT-Bund oder E-ISAC.', 1, 200),
  ('ENR.17.2.2', 'Continuity of process control', 'Kontinuität der Prozessleittechnik', 'Continuity planning keeps the essential process control functions available during a crisis, including the ability to restart the grid from a black start.', 'Die Kontinuitätsplanung hält die wesentlichen Prozessleitfunktionen in einer Krise verfügbar, einschließlich der Fähigkeit, das Netz per Schwarzstart wieder hochzufahren.', 1, 210),
  ('EUI.A.6.1', 'Roles for OT security', 'Rollen für OT-Sicherheit', 'IT security and OT security are assigned as separate roles that coordinate closely with each other.', 'Eigenständige Rollen für IT-Sicherheit und OT-Sicherheit müssen mit klarer Koordination zugewiesen werden.', 1, 320),
  ('EUI.A.8.1', 'Inventory of OT assets', 'Inventar OT-Assets', 'The OT/PCS asset inventory records vendor, firmware version, network zone and safety classification for each asset.', 'OT/PCS-Asset-Inventar muss Hersteller, Firmware-Version, Netzwerkzone und Sicherheitsklassifizierung umfassen.', 1, 330),
  ('EUI.A.14.2', 'Secure development for OT', 'Sichere Entwicklung für OT', 'Development of OT applications takes safety functions into account and must not cause regressions in protective relaying logic.', 'OT-Anwendungsentwicklung muss Sicherheitsfunktionen berücksichtigen und darf keine Regressionen bei Schutzlogik einführen.', 1, 350),
  ('EUI.A.16.1', 'Incident management for OT', 'Incident-Management für OT', 'OT incident handling assesses the impact on grid stability straight away and covers the notification to the BNetzA.', 'Incident-Handling-Verfahren für OT müssen unmittelbare Bewertung der Netzstabilitäts-Auswirkungen und BNetzA-Meldung einschließen.', 1, 360),
  ('EUI.A.17.1', 'BCM for energy utility', 'BCM für Energieversorgung', 'BCM scenarios cover grid blackout, cascading failures, ransomware on SCADA systems and physical attacks on substations.', 'BCM-Szenarien müssen Netz-Blackout, kaskadierende Ausfälle, Ransomware auf SCADA und physische Angriffe auf Umspannwerke einschließen.', 1, 370)
) AS v(code, name, name_de, description, description_de, level, sort_order)
WHERE c.source = 'iso_27019_2017'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.name_de, v.description, v.description_de, v.level::int, v.sort_order::int);

-- iso_27701_2019: 52 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    name_de = v.name_de,
    description = v.description,
    description_de = v.description_de,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('5.2.1', 'Understanding the organization and its context (PII)', 'Verständnis der Organisation und ihres Kontextes (PII)', 'Clarifies, for each processing context, whether the organisation acts as PII controller, as joint controller or as PII processor, since the applicable privacy obligations depend on that role.', 'Klärt für jeden Verarbeitungskontext, ob die Organisation als Verantwortlicher, gemeinsam Verantwortlicher oder Auftragsverarbeiter handelt, weil sich die geltenden Datenschutzpflichten nach dieser Rolle richten.', 1, 110),
  ('5.2.3', 'Determining the scope of the PIMS', 'Geltungsbereich des PIMS festlegen', 'Sets the boundaries of the privacy management system so that every activity in which the organisation handles personal data is covered.', 'Legt die Grenzen des Datenschutz-Managementsystems so fest, dass jede Tätigkeit, in der die Organisation personenbezogene Daten verarbeitet, erfasst ist.', 1, 130),
  ('5.4.1.2', 'Information security risk assessment (PII)', 'IS-Risikobewertung (PII)', 'Extends the information security risk assessment so that it also weighs the consequences for the privacy of the people whose data is processed, not only for the organisation.', 'Erweitert die Informationssicherheits-Risikobewertung, sodass sie auch die Folgen für die Privatsphäre der betroffenen Personen berücksichtigt und nicht nur die für die Organisation.', 1, 140),
  ('5.4.1.3', 'Information security risk treatment (PII)', 'IS-Risikobehandlung (PII)', 'When treating risks, the organisation considers the privacy controls of Annex A (controller role) or Annex B (processor role), whichever applies to it, alongside the usual security controls.', 'Bei der Risikobehandlung zieht die Organisation neben den üblichen Sicherheitsmaßnahmen die Datenschutzmaßnahmen aus Annex A (Rolle Verantwortlicher) bzw. Annex B (Rolle Auftragsverarbeiter) heran, je nachdem, was zutrifft.', 1, 150),
  ('A.7.2.1', 'Identify and document purpose', 'Zweck identifizieren und dokumentieren', 'Each processing activity has its concrete purposes written down before personal data is handled, so that later use can be checked against them.', 'Für jede Verarbeitungstätigkeit werden die konkreten Zwecke schriftlich festgehalten, bevor personenbezogene Daten verarbeitet werden, damit die spätere Nutzung daran gemessen werden kann.', 1, 210),
  ('A.7.2.2', 'Identify lawful basis', 'Rechtsgrundlage identifizieren', 'Establishes which legal ground justifies each processing activity, records it and makes sure the processing actually stays within that ground.', 'Ermittelt, welche Rechtsgrundlage jede Verarbeitungstätigkeit trägt, hält sie fest und sorgt dafür, dass die Verarbeitung tatsächlich in diesem Rahmen bleibt.', 1, 220),
  ('A.7.2.3', 'Determine when and how consent is to be obtained', 'Festlegen wann und wie Einwilligung einzuholen ist', 'A documented procedure describes in which situations consent is required and how it is to be requested from individuals.', 'Ein dokumentiertes Verfahren beschreibt, in welchen Fällen eine Einwilligung erforderlich ist und auf welchem Weg sie bei den Personen eingeholt wird.', 1, 230),
  ('A.7.2.4', 'Obtain and record consent', 'Einwilligung einholen und dokumentieren', 'If processing relies on consent, the organisation collects that consent from the individuals concerned and keeps evidence that it was given.', 'Stützt sich eine Verarbeitung auf Einwilligung, holt die Organisation diese bei den betroffenen Personen ein und bewahrt einen Nachweis darüber auf.', 1, 240),
  ('A.7.2.5', 'Privacy impact assessment', 'Datenschutz-Folgenabschätzung', 'Checks whether planned processing calls for a privacy or data protection impact assessment (DPIA) and carries one out where it does.', 'Prüft, ob eine geplante Verarbeitung eine Datenschutz-Folgenabschätzung (DPIA) erfordert, und führt sie in diesem Fall durch.', 1, 250),
  ('A.7.2.6', 'Contracts with PII processors', 'Verträge mit PII-Verarbeitern', 'Every processor handling personal data for the organisation works under a written agreement that sets out its obligations.', 'Jeder Auftragsverarbeiter, der personenbezogene Daten für die Organisation verarbeitet, arbeitet auf Grundlage einer schriftlichen Vereinbarung, die seine Pflichten regelt.', 1, 260),
  ('A.7.2.7', 'Joint PII controller', 'Gemeinsame PII-Controller', 'Where several parties decide jointly on processing, they agree openly on who carries which privacy duties and record that split.', 'Entscheiden mehrere Parteien gemeinsam über eine Verarbeitung, vereinbaren sie offen, wer welche Datenschutzpflichten trägt, und halten diese Aufteilung fest.', 1, 270),
  ('A.7.2.8', 'Records related to processing PII', 'Aufzeichnungen zur PII-Verarbeitung', 'The organisation keeps an up-to-date register of its processing activities, comparable to the GDPR Article 30 record (ROPA).', 'Die Organisation führt ein aktuelles Verzeichnis ihrer Verarbeitungstätigkeiten, vergleichbar dem Verzeichnis nach Art. 30 DSGVO (ROPA).', 1, 280),
  ('A.7.3.1', 'Determining and fulfilling obligations to PII principals', 'Pflichten gegenüber Betroffenen festlegen und erfüllen', 'Lists the duties the organisation owes to the people whose data it processes and documents how each of those duties is met in practice.', 'Erfasst die Pflichten der Organisation gegenüber den Personen, deren Daten sie verarbeitet, und dokumentiert, wie jede dieser Pflichten in der Praxis erfüllt wird.', 1, 310),
  ('A.7.3.2', 'Determining information for PII principals', 'Informationen für Betroffene festlegen', 'Decides what individuals need to be told about the processing of their data and makes that content available to them.', 'Legt fest, worüber Personen zur Verarbeitung ihrer Daten zu informieren sind, und stellt ihnen diese Inhalte zur Verfügung.', 1, 320),
  ('A.7.3.3', 'Providing information to PII principals', 'Information an Betroffene erteilen', 'Privacy notices are written in plain language and placed where individuals can easily find and read them.', 'Datenschutzhinweise sind verständlich formuliert und dort platziert, wo Betroffene sie leicht finden und lesen können.', 1, 330),
  ('A.7.3.4', 'Providing mechanism to modify or withdraw consent', 'Mechanismus zur Änderung oder Widerruf der Einwilligung', 'Individuals have a practical way to change the scope of a consent they gave or to revoke it entirely.', 'Betroffene haben eine praktikable Möglichkeit, den Umfang einer erteilten Einwilligung zu ändern oder sie ganz zurückzuziehen.', 1, 340),
  ('A.7.3.5', 'Providing mechanism to object to PII processing', 'Mechanismus zum Widerspruch gegen PII-Verarbeitung', 'Offers individuals a channel through which they can raise an objection against the processing of their personal data.', 'Bietet Betroffenen einen Weg, über den sie gegen die Verarbeitung ihrer personenbezogenen Daten Widerspruch einlegen können.', 1, 350),
  ('A.7.3.6', 'Access, correction and/or erasure', 'Zugang, Berichtigung und/oder Löschung', 'Supports data subject requests (DSR fulfilment) by letting individuals see their data and have it corrected or deleted.', 'Unterstützt Betroffenenanfragen (DSR-Erfüllung), indem Personen Einsicht in ihre Daten erhalten und diese berichtigen oder löschen lassen können.', 1, 360),
  ('A.7.3.7', 'PII controllers'' obligations to inform third parties', 'Informationspflichten gegenüber Dritten', 'When a person changes or withdraws consent or objects, recipients that already received the data are told about it.', 'Ändert eine Person ihre Einwilligung, widerruft sie oder widerspricht sie, werden Empfänger, die die Daten bereits erhalten haben, darüber in Kenntnis gesetzt.', 1, 370),
  ('A.7.3.8', 'Providing copy of PII processed', 'Bereitstellung Kopie der verarbeiteten PII', 'Can hand individuals a copy of the personal data held about them on request (data portability).', 'Kann Betroffenen auf Wunsch eine Kopie der über sie gespeicherten personenbezogenen Daten aushändigen (Datenportabilität).', 1, 380),
  ('A.7.3.9', 'Handling requests', 'Bearbeitung von Anfragen', 'Written policies and procedures describe how requests from individuals are received, handled and answered.', 'Schriftliche Richtlinien und Verfahren beschreiben, wie Anfragen von Betroffenen entgegengenommen, bearbeitet und beantwortet werden.', 1, 390),
  ('A.7.3.10', 'Automated decision making', 'Automatisierte Entscheidungsfindung', 'Identifies decisions that are made purely by automated means and puts in place what is needed to meet the duties attached to them.', 'Erkennt Entscheidungen, die rein automatisiert getroffen werden, und schafft die Voraussetzungen, um die damit verbundenen Pflichten zu erfüllen.', 1, 400),
  ('A.7.4.1', 'Limit collection', 'Erhebung begrenzen', 'Only personal data that is genuinely needed and proportionate for the documented purposes is gathered; anything beyond that is not collected.', 'Erhoben werden nur personenbezogene Daten, die für die dokumentierten Zwecke wirklich erforderlich und angemessen sind; darüber hinaus wird nichts gesammelt.', 1, 410),
  ('A.7.4.2', 'Limit processing', 'Verarbeitung begrenzen', 'Restricts what is done with personal data to the operations the documented purposes actually require.', 'Beschränkt den Umgang mit personenbezogenen Daten auf die Vorgänge, die die dokumentierten Zwecke tatsächlich erfordern.', 1, 420),
  ('A.7.4.3', 'Accuracy and quality', 'Richtigkeit und Qualität', 'Keeps personal data correct, complete and current to the degree the purpose requires, and records how this is achieved.', 'Hält personenbezogene Daten in dem Maß richtig, vollständig und aktuell, wie es der Zweck erfordert, und dokumentiert, wie dies erreicht wird.', 1, 430),
  ('A.7.4.4', 'PII minimization objectives', 'Datenminimierungsziele', 'Sets targets for keeping personal data to a minimum and records which techniques are used to reach them.', 'Setzt Ziele dafür, personenbezogene Daten gering zu halten, und dokumentiert, mit welchen Techniken sie erreicht werden.', 1, 440),
  ('A.7.4.5', 'PII de-identification and deletion at the end of processing', 'De-Identifikation und Löschung am Ende der Verarbeitung', 'Once the purpose of processing has ended, personal data is erased or rendered non-identifying without undue delay.', 'Sobald der Verarbeitungszweck entfallen ist, werden personenbezogene Daten ohne unnötige Verzögerung gelöscht oder so verändert, dass kein Personenbezug mehr besteht.', 1, 450),
  ('A.7.4.6', 'Temporary files', 'Temporäre Dateien', 'Temporary working files that hold personal data are removed or destroyed within a set time limit instead of lingering on systems.', 'Temporäre Arbeitsdateien mit personenbezogenen Daten werden innerhalb einer festgelegten Frist entfernt oder vernichtet, statt auf Systemen liegen zu bleiben.', 1, 460),
  ('A.7.4.7', 'Retention', 'Aufbewahrung', 'Personal data is kept only as long as the processing purposes need it; retention periods are tied to those purposes.', 'Personenbezogene Daten werden nur so lange gespeichert, wie die Verarbeitungszwecke es erfordern; Aufbewahrungsfristen sind an diese Zwecke gekoppelt.', 1, 470),
  ('A.7.4.8', 'Disposal', 'Entsorgung', 'Documented rules and technical means are available for destroying or deleting personal data in a controlled way.', 'Für das kontrollierte Vernichten oder Löschen personenbezogener Daten stehen dokumentierte Regeln und technische Mittel zur Verfügung.', 1, 480),
  ('A.7.4.9', 'PII transmission controls', 'Maßnahmen zur PII-Übertragung', 'Protects personal data while it is being sent so that it arrives at the intended recipient and nowhere else.', 'Schützt personenbezogene Daten während der Übermittlung, damit sie beim vorgesehenen Empfänger ankommen und nirgendwo sonst.', 1, 490),
  ('A.7.5.1', 'Identify basis for PII transfer between jurisdictions', 'Grundlage für PII-Transfer zwischen Jurisdiktionen identifizieren', 'For each cross-border movement of personal data, the legal mechanism that permits the transfer is determined and recorded.', 'Für jede grenzüberschreitende Übermittlung personenbezogener Daten wird der rechtliche Mechanismus ermittelt und festgehalten, der sie erlaubt.', 1, 510),
  ('A.7.5.2', 'Countries and international organizations to which PII can be transferred', 'Länder und internationale Organisationen für PII-Transfer', 'Maintains a documented list of the countries and international bodies that personal data may be sent to.', 'Führt eine dokumentierte Liste der Länder und internationalen Organisationen, an die personenbezogene Daten übermittelt werden dürfen.', 1, 520),
  ('A.7.5.3', 'Records of transfers of PII', 'Aufzeichnungen über PII-Transfers', 'Logs transfers of personal data to and from third parties and works with those parties so later requests from individuals can still be served.', 'Protokolliert Übermittlungen personenbezogener Daten an und von Dritten und stimmt sich mit diesen ab, damit spätere Anfragen von Betroffenen weiterhin bedient werden können.', 1, 530),
  ('A.7.5.4', 'Records of PII disclosure to third parties', 'Aufzeichnungen über PII-Offenlegung an Dritte', 'Keeps a log of each disclosure of personal data to a third party, showing which data went to which recipient and on what date.', 'Führt ein Protokoll jeder Weitergabe personenbezogener Daten an Dritte, aus dem hervorgeht, welche Daten an welchen Empfänger und an welchem Datum gingen.', 1, 540),
  ('A.8.2.1', 'Customer agreement', 'Kundenvereinbarung', 'Processing for a customer takes place only under a written agreement that both sides have committed to.', 'Die Verarbeitung für einen Kunden erfolgt nur auf Grundlage einer schriftlichen Vereinbarung, zu der sich beide Seiten verpflichtet haben.', 1, 610),
  ('A.8.2.2', 'Organization''s purposes', 'Zwecke der Organisation', 'As processor, the organisation uses customer personal data only for what the customer''s documented instructions allow.', 'Als Auftragsverarbeiter nutzt die Organisation personenbezogene Daten des Kunden nur für das, was dessen dokumentierte Weisungen zulassen.', 1, 620),
  ('A.8.2.3', 'Marketing and advertising use', 'Marketing- und Werbenutzung', 'Personal data handled for a customer is not used for the processor''s own marketing or advertising unless consent has been obtained.', 'Für einen Kunden verarbeitete personenbezogene Daten werden ohne eingeholte Einwilligung nicht für eigenes Marketing oder eigene Werbung des Auftragsverarbeiters genutzt.', 1, 630),
  ('A.8.2.4', 'Infringing instruction', 'Rechtswidrige Weisung', 'If the processor believes a customer instruction breaks applicable law, it tells the customer.', 'Hält der Auftragsverarbeiter eine Weisung des Kunden für rechtswidrig, teilt er dies dem Kunden mit.', 1, 640),
  ('A.8.2.5', 'Customer obligations', 'Kundenpflichten', 'Supplies the customer with the information and records it needs to demonstrate and meet its own privacy obligations.', 'Liefert dem Kunden die Informationen und Aufzeichnungen, die er benötigt, um seine eigenen Datenschutzpflichten zu erfüllen und nachzuweisen.', 1, 650),
  ('A.8.3.1', 'Obligations to PII principals', 'Pflichten gegenüber Betroffenen', 'Gives the customer the tools and support needed to answer the rights and requests of the individuals whose data is processed.', 'Stellt dem Kunden die Werkzeuge und Unterstützung bereit, die er braucht, um Rechte und Anfragen der betroffenen Personen zu bedienen.', 1, 710),
  ('A.8.4.1', 'Temporary files', 'Temporäre Dateien', 'On the processor side, temporary files containing customer personal data are cleaned up within a fixed period.', 'Auf Seiten des Auftragsverarbeiters werden temporäre Dateien mit personenbezogenen Kundendaten innerhalb eines festen Zeitraums bereinigt.', 1, 810),
  ('A.8.4.2', 'Return, transfer or disposal of PII', 'Rückgabe, Transfer oder Entsorgung von PII', 'The processor is able to hand back, move to another party or destroy customer personal data in a secure way.', 'Der Auftragsverarbeiter kann personenbezogene Kundendaten sicher zurückgeben, an eine andere Stelle übertragen oder vernichten.', 1, 820),
  ('A.8.4.3', 'PII transmission controls', 'PII-Übertragungsmaßnahmen', 'Applies suitable protection to customer personal data whenever it travels across a communications network.', 'Schützt personenbezogene Kundendaten angemessen, sobald sie über ein Kommunikationsnetz übertragen werden.', 1, 830),
  ('A.8.5.1', 'Basis for PII transfer between jurisdictions', 'Grundlage für PII-Transfer zwischen Jurisdiktionen', 'Lets the customer know promptly on which legal basis customer personal data is moved between jurisdictions.', 'Teilt dem Kunden zeitnah mit, auf welcher Rechtsgrundlage personenbezogene Kundendaten zwischen Rechtsräumen übermittelt werden.', 1, 910),
  ('A.8.5.2', 'Countries and international organizations to which PII can be transferred', 'Länder/Organisationen für PII-Transfer', 'Documents the countries and international organisations to which data processed for the customer might be transferred.', 'Dokumentiert die Länder und internationalen Organisationen, an die im Auftrag des Kunden verarbeitete Daten übermittelt werden könnten.', 1, 920),
  ('A.8.5.3', 'Records of PII disclosure to third parties', 'Aufzeichnungen PII-Offenlegung an Dritte', 'The processor keeps a record whenever customer personal data is passed on to a third party.', 'Der Auftragsverarbeiter hält jede Weitergabe personenbezogener Kundendaten an Dritte schriftlich fest.', 1, 930),
  ('A.8.5.4', 'Notification of PII disclosure requests', 'Meldung PII-Offenlegungsanfragen', 'Informs the customer when an authority or other party issues a legally binding demand to disclose customer personal data.', 'Informiert den Kunden, wenn eine Behörde oder andere Stelle eine rechtsverbindliche Herausgabe personenbezogener Kundendaten verlangt.', 1, 940),
  ('A.8.5.5', 'Legally binding PII disclosures', 'Rechtsverbindliche PII-Offenlegungen', 'Turns down disclosure requests that are not legally binding, consults the customer first, and honours only requests covered by the contract.', 'Weist nicht rechtsverbindliche Herausgabeverlangen zurück, stimmt sich vorher mit dem Kunden ab und kommt nur vertraglich abgedeckten Anfragen nach.', 1, 950),
  ('A.8.5.6', 'Disclosure of subcontractors used to process PII', 'Offenlegung Unterauftragsverarbeiter', 'Tells the customer, before it matters, which subcontractors take part in processing its personal data.', 'Teilt dem Kunden rechtzeitig mit, welche Unterauftragnehmer an der Verarbeitung seiner personenbezogenen Daten beteiligt sind.', 1, 960),
  ('A.8.5.7', 'Engagement of a subcontractor to process PII', 'Beauftragung eines Unterauftragsverarbeiters', 'Subcontractors are brought in to process customer personal data only in the way the customer contract permits.', 'Unterauftragnehmer werden für die Verarbeitung personenbezogener Kundendaten nur so hinzugezogen, wie es der Kundenvertrag erlaubt.', 1, 970),
  ('A.8.5.8', 'Change of subcontractor to process PII', 'Wechsel eines PII-Unterauftragsverarbeiters', 'Gives the customer advance notice when it plans to add a new subcontractor or replace an existing one.', 'Kündigt dem Kunden vorab an, wenn ein neuer Unterauftragnehmer hinzukommen oder ein bestehender ersetzt werden soll.', 1, 980)
) AS v(code, name, name_de, description, description_de, level, sort_order)
WHERE c.source = 'iso_27701_2019'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.name_de, v.description, v.description_de, v.level::int, v.sort_order::int);

-- iso_42001_2023: 60 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    name_de = v.name_de,
    description = v.description,
    description_de = v.description_de,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('4.1', 'Understanding the organization and its context', 'Organisation und Kontext verstehen', 'Works out which internal and external factors bear on the organisation''s use or development of AI and on what its AI management system is meant to achieve.', 'Ermittelt, welche internen und externen Faktoren auf Nutzung oder Entwicklung von KI in der Organisation einwirken und auf das, was ihr KI-Managementsystem erreichen soll.', 1, 110),
  ('4.2', 'Understanding the needs and expectations of interested parties', 'Bedürfnisse interessierter Parteien verstehen', 'Names the stakeholders who are affected by, or have a stake in, the organisation''s AI activities, and what they expect from them.', 'Benennt die Anspruchsgruppen, die von den KI-Aktivitäten der Organisation betroffen sind oder ein Interesse daran haben, und was sie davon erwarten.', 1, 120),
  ('4.3', 'Determining the scope of the AIMS', 'AIMS-Geltungsbereich festlegen', 'Draws the line around which parts of the organisation, AI systems and activities the AI management system covers and which it does not.', 'Legt fest, welche Teile der Organisation, welche KI-Systeme und Tätigkeiten das KI-Managementsystem umfasst und welche nicht.', 1, 130),
  ('4.4', 'AIMS', 'AI-Managementsystem', 'The organisation sets up its AI management system, runs it, keeps it current and keeps making it better over time.', 'Die Organisation richtet ihr KI-Managementsystem ein, betreibt es, hält es aktuell und entwickelt es fortlaufend weiter.', 1, 140),
  ('5.1', 'Leadership and commitment', 'Führung und Verpflichtung', 'Senior leadership visibly backs the AI management system, takes ownership of it and makes sure it is supported in practice.', 'Die oberste Leitung steht sichtbar hinter dem KI-Managementsystem, übernimmt Verantwortung dafür und sorgt dafür, dass es in der Praxis unterstützt wird.', 1, 210),
  ('5.2', 'AI policy', 'KI-Richtlinie', 'A written AI policy sets out the organisation''s stance on AI and is consistent with its overall strategy and values.', 'Eine schriftliche KI-Richtlinie beschreibt die Haltung der Organisation zu KI und steht im Einklang mit ihrer Gesamtstrategie und ihren Werten.', 1, 220),
  ('5.3', 'Roles, responsibilities and authorities', 'Rollen, Verantwortlichkeiten und Befugnisse', 'Gives named people the roles needed to run the AI management system and makes sure those roles are known across the organisation.', 'Überträgt benannten Personen die Rollen, die zum Betrieb des KI-Managementsystems nötig sind, und macht diese Rollen in der Organisation bekannt.', 1, 230),
  ('6.1.2', 'AI risk assessment', 'KI-Risikobewertung', 'A defined method for identifying and rating AI-related risks is set up and then actually used.', 'Eine festgelegte Methode zum Erkennen und Einstufen KI-bezogener Risiken wird eingerichtet und tatsächlich angewendet.', 2, 311),
  ('6.1.3', 'AI risk treatment', 'KI-Risikobehandlung', 'A defined method decides how identified AI risks are handled, and the chosen controls are captured in a Statement of Applicability.', 'Eine festgelegte Methode bestimmt, wie erkannte KI-Risiken behandelt werden; die gewählten Maßnahmen werden in einem Statement of Applicability festgehalten.', 2, 312),
  ('6.1.4', 'AI system impact assessment', 'KI-System-Auswirkungsbewertung', 'Examines what an AI system could mean for the people, groups and wider society it touches, before and while it is used.', 'Untersucht, was ein KI-System für die Menschen, Gruppen und die Gesellschaft bedeuten kann, die es berührt, vor und während seines Einsatzes.', 2, 313),
  ('6.2', 'AI objectives and planning', 'KI-Ziele und Planung', 'Measurable goals for AI are set for the functions and levels where they matter, together with a plan for reaching them.', 'Für die Funktionen und Ebenen, auf die es ankommt, werden messbare KI-Ziele gesetzt, zusammen mit einem Plan zu ihrer Erreichung.', 1, 320),
  ('7.2', 'Competence', 'Kompetenz', 'Identifies the skills people need for their AI-related work and makes sure staff actually have them.', 'Bestimmt die Fähigkeiten, die Mitarbeitende für ihre KI-bezogene Arbeit brauchen, und sorgt dafür, dass sie diese tatsächlich haben.', 1, 410),
  ('7.3', 'Awareness', 'Bewusstsein', 'Staff know the AI policy and understand how their own work contributes to the AI management system.', 'Mitarbeitende kennen die KI-Richtlinie und verstehen, wie ihre eigene Arbeit zum KI-Managementsystem beiträgt.', 1, 420),
  ('8.1', 'Operational planning and control', 'Betriebliche Planung und Steuerung', 'The processes that put the AI management system into practice are planned, carried out and kept under control in day-to-day operation.', 'Die Prozesse, mit denen das KI-Managementsystem umgesetzt wird, werden im Tagesbetrieb geplant, durchgeführt und unter Kontrolle gehalten.', 1, 510),
  ('8.2', 'AI risk assessment (operational)', 'KI-Risikobewertung (operativ)', 'AI risk assessments are repeated on a set schedule and also whenever something important changes.', 'KI-Risikobewertungen werden nach festem Zeitplan wiederholt und zusätzlich immer dann, wenn sich etwas Wesentliches ändert.', 1, 520),
  ('8.3', 'AI risk treatment (operational)', 'KI-Risikobehandlung (operativ)', 'Carries out, in day-to-day operation, the measures that were agreed in the AI risk-treatment plan.', 'Setzt im laufenden Betrieb die Maßnahmen um, die im KI-Risikobehandlungsplan vereinbart wurden.', 1, 530),
  ('8.4', 'AI system impact assessment (operational)', 'KI-System-Auswirkungsbewertung (operativ)', 'Runs the AI system impact assessments in day-to-day operation, as laid down in the planning stage.', 'Führt die Auswirkungsbewertungen für KI-Systeme im laufenden Betrieb durch, so wie in der Planungsphase festgelegt.', 1, 540),
  ('9.1', 'Monitoring, measurement, analysis and evaluation', 'Überwachung, Messung, Analyse, Bewertung', 'Decides which aspects of the AI management system are tracked, how they are measured and how often the results are looked at.', 'Legt fest, welche Aspekte des KI-Managementsystems verfolgt werden, wie sie gemessen werden und wie oft die Ergebnisse ausgewertet werden.', 1, 610),
  ('9.2', 'Internal audit', 'Internes Audit', 'Internal audits of the AI management system take place on a regular schedule.', 'Interne Audits des KI-Managementsystems finden nach einem regelmäßigen Zeitplan statt.', 1, 620),
  ('9.3', 'Management review', 'Managementbewertung', 'Senior leadership regularly steps back to check whether the AI management system is still fit for purpose and working as intended.', 'Die oberste Leitung prüft regelmäßig mit Abstand, ob das KI-Managementsystem noch zweckmäßig ist und wie vorgesehen funktioniert.', 1, 630),
  ('10.1', 'Continual improvement', 'Kontinuierliche Verbesserung', 'Keeps refining the AI management system so that it stays appropriate and becomes more effective over time.', 'Verfeinert das KI-Managementsystem fortlaufend, damit es angemessen bleibt und mit der Zeit wirksamer wird.', 1, 710),
  ('10.2', 'Nonconformity and corrective action', 'Nichtkonformität und Korrekturmaßnahme', 'Where requirements are not met, the organisation deals with the immediate issue and fixes its causes so it does not happen again.', 'Werden Anforderungen nicht erfüllt, kümmert sich die Organisation um das unmittelbare Problem und beseitigt seine Ursachen, damit es nicht erneut auftritt.', 1, 720),
  ('A.2.2', 'AI policy', 'KI-Richtlinie', 'The AI policy is revisited on a recurring basis and also whenever major changes affect it.', 'Die KI-Richtlinie wird wiederkehrend und zusätzlich bei größeren Änderungen, die sie betreffen, erneut betrachtet.', 1, 1010),
  ('A.2.3', 'Alignment with other policies', 'Abstimmung mit anderen Richtlinien', 'Makes sure the AI policy fits together with the organisation''s other policies without contradiction.', 'Stellt sicher, dass die KI-Richtlinie widerspruchsfrei zu den übrigen Richtlinien der Organisation passt.', 1, 1020),
  ('A.2.4', 'Review of the AI policy', 'Überprüfung der KI-Richtlinie', 'A scheduled review cycle checks the AI policy and updates it where needed.', 'Ein geplanter Überprüfungszyklus kontrolliert die KI-Richtlinie und aktualisiert sie bei Bedarf.', 1, 1030),
  ('A.3.2', 'AI roles and responsibilities', 'KI-Rollen und -Verantwortlichkeiten', 'Each AI-related task and decision has an owner, and the responsibilities that come with it are clearly allocated.', 'Jede KI-bezogene Aufgabe und Entscheidung hat einen Verantwortlichen, und die damit verbundenen Zuständigkeiten sind klar verteilt.', 1, 1110),
  ('A.3.3', 'Reporting of concerns', 'Meldung von Bedenken', 'Provides a channel through which people can raise concerns about the organisation''s AI systems or their use.', 'Bietet einen Kanal, über den Personen Bedenken zu den KI-Systemen der Organisation oder deren Einsatz äußern können.', 1, 1120),
  ('A.4.2', 'Resource documentation', 'Ressourcendokumentation', 'Keeps a record of what each AI system relies on, covering data, tools, computing capacity and the people involved.', 'Hält fest, worauf jedes KI-System angewiesen ist, einschließlich Daten, Werkzeugen, Rechenkapazität und beteiligten Personen.', 1, 1210),
  ('A.4.3', 'Data resources', 'Datenressourcen', 'Records the data sets an AI system uses, whether for training, validation, testing or live operation.', 'Erfasst die Datensätze, die ein KI-System nutzt, ob für Training, Validierung, Test oder den laufenden Betrieb.', 1, 1220),
  ('A.4.4', 'Tooling resources', 'Tooling-Ressourcen', 'Lists the tools and software used to build, train, test and run AI systems across their life cycle.', 'Verzeichnet die Werkzeuge und Software, mit denen KI-Systeme über ihren Lebenszyklus gebaut, trainiert, getestet und betrieben werden.', 1, 1230),
  ('A.4.5', 'System and computing resources', 'System- und Rechenressourcen', 'Describes the hardware, infrastructure and compute capacity on which AI systems depend.', 'Beschreibt Hardware, Infrastruktur und Rechenkapazität, von denen KI-Systeme abhängen.', 1, 1240),
  ('A.4.6', 'Human resources', 'Humanressourcen', 'Determines which people and skills each life-cycle stage of an AI system needs and records this.', 'Bestimmt, welche Personen und Kompetenzen jede Lebenszyklusphase eines KI-Systems benötigt, und hält dies fest.', 1, 1250),
  ('A.5.2', 'AI system impact assessment process', 'KI-System-Auswirkungsbewertungs-Prozess', 'Sets out how impact assessments for AI systems are carried out, by whom and when.', 'Legt fest, wie Auswirkungsbewertungen für KI-Systeme durchgeführt werden, durch wen und zu welchem Zeitpunkt.', 1, 1310),
  ('A.5.3', 'Documentation of AI system impact assessments', 'Dokumentation der KI-System-Auswirkungsbewertungen', 'The outcomes of each AI impact assessment are written down and kept so they can be referred to later.', 'Die Ergebnisse jeder KI-Auswirkungsbewertung werden schriftlich festgehalten und aufbewahrt, damit später darauf zurückgegriffen werden kann.', 1, 1320),
  ('A.5.4', 'Assessing AI system impact on individuals', 'Bewertung der Auswirkungen auf Einzelpersonen', 'Considers how an AI system could affect individual people as part of the impact assessment.', 'Berücksichtigt im Rahmen der Auswirkungsbewertung, wie ein KI-System einzelne Menschen betreffen kann.', 1, 1330),
  ('A.5.5', 'Assessing societal impact', 'Bewertung der gesellschaftlichen Auswirkungen', 'Considers how an AI system could affect society at large as part of the impact assessment.', 'Berücksichtigt im Rahmen der Auswirkungsbewertung, wie ein KI-System die Gesellschaft insgesamt beeinflussen kann.', 1, 1340),
  ('A.6.1.2', 'Objectives for responsible development', 'Ziele für verantwortungsvolle Entwicklung', 'States what responsible AI development means for the organisation in the form of concrete goals that guide development work.', 'Beschreibt in Form konkreter Ziele, die die Entwicklungsarbeit leiten, was verantwortungsvolle KI-Entwicklung für die Organisation bedeutet.', 1, 1410),
  ('A.6.1.3', 'Processes for responsible design and development', 'Prozesse für verantwortungsvollen Entwurf und Entwicklung', 'Lays down the steps by which AI systems are designed and built responsibly, so that development follows a repeatable approach.', 'Legt die Schritte fest, nach denen KI-Systeme verantwortungsvoll entworfen und gebaut werden, damit die Entwicklung einem wiederholbaren Vorgehen folgt.', 1, 1420),
  ('A.6.2.2', 'AI system requirements specification', 'KI-System-Anforderungsspezifikation', 'Before building an AI system, its requirements are worked out and captured in writing.', 'Bevor ein KI-System gebaut wird, werden seine Anforderungen erarbeitet und schriftlich erfasst.', 1, 1430),
  ('A.6.2.3', 'Documentation of AI system design and development', 'Dokumentation Entwurf und Entwicklung', 'Design choices and development work on an AI system are recorded so that they can be understood and traced later.', 'Entwurfsentscheidungen und Entwicklungsarbeit an einem KI-System werden festgehalten, damit sie später nachvollzogen werden können.', 1, 1440),
  ('A.6.2.4', 'AI system verification and validation', 'KI-System-Verifikation und -Validierung', 'Checks that an AI system was built as specified and that it does what it is meant to do, using defined test and validation steps.', 'Prüft mit festgelegten Test- und Validierungsschritten, ob ein KI-System wie spezifiziert gebaut wurde und das leistet, was es leisten soll.', 1, 1450),
  ('A.6.2.5', 'AI system deployment', 'KI-System-Bereitstellung', 'Records how and when an AI system is put into service and made available for use.', 'Hält fest, wie und wann ein KI-System in Betrieb genommen und zur Nutzung bereitgestellt wird.', 1, 1460),
  ('A.6.2.6', 'AI system operation and monitoring', 'KI-System-Betrieb und -Überwachung', 'Sets the requirements for running an AI system in production and for watching its behaviour while it is in use.', 'Legt die Anforderungen an den Produktivbetrieb eines KI-Systems und an die Beobachtung seines Verhaltens während der Nutzung fest.', 1, 1470),
  ('A.6.2.7', 'AI system technical documentation', 'KI-System technische Dokumentation', 'Keeps the technical documentation of an AI system complete and current from design through to retirement.', 'Hält die technische Dokumentation eines KI-Systems vom Entwurf bis zur Außerbetriebnahme vollständig und aktuell.', 1, 1480),
  ('A.6.2.8', 'AI system event logging', 'KI-System-Ereignisprotokollierung', 'Determines which events an AI system writes to its logs and makes sure that logging is switched on and working.', 'Bestimmt, welche Ereignisse ein KI-System protokolliert, und sorgt dafür, dass die Protokollierung aktiv ist und funktioniert.', 1, 1490),
  ('A.7.2', 'Data for development and enhancement of AI systems', 'Daten für Entwicklung und Verbesserung', 'Lays down how data is handled when it is used to develop or improve AI systems.', 'Legt fest, wie mit Daten umgegangen wird, die zur Entwicklung oder Verbesserung von KI-Systemen genutzt werden.', 1, 1510),
  ('A.7.3', 'Acquisition of data', 'Datenerfassung', 'Describes where and how the organisation obtains the data used by its AI systems, and keeps that description on record.', 'Beschreibt, woher und auf welchem Weg die Organisation die Daten für ihre KI-Systeme bezieht, und bewahrt diese Beschreibung auf.', 1, 1520),
  ('A.7.4', 'Quality of data for AI systems', 'Datenqualität für KI-Systeme', 'Specifies the quality that data must have before AI systems are trained on it or use it.', 'Bestimmt, welche Qualität Daten haben müssen, bevor KI-Systeme damit trainiert werden oder sie nutzen.', 1, 1530),
  ('A.7.5', 'Data provenance', 'Datenherkunft', 'Tracks where AI data comes from and how it has changed along the way, so its origin can be traced.', 'Verfolgt, woher KI-Daten stammen und wie sie sich unterwegs verändert haben, damit ihr Ursprung nachvollziehbar bleibt.', 1, 1540),
  ('A.7.6', 'Data preparation', 'Datenaufbereitung', 'Records the methods by which data is prepared before AI systems make use of it.', 'Hält die Methoden fest, mit denen Daten aufbereitet werden, bevor KI-Systeme sie verwenden.', 1, 1550),
  ('A.8.2', 'System documentation and information for users', 'Systemdokumentation und Informationen für Nutzer', 'Users of an AI system receive the documentation and information they need to understand and use it properly.', 'Nutzer eines KI-Systems erhalten die Dokumentation und Informationen, die sie brauchen, um es zu verstehen und richtig einzusetzen.', 1, 1610),
  ('A.8.3', 'External reporting', 'Externe Berichterstattung', 'Offers outside parties a route for reporting concerns about the organisation''s AI systems.', 'Bietet externen Parteien einen Weg, Bedenken zu den KI-Systemen der Organisation zu melden.', 1, 1620),
  ('A.8.4', 'Communication of incidents', 'Kommunikation von Vorfällen', 'When something goes wrong with an AI system, the parties who need to know are told about the incident.', 'Geht bei einem KI-System etwas schief, werden die Beteiligten, die davon wissen müssen, über den Vorfall informiert.', 1, 1630),
  ('A.8.5', 'Information for interested parties', 'Informationen für interessierte Parteien', 'Shares relevant information about its AI systems with other stakeholders as appropriate.', 'Teilt relevante Informationen über ihre KI-Systeme in angemessener Weise mit weiteren Anspruchsgruppen.', 1, 1640),
  ('A.9.2', 'Processes for responsible use of AI systems', 'Prozesse für verantwortungsvolle Nutzung', 'Lays down how AI systems are to be used responsibly within the organisation.', 'Legt fest, wie KI-Systeme innerhalb der Organisation verantwortungsvoll einzusetzen sind.', 1, 1710),
  ('A.9.3', 'Objectives for responsible use of AI systems', 'Ziele für verantwortungsvolle Nutzung', 'Sets concrete goals that steer the responsible use of AI systems by the organisation.', 'Setzt konkrete Ziele, die den verantwortungsvollen Einsatz von KI-Systemen durch die Organisation steuern.', 1, 1720),
  ('A.9.4', 'Intended use of the AI system', 'Beabsichtigter Nutzungszweck', 'For each AI system, records what it is meant to be used for, so that use outside that scope can be recognised.', 'Hält für jedes KI-System fest, wofür es eingesetzt werden soll, damit eine Nutzung außerhalb dieses Rahmens erkennbar wird.', 1, 1730),
  ('A.10.2', 'Allocation of responsibilities', 'Zuweisung von Verantwortlichkeiten', 'Splits responsibilities for AI systems clearly between the organisation and the third parties it works with.', 'Verteilt die Verantwortung für KI-Systeme klar zwischen der Organisation und den Dritten, mit denen sie zusammenarbeitet.', 1, 1810),
  ('A.10.3', 'Suppliers', 'Lieferanten', 'Sets the controls that apply to suppliers contributing to any stage of the AI life cycle.', 'Legt die Maßnahmen fest, die für Lieferanten gelten, die zu einer Phase des KI-Lebenszyklus beitragen.', 1, 1820),
  ('A.10.4', 'Customers', 'Kunden', 'Sets the controls that govern how the organisation deals with customers in connection with AI systems.', 'Legt die Maßnahmen fest, die den Umgang der Organisation mit Kunden im Zusammenhang mit KI-Systemen regeln.', 1, 1830)
) AS v(code, name, name_de, description, description_de, level, sort_order)
WHERE c.source = 'iso_42001_2023'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.name_de, v.description, v.description_de, v.level::int, v.sort_order::int);

-- owasp_asvs: 3 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    description = v.description,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('V3.7.1', 'Verify re-authentication before sensitive transactions', 'The application ensures a full, valid login session or requires re-authentication or secondary verification before allowing sensitive transactions or account modifications (L1)', 2, 307),
  ('V7.1.2', 'Verify the application does not log other sensitive data', 'Other data classed as sensitive by local privacy law or the security policy is kept out of the logs (L2)', 2, 704),
  ('V7.2.1', 'Verify that all authentication decisions are logged without sensitive data', 'Every authentication decision is logged with the request metadata needed for security investigations, without storing session tokens or passwords (L2)', 2, 705)
) AS v(code, name, description, level, sort_order)
WHERE c.source = 'owasp_asvs'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.description, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.description, v.level::int, v.sort_order::int);

-- pci_dss_v4: 53 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    name_de = v.name_de,
    description = v.description,
    description_de = v.description_de,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('R1', 'Install and maintain network security controls', 'Netzwerk-Sicherheitsmaßnahmen installieren und pflegen', 'Covers firewalls, security groups and similar network security controls that govern which traffic may pass between trusted and untrusted networks.', 'Umfasst Firewalls, Security Groups und vergleichbare Netzwerk-Sicherheitsmaßnahmen, die regeln, welcher Datenverkehr zwischen vertrauenswürdigen und nicht vertrauenswürdigen Netzen fließen darf.', 0, 100),
  ('1.2', 'NSC configuration standards defined and applied', 'NSC-Konfigurationsstandards', 'The organisation sets out how its network security controls are to be configured, puts those settings in place and keeps them up to date.', 'Die Organisation legt fest, wie ihre Netzwerk-Sicherheitsmaßnahmen zu konfigurieren sind, setzt diese Vorgaben um und hält sie aktuell.', 1, 110),
  ('1.3', 'Network access to/from CDE restricted', 'Netzwerkzugriff von/zu CDE eingeschränkt', 'Inbound and outbound traffic of the cardholder data environment is limited to the connections that are actually needed for business.', 'Ein- und ausgehender Datenverkehr der Karteninhaberdaten-Umgebung wird auf die Verbindungen begrenzt, die geschäftlich tatsächlich benötigt werden.', 1, 120),
  ('1.4', 'Network connections between trusted and untrusted networks controlled', 'Netzwerkverbindungen zwischen vertrauenswürdigen und nicht-vertrauenswürdigen Netzwerken kontrolliert', 'Connections that link internal trusted networks with untrusted ones such as the internet are governed and filtered by defined controls.', 'Verbindungen zwischen internen vertrauenswürdigen Netzen und nicht vertrauenswürdigen Netzen wie dem Internet werden durch festgelegte Maßnahmen gesteuert und gefiltert.', 1, 130),
  ('R2', 'Apply secure configurations to all system components', 'Sichere Konfigurationen für alle Systemkomponenten', 'Every system component receives a hardened configuration that the organisation designs, rolls out and keeps current, replacing insecure vendor defaults.', 'Jede Systemkomponente erhält eine gehärtete Konfiguration, die die Organisation entwirft, ausrollt und aktuell hält, statt unsicherer Herstellervorgaben.', 0, 200),
  ('2.2', 'System components configured according to standards', 'Systemkomponenten gemäß Standards konfiguriert', 'Servers, network devices and other components are set up from hardening baselines and administered in a way that keeps them secure.', 'Server, Netzwerkgeräte und andere Komponenten werden anhand von Härtungsvorgaben eingerichtet und so administriert, dass sie sicher bleiben.', 1, 210),
  ('2.3', 'Wireless environments configured securely', 'Wireless-Umgebungen sicher konfiguriert', 'Wireless networks in or connected to the card data environment are set up with secure settings and administered so they stay that way.', 'Drahtlose Netze in oder mit Anbindung an die Kartendatenumgebung werden sicher eingerichtet und so betrieben, dass dies dauerhaft gilt.', 1, 220),
  ('R3', 'Protect stored account data', 'Schutz gespeicherter Kontodaten', 'Limits how much account data is kept and uses encryption and related techniques to protect whatever account data must be stored.', 'Begrenzt den Umfang aufbewahrter Kontodaten und schützt die Daten, die gespeichert werden müssen, mit Verschlüsselung und verwandten Verfahren.', 0, 300),
  ('3.2', 'Storage of account data minimized', 'Speicherung von Kontodaten minimiert', 'Account data is kept only where and as long as there is a justified need, with retention limits and secure deletion afterwards.', 'Kontodaten werden nur dort und nur so lange aufbewahrt, wie ein begründeter Bedarf besteht; danach greifen Aufbewahrungsgrenzen und sicheres Löschen.', 1, 310),
  ('3.3', 'Sensitive authentication data not stored after authorization', 'Sensible Authentifizierungsdaten nach Autorisierung nicht gespeichert', 'Once a transaction has been authorised, card verification codes, full track data and PINs are no longer retained anywhere.', 'Nach der Autorisierung einer Transaktion werden Kartenprüfnummern, vollständige Magnetstreifendaten und PINs nirgends mehr vorgehalten.', 1, 320),
  ('3.4', 'Access to displays of full PAN restricted', 'Zugriff auf Anzeige der vollständigen PAN beschränkt', 'Only staff with a business need can see the full card number on screen or copy account data; everyone else sees it masked.', 'Nur Personen mit geschäftlichem Bedarf sehen die vollständige Kartennummer am Bildschirm oder dürfen Kontodaten kopieren; alle anderen sehen sie maskiert.', 1, 330),
  ('3.5', 'PAN secured wherever it is stored', 'PAN überall wo gespeichert gesichert', 'Stored card numbers are made unreadable, for example via one-way hashing, truncation, tokenisation or strong encryption.', 'Gespeicherte Kartennummern werden unlesbar gemacht, etwa durch Einweg-Hashing, Kürzung, Tokenisierung oder starke Verschlüsselung.', 1, 340),
  ('3.6', 'Cryptographic keys protected', 'Kryptographische Schlüssel geschützt', 'Keys that encrypt stored account data are guarded against disclosure and misuse, with access limited to the fewest custodians necessary.', 'Schlüssel, mit denen gespeicherte Kontodaten verschlüsselt werden, sind vor Offenlegung und Missbrauch geschützt; Zugriff haben nur so wenige Verwalter wie nötig.', 1, 350),
  ('3.7', 'Where cryptography is used, processes are defined', 'Verfahren bei Einsatz von Kryptographie definiert', 'Documented key management procedures, covering generation, distribution, storage, rotation and retirement, are in place and followed.', 'Dokumentierte Verfahren für das Schlüsselmanagement von der Erzeugung über Verteilung, Speicherung und Wechsel bis zur Ausmusterung sind vorhanden und werden angewendet.', 1, 360),
  ('R4', 'Protect cardholder data with strong cryptography during transmission', 'Schutz Karteninhaberdaten mit starker Kryptographie bei Übertragung', 'Card numbers sent across the internet or other open networks travel only over channels secured by strong cryptography.', 'Kartennummern werden über das Internet oder andere offene Netze nur über Kanäle übertragen, die durch starke Kryptographie abgesichert sind.', 0, 400),
  ('4.2', 'PAN protected with strong cryptography during transmission', 'PAN mit starker Kryptographie bei Übertragung geschützt', 'Each transmission of card numbers over public networks uses trusted keys and certificates and secure protocol versions.', 'Jede Übertragung von Kartennummern über öffentliche Netze nutzt vertrauenswürdige Schlüssel und Zertifikate sowie sichere Protokollversionen.', 1, 410),
  ('R5', 'Protect all systems and networks from malicious software', 'Schutz aller Systeme und Netzwerke vor Schadsoftware', 'Guards systems and networks against viruses and other malware by running and keeping current anti-malware protection where malware is a risk.', 'Schützt Systeme und Netze vor Viren und anderer Schadsoftware, indem überall dort, wo Malware ein Risiko darstellt, aktueller Malware-Schutz läuft.', 0, 500),
  ('5.2', 'Malicious software prevented or detected', 'Schadsoftware verhindert oder erkannt', 'Malware protection is installed across system components, except where a documented evaluation shows a component is not at risk.', 'Malware-Schutz ist auf den Systemkomponenten installiert, es sei denn, eine dokumentierte Bewertung zeigt, dass eine Komponente nicht gefährdet ist.', 1, 510),
  ('5.3', 'Anti-malware mechanisms active and updated', 'Anti-Malware-Mechanismen aktiv und aktualisiert', 'Anti-malware tools stay switched on, receive current updates and are watched so that disabling or failures are noticed.', 'Anti-Malware-Werkzeuge bleiben eingeschaltet, erhalten aktuelle Updates und werden überwacht, damit Abschaltungen oder Ausfälle auffallen.', 1, 520),
  ('R6', 'Develop and maintain secure systems and software', 'Sichere Systeme und Software entwickeln und pflegen', 'Builds security into in-house and custom software and keeps all systems protected by fixing known vulnerabilities through patching.', 'Verankert Sicherheit in selbst entwickelter und individuell angepasster Software und schützt alle Systeme, indem bekannte Schwachstellen durch Patches behoben werden.', 0, 600),
  ('6.2', 'Bespoke and custom software developed securely', 'Bespoke/Custom-Software sicher entwickelt', 'In-house and custom-built software follows a secure development lifecycle, including developer training and code review before release.', 'Eigen- und Individualsoftware wird nach einem sicheren Entwicklungsprozess erstellt, einschließlich Entwicklerschulung und Code-Review vor der Freigabe.', 1, 610),
  ('6.3', 'Security vulnerabilities identified and addressed', 'Sicherheitsschwachstellen identifiziert und behoben', 'The organisation tracks new vulnerabilities, rates their risk and installs the relevant patches and fixes in good time.', 'Die Organisation verfolgt neue Schwachstellen, bewertet ihr Risiko und spielt die passenden Patches und Korrekturen zeitnah ein.', 1, 620),
  ('6.4', 'Public-facing web applications protected', 'Öffentlich zugängliche Webanwendungen geschützt', 'Web applications reachable from the internet are defended against known attack techniques, for example with a web application firewall.', 'Aus dem Internet erreichbare Webanwendungen werden gegen bekannte Angriffstechniken verteidigt, etwa mit einer Web Application Firewall.', 1, 630),
  ('R7', 'Restrict access to system components and cardholder data by business need to know', 'Zugang zu Systemkomponenten und Karteninhaberdaten nach Need-to-Know einschränken', 'Grants access to systems and cardholder data only to those whose job requires it, following need-to-know and least privilege.', 'Gewährt Zugriff auf Systeme und Karteninhaberdaten nur denjenigen, deren Aufgabe ihn erfordert, nach Need-to-Know und minimalen Rechten.', 0, 700),
  ('7.2', 'Access to system components and data appropriately defined and assigned', 'Zugang zu Systemkomponenten und Daten angemessen definiert und zugewiesen', 'Access rights are derived from job roles, approved before being granted and periodically reviewed to remove what is no longer needed.', 'Zugriffsrechte werden aus Rollen abgeleitet, vor der Vergabe genehmigt und regelmäßig überprüft, um nicht mehr benötigte Rechte zu entziehen.', 1, 710),
  ('R8', 'Identify users and authenticate access to system components', 'Benutzer identifizieren und Zugang zu Systemkomponenten authentifizieren', 'Makes sure every user and administrator is uniquely identified and must prove their identity before reaching any system component.', 'Stellt sicher, dass jede Benutzerin, jeder Benutzer und jede administrative Person eindeutig identifiziert ist und sich ausweisen muss, bevor sie eine Systemkomponente erreicht.', 0, 800),
  ('8.2', 'User identification and related accounts strictly managed', 'Benutzeridentifikation und zugehörige Konten streng verwaltet', 'User IDs are unique, not shared, and the accounts behind them are created, changed and removed under tight control.', 'Benutzerkennungen sind eindeutig und werden nicht geteilt; die zugehörigen Konten werden unter strenger Kontrolle angelegt, geändert und entfernt.', 1, 810),
  ('8.3', 'Strong authentication for users and administrators', 'Starke Authentifizierung für Benutzer und Administratoren', 'Login factors such as passwords are set up and handled securely, with rules on complexity, change, lockout and protection of the factors.', 'Anmeldefaktoren wie Passwörter werden sicher eingerichtet und gehandhabt, mit Regeln zu Komplexität, Wechsel, Sperrung und Schutz der Faktoren.', 1, 820),
  ('8.4', 'Multi-factor authentication implemented to secure access', 'MFA zur Sicherung des Zugangs implementiert', 'Access into the cardholder data environment requires more than one authentication factor, for administrators and remote users alike.', 'Zugang zur Karteninhaberdaten-Umgebung erfordert mehr als einen Authentifizierungsfaktor, für Administratoren ebenso wie für Fernzugriffe.', 1, 830),
  ('8.5', 'MFA systems configured to prevent misuse', 'MFA-Systeme zur Missbrauchsverhinderung konfiguriert', 'Multi-factor solutions are set up so they cannot be bypassed or replayed and require all factors to succeed before granting access.', 'Mehrfaktor-Lösungen sind so eingerichtet, dass sie weder umgangen noch wiederholt abgespielt werden können und erst nach Erfolg aller Faktoren Zugang gewähren.', 1, 840),
  ('8.6', 'Use of application/system accounts and associated authentication factors strictly managed', 'Nutzung von Anwendungs-/Systemkonten und zugehörigen Faktoren streng verwaltet', 'Service and system accounts and their credentials are tightly governed, including limits on interactive use and protection of stored passwords.', 'Dienst- und Systemkonten samt ihren Zugangsdaten unterliegen strenger Steuerung, einschließlich Einschränkung der interaktiven Nutzung und Schutz gespeicherter Passwörter.', 1, 850),
  ('R9', 'Restrict physical access to cardholder data', 'Physischen Zugang zu Karteninhaberdaten einschränken', 'Keeps unauthorised people away from cardholder data in physical form and from the premises and equipment that hold it.', 'Hält Unbefugte von Karteninhaberdaten in physischer Form sowie von den Räumlichkeiten und Geräten fern, in denen sie liegen.', 0, 900),
  ('9.2', 'Physical access controls manage entry into facilities and systems', 'Physische Zugangskontrollen für Einrichtungen und Systeme', 'Badges, locks, cameras and similar measures govern who can enter buildings and areas housing card data systems.', 'Ausweise, Schlösser, Kameras und ähnliche Maßnahmen regeln, wer Gebäude und Bereiche mit Kartendatensystemen betreten darf.', 1, 910),
  ('9.4', 'Media with cardholder data secured', 'Medien mit Karteninhaberdaten gesichert', 'Paper and electronic media holding card data are kept in secure places, handed out under control and destroyed safely when no longer needed.', 'Papier- und elektronische Medien mit Kartendaten werden sicher verwahrt, kontrolliert ausgegeben und sicher vernichtet, sobald sie nicht mehr benötigt werden.', 1, 920),
  ('R10', 'Log and monitor all access to system components and cardholder data', 'Alle Zugriffe auf Systemkomponenten und Karteninhaberdaten protokollieren und überwachen', 'Records and watches all access to systems and cardholder data so that misuse can be spotted and incidents investigated afterwards.', 'Zeichnet alle Zugriffe auf Systeme und Karteninhaberdaten auf und überwacht sie, damit Missbrauch erkannt und Vorfälle nachträglich untersucht werden können.', 0, 1000),
  ('10.2', 'Audit logs implemented to support detection of anomalies', 'Audit-Logs zur Erkennung von Anomalien implementiert', 'Logging is enabled for user activity and security events in enough detail to reveal unusual behaviour and support later forensics.', 'Die Protokollierung von Benutzeraktivitäten und Sicherheitsereignissen ist so detailliert aktiviert, dass ungewöhnliches Verhalten sichtbar wird und spätere Forensik möglich ist.', 1, 1010),
  ('10.3', 'Audit logs protected from destruction and unauthorized modification', 'Audit-Logs vor Zerstörung und unbefugter Änderung geschützt', 'Log files are secured so that nobody can delete or alter them without authorisation, for example by restricting access and backing them up.', 'Protokolldateien sind so gesichert, dass niemand sie unbefugt löschen oder verändern kann, etwa durch Zugriffsbeschränkung und Sicherungskopien.', 1, 1020),
  ('10.4', 'Audit logs reviewed to identify anomalies and suspicious activity', 'Audit-Logs zur Erkennung von Anomalien und verdächtigen Aktivitäten überprüft', 'Logs are examined regularly, manually or with automated tools, to find unusual or suspicious events and follow up on them.', 'Protokolle werden regelmäßig manuell oder mit automatisierten Werkzeugen ausgewertet, um ungewöhnliche oder verdächtige Ereignisse zu finden und zu verfolgen.', 1, 1030),
  ('10.6', 'Time-synchronization mechanisms support consistent time settings across all systems', 'Zeitsynchronisations-Mechanismen für konsistente Zeit auf allen Systemen', 'All systems take their time from trusted synchronised sources so that clocks agree and log entries can be correlated.', 'Alle Systeme beziehen ihre Zeit aus vertrauenswürdigen, synchronisierten Quellen, damit die Uhren übereinstimmen und Protokolleinträge sich abgleichen lassen.', 1, 1040),
  ('10.7', 'Failures of critical security control systems detected, reported and responded to promptly', 'Ausfälle kritischer Sicherheits-Controls zeitnah erkannt, gemeldet und behoben', 'When key security systems such as firewalls, logging or anti-malware stop working, this is noticed, escalated and fixed without delay.', 'Fallen zentrale Sicherheitssysteme wie Firewalls, Protokollierung oder Malware-Schutz aus, wird dies bemerkt, eskaliert und unverzüglich behoben.', 1, 1050),
  ('R11', 'Test security of systems and networks regularly', 'Sicherheit von Systemen und Netzwerken regelmäßig testen', 'Checks systems and networks on a recurring basis, through scanning, penetration tests and change detection, to confirm controls still hold.', 'Prüft Systeme und Netze wiederkehrend durch Scans, Penetrationstests und Änderungserkennung, um zu bestätigen, dass die Maßnahmen weiterhin greifen.', 0, 1100),
  ('11.3', 'External and internal vulnerabilities regularly identified, prioritized and addressed', 'Externe und interne Schwachstellen identifiziert, priorisiert und behoben', 'Internal and external vulnerability scans run on a schedule, and the findings are ranked by risk and remediated.', 'Interne und externe Schwachstellenscans laufen planmäßig; die Ergebnisse werden nach Risiko eingestuft und behoben.', 1, 1110),
  ('11.4', 'External and internal penetration testing regularly performed', 'Externe und interne Penetrationstests regelmäßig durchgeführt', 'Testers attempt to break in from inside and outside the network on a recurring basis, and exploitable weaknesses found are corrected.', 'Tester versuchen wiederkehrend, von innerhalb und außerhalb des Netzes einzudringen; ausnutzbare Schwachstellen werden anschließend behoben.', 1, 1120),
  ('11.5', 'Network intrusions and unexpected file changes detected and responded to', 'Netzwerk-Intrusionen und unerwartete Dateiänderungen erkannt und behoben', 'Intrusion detection and file integrity monitoring alert staff to attacks on the network or unexpected changes to critical files, and alerts are acted on.', 'Angriffserkennung und Dateiintegritätsüberwachung warnen bei Angriffen auf das Netz oder unerwarteten Änderungen an kritischen Dateien; auf Warnungen wird reagiert.', 1, 1130),
  ('11.6', 'Unauthorized changes on payment pages detected and responded to', 'Unbefugte Änderungen auf Zahlungsseiten erkannt und behoben', 'Payment pages shown in customers'' browsers are monitored for tampering with their scripts or headers, and any unauthorised change is handled.', 'Zahlungsseiten im Browser der Kundschaft werden auf Manipulationen an Skripten oder Headern überwacht; jede unbefugte Änderung wird bearbeitet.', 1, 1140),
  ('R12', 'Support information security with organizational policies and programs', 'Informationssicherheit durch organisatorische Richtlinien und Programme unterstützen', 'Anchors information security in the organisation through policies, risk management, awareness, supplier oversight and incident readiness.', 'Verankert Informationssicherheit in der Organisation durch Richtlinien, Risikomanagement, Sensibilisierung, Lieferantensteuerung und Bereitschaft für Vorfälle.', 0, 1200),
  ('12.1', 'Comprehensive IS policy known and current', 'Umfassende IS-Richtlinie bekannt und aktuell', 'An overall information security policy exists, is communicated to the people it concerns and is reviewed and updated on a regular basis.', 'Eine übergreifende Informationssicherheitsrichtlinie liegt vor, ist den Betroffenen bekannt gemacht und wird regelmäßig überprüft und aktualisiert.', 1, 1210),
  ('12.3', 'Risks to the cardholder data environment are formally identified, evaluated and managed', 'Risiken für die CDE werden formell identifiziert, bewertet und gemanagt', 'Threats to the card data environment are assessed through documented, targeted risk analyses whose results drive the chosen safeguards.', 'Bedrohungen der Kartendatenumgebung werden mit dokumentierten, gezielten Risikoanalysen bewertet, deren Ergebnisse die gewählten Schutzmaßnahmen bestimmen.', 1, 1220),
  ('12.5', 'PCI DSS scope documented and validated', 'PCI-DSS-Scope dokumentiert und validiert', 'The organisation records which people, processes and systems fall within PCI DSS scope and confirms that boundary at regular intervals.', 'Die Organisation hält fest, welche Personen, Prozesse und Systeme in den PCI-DSS-Geltungsbereich fallen, und bestätigt diese Abgrenzung in regelmäßigen Abständen.', 1, 1230),
  ('12.6', 'Security awareness education is an ongoing activity', 'Security-Awareness-Schulung als laufende Aktivität', 'Staff receive security awareness training when they join and repeatedly afterwards, rather than as a one-off exercise.', 'Beschäftigte erhalten Sicherheitsschulungen beim Eintritt und danach wiederholt, nicht nur als einmalige Maßnahme.', 1, 1240),
  ('12.7', 'Personnel are screened to reduce risks from insider threats', 'Personal überprüft zur Reduktion von Insider-Risiken', 'Candidates for roles with access to card data undergo background checks before hiring, within the limits of local law.', 'Bewerberinnen und Bewerber für Rollen mit Zugriff auf Kartendaten werden vor der Einstellung im Rahmen des geltenden Rechts überprüft.', 1, 1250),
  ('12.8', 'Risk to information assets associated with TPSP relationships is managed', 'Risiken durch TPSP-Beziehungen werden gemanagt', 'Service providers that handle or can affect card data are listed, contractually bound to their security duties and monitored.', 'Dienstleister, die Kartendaten verarbeiten oder beeinflussen können, werden erfasst, vertraglich auf ihre Sicherheitspflichten verpflichtet und überwacht.', 1, 1260),
  ('12.10', 'Suspected and confirmed security incidents that could impact the CDE are responded to immediately', 'Verdachts- und bestätigte Vorfälle mit CDE-Auswirkung werden sofort behandelt', 'An incident response plan is ready and tested, so that suspected or confirmed breaches affecting card data are handled straight away.', 'Ein getesteter Notfallplan für Sicherheitsvorfälle steht bereit, damit vermutete oder bestätigte Vorfälle mit Bezug zu Kartendaten sofort bearbeitet werden.', 1, 1270)
) AS v(code, name, name_de, description, description_de, level, sort_order)
WHERE c.source = 'pci_dss_v4'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.name_de, v.description, v.description_de, v.level::int, v.sort_order::int);

-- swift_cscf_v2024: 38 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    description = v.description,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('1.1', 'SWIFT Environment Protection [Mandatory]', 'Places the local SWIFT infrastructure in a separate secure zone so that a breach of the wider corporate IT or of outside networks cannot spread to it.', 1, 110),
  ('1.2', 'Operating System Privileged Account Control [Mandatory]', 'Keeps the number of operating system administrator accounts small and governs how and when they are handed out and used.', 1, 120),
  ('1.3', 'Virtualisation or Cloud Platform Protection [Mandatory]', 'Secures the virtualisation layer or cloud platform on which SWIFT-related components run, so it does not become a way into them.', 1, 130),
  ('1.4', 'Restriction of Internet Access [Mandatory]', 'Limits internet browsing and other internet connections from operator workstations and from systems inside the secure zone to what is approved and protected.', 1, 140),
  ('1.5', 'Customer Environment Protection [Advisory]', 'Shields the customer''s own connectivity setup, where no local SWIFT software is run, from threats coming from outside networks.', 1, 150),
  ('O2', 'Reduce Attack Surface and Vulnerabilities', 'Groups the hygiene measures, such as patching, hardening, scanning and secure data flows, that shrink the exposure of SWIFT-related components to attack.', 0, 200),
  ('2.1', 'Internal Data Flow Security [Mandatory]', 'Data passed between local SWIFT-related applications is protected so that it cannot be read, altered or spoofed along the way.', 1, 210),
  ('2.2', 'Security Updates [Mandatory]', 'Keeps software on vendor-supported versions and installs required security patches promptly to close known weaknesses.', 1, 220),
  ('2.3', 'System Hardening [Mandatory]', 'Configures SWIFT-related systems securely by removing unnecessary services, ports and accounts and changing insecure default settings.', 1, 230),
  ('2.4A', 'Back Office Data Flow Security [Advisory]', 'Data exchanged between back-office applications and SWIFT-related components is secured against disclosure and manipulation, with both ends verifying each other.', 1, 240),
  ('2.5A', 'External Transmission Data Protection [Advisory]', 'SWIFT-related data that leaves the secure zone over external networks, including backups, is encrypted or otherwise kept confidential.', 1, 250),
  ('2.6', 'Operator Session Confidentiality and Integrity [Mandatory]', 'Interactive sessions of operators connecting to SWIFT-related systems are secured against eavesdropping and manipulation.', 1, 260),
  ('2.7', 'Vulnerability Scanning [Mandatory]', 'Scans SWIFT-related components for known vulnerabilities on a recurring basis and follows up on the results.', 1, 270),
  ('2.8A', 'Outsourced Critical Activity Protection [Advisory]', 'When critical SWIFT-related activities are handed to a third party, the organisation makes sure the provider protects them to a suitable standard.', 1, 280),
  ('2.9', 'Transaction Business Controls [Mandatory]', 'Checks transactions against approved counterparties and normal business patterns so that unusual or fraudulent payments are caught.', 1, 290),
  ('2.10', 'Application Hardening [Mandatory]', 'Configures SWIFT messaging and connectivity applications with secure settings that remove unneeded functions and exposure.', 1, 300),
  ('2.11A', 'RMA Business Controls [Advisory]', 'Uses the Relationship Management Application to permit message traffic only with counterparties that have been checked and approved.', 1, 310),
  ('O3', 'Physically Secure the Environment', 'Groups the measures that keep unauthorised people physically away from SWIFT hardware, the sites hosting it and stored media.', 0, 400),
  ('3.1', 'Physical Security [Mandatory]', 'Keeps unauthorised people away from SWIFT equipment, offices, data centres and storage through physical access measures.', 1, 410),
  ('O4', 'Prevent Compromise of Credentials', 'Groups the measures that make stolen or guessed credentials hard to obtain and of little use, through strong passwords and multi-factor login.', 0, 500),
  ('4.1', 'Password Policy [Mandatory]', 'Sets password rules on length, complexity and lifetime so that passwords hold up against guessing, cracking and similar attacks.', 1, 510),
  ('4.2', 'Multi-Factor Authentication [Mandatory]', 'Requires a second authentication factor so that a single stolen credential is not enough to reach SWIFT-related systems.', 1, 520),
  ('O5', 'Manage Identities and Segregate Privileges', 'Groups the measures that control who holds which operator accounts and rights, so access follows need-to-know, minimal rights and separated duties.', 0, 600),
  ('5.1', 'Logical Access Control [Mandatory]', 'Assigns and reviews account access so that each user has only the rights needed for the job and conflicting duties stay with different people.', 1, 610),
  ('5.2', 'Token Management [Mandatory]', 'Hardware authentication tokens, connected or not, are issued, tracked, used and withdrawn under proper control.', 1, 620),
  ('5.3A', 'Personnel Vetting Process [Advisory]', 'Staff who operate the local SWIFT environment are screened before and during employment, where local law allows, to confirm they can be trusted.', 1, 630),
  ('5.4', 'Physical and Logical Password Storage [Mandatory]', 'Passwords that are written down or kept in files and vaults are stored securely so that they cannot be read by unauthorised people.', 1, 640),
  ('O6', 'Detect Anomalous Activity to Systems or Transaction Records', 'Groups the measures that reveal suspicious behaviour on SWIFT-related systems or tampering with transaction records, such as malware, integrity and log monitoring.', 0, 700),
  ('6.1', 'Malware Protection [Mandatory]', 'Runs anti-malware protection on the local SWIFT infrastructure and acts on what it detects.', 1, 710),
  ('6.2', 'Software Integrity [Mandatory]', 'Checks that the software of SWIFT-related applications is genuine and has not been modified.', 1, 720),
  ('6.3', 'Database Integrity [Mandatory]', 'Verifies that the records held in the database of the SWIFT messaging interface have not been tampered with.', 1, 730),
  ('6.4', 'Logging and Monitoring [Mandatory]', 'Captures security events in logs and watches them so that unusual activity is spotted and handled.', 1, 740),
  ('6.5A', 'Intrusion Detection [Advisory]', 'Uses intrusion detection to spot, and where possible stop, suspicious network traffic entering or moving within the SWIFT environment.', 1, 750),
  ('O7', 'Plan for Incident Response and Information Sharing', 'Groups the measures that prepare the organisation to handle cyber incidents and to share threat information, including planning, training, testing and scenario analysis.', 0, 800),
  ('7.1', 'Cyber Incident Response Planning [Mandatory]', 'Maintains and periodically exercises a cyber incident response plan so that incidents are handled in a planned, repeatable way.', 1, 810),
  ('7.2', 'Security Training and Awareness [Mandatory]', 'Trains staff regularly so that everyone knows and carries out their part in keeping SWIFT-related operations secure.', 1, 820),
  ('7.3A', 'Penetration Testing [Advisory]', 'Commissions penetration tests of the SWIFT environment to check its security setup in practice and uncover weaknesses.', 1, 830),
  ('7.4A', 'Scenario Risk Assessment [Advisory]', 'Works through realistic cyber-attack scenarios to judge the organisation''s exposure and how prepared it is to respond.', 1, 840)
) AS v(code, name, description, level, sort_order)
WHERE c.source = 'swift_cscf_v2024'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.description, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.description, v.level::int, v.sort_order::int);

-- vda_isa_tisax: 69 entries
UPDATE catalog_entry AS ce
SET name = v.name,
    description = v.description,
    level = v.level::int,
    sort_order = v.sort_order::int
FROM catalog AS c, (VALUES
  ('1.1', 'Information Security Policy', 'Management sets out the organisation''s information security direction in a written policy, signs it off and makes sure staff know about it.', 1, 2),
  ('1.1.1', 'IS Policy Documentation', 'The organisation writes down its security policy, has senior leadership approve it, and makes it available to every employee and to external parties who need to know it.', 2, 3),
  ('1.2.1', 'Roles and Responsibilities', 'Each security task has a named owner; the organisation documents who is accountable for what and assigns these duties to specific people or functions.', 2, 5),
  ('1.2.2', 'Segregation of Duties', 'Tasks that would create a conflict of interest are split between different people, so no single person can misuse or accidentally alter assets without detection.', 2, 6),
  ('2.1.1', 'Screening and Background Checks', 'Before hiring, the organisation verifies candidates'' backgrounds to a depth that fits the role and the risks involved, staying within the limits of applicable law.', 2, 11),
  ('2.2', 'During Employment', 'Staff understand what security expects of them in their daily work and act on it throughout their employment.', 1, 12),
  ('2.2.1', 'Information Security Awareness and Training', 'Employees and relevant contractors get security awareness training suited to their role and are kept informed when policies or procedures that affect their work change.', 2, 13),
  ('2.3', 'Termination and Change of Employment', 'When someone leaves or changes role, the organisation takes steps so that the transition does not weaken the protection of its information.', 1, 14),
  ('2.3.1', 'Termination Responsibilities', 'The organisation spells out which security obligations continue after a person leaves or moves to another role, tells them so, and follows up on compliance.', 2, 15),
  ('3.1.1', 'Inventory of Assets', 'The organisation keeps an up-to-date register of its information and of the systems and facilities that process it, so that every asset is known and can be protected.', 2, 18),
  ('3.2', 'Information Classification', 'Information is rated by how valuable, sensitive and critical it is and by the legal demands on it, so that it gets protection matching its importance.', 1, 19),
  ('3.3.1', 'Management of Removable Media', 'Removable media such as USB drives and external disks are handled under documented procedures that follow the protection levels set by the classification scheme.', 2, 22),
  ('4.1', 'Business Requirements of Access Control', 'Who may reach information and the systems that process it is decided by business need and security considerations, and access is limited accordingly.', 1, 24),
  ('4.1.1', 'Access Control Policy', 'The organisation sets down its rules for granting and restricting access in a documented policy, grounded in business and security needs, and revisits it periodically.', 2, 25),
  ('4.2', 'User Access Management', 'Accounts and permissions are handled so that only approved users gain access to systems and services and others are kept out.', 1, 26),
  ('4.2.1', 'User Registration and Deregistration', 'A defined process creates and removes user accounts, providing the basis on which access rights are granted and later withdrawn.', 2, 27),
  ('4.2.2', 'Privileged Access Management', 'Administrator and other elevated rights are granted sparingly, only to those who need them, and their use is tightly supervised.', 2, 28),
  ('4.3', 'System and Application Access Control', 'Users must pass protected authentication steps before they can work with systems and applications.', 1, 29),
  ('4.3.1', 'Secure Log-on Procedures', 'Where the access policy calls for it, systems and applications require a protected sign-in process before granting entry.', 2, 30),
  ('4.3.2', 'Password Management System', 'Systems that manage passwords guide users interactively and enforce strength rules, so weak passwords cannot be set.', 2, 31),
  ('5.1', 'Cryptographic Controls', 'The organisation decides when and how encryption and related techniques are used to keep information confidential, authentic and intact.', 1, 33),
  ('5.1.1', 'Policy on the Use of Cryptographic Controls', 'A documented and applied set of rules states which cryptographic methods protect which information, giving teams consistent guidance on encryption use.', 2, 34),
  ('5.2', 'Key Management', 'Cryptographic keys are governed by rules that cover how they are used, how they are kept safe and how long they remain valid.', 1, 35),
  ('5.2.1', 'Key Management Policy', 'The organisation manages keys from generation through storage, distribution, use and renewal to retirement and destruction, following documented and applied rules.', 2, 36),
  ('6.1.1', 'Physical Security Perimeter', 'Areas holding sensitive or critical information or processing equipment are enclosed by defined physical boundaries such as walls, fences or controlled doors.', 2, 39),
  ('6.1.2', 'Physical Entry Controls', 'Entry to protected areas is controlled, for example by badges, locks or reception checks, so that only approved people can get in.', 2, 40),
  ('6.2.1', 'Equipment Siting and Protection', 'Equipment is placed and shielded so that environmental hazards like fire, water or heat, and chances for unapproved access, are kept low.', 2, 42),
  ('7.1', 'Operational Procedures and Responsibilities', 'IT operations run in a controlled and secure way, with clear responsibilities for the facilities that process information.', 1, 44),
  ('7.1.1', 'Documented Operating Procedures', 'Routine operating tasks are written down as procedures and made accessible to all staff who rely on them.', 2, 45),
  ('7.1.2', 'Change Management', 'Changes to systems, facilities, processes or the organisation that could affect security go through a controlled change process before they are made.', 2, 46),
  ('7.2', 'Protection from Malware', 'Systems and data are defended against viruses, ransomware and other malicious code.', 1, 47),
  ('7.2.1', 'Controls Against Malware', 'The organisation deploys tools to block, detect and recover from malicious software and pairs them with user awareness of how malware spreads.', 2, 48),
  ('7.3', 'Backup', 'Data, software and system images are copied regularly and the copies are checked to confirm they can be restored.', 1, 49),
  ('7.3.1', 'Information Backup', 'Following an agreed backup policy, the organisation backs up data, software and system images on a schedule and runs restore tests to prove the copies work.', 2, 50),
  ('7.4', 'Logging and Monitoring', 'Security-relevant activity is logged so that events can be traced and evidence is available when needed.', 1, 51),
  ('7.4.1', 'Event Logging', 'Logs capture user actions, errors, faults and security events; they are retained and looked at regularly to spot problems.', 2, 52),
  ('7.5', 'Control of Operational Software', 'Software running on production systems is kept under control so that those systems stay intact and trustworthy.', 1, 53),
  ('7.5.1', 'Installation of Software on Operational Systems', 'Installing software on production systems follows defined procedures, preventing unapproved or untested programs from being added.', 2, 54),
  ('7.6.1', 'Management of Technical Vulnerabilities', 'The organisation tracks vulnerability information for the systems it uses, assesses how exposed it is, and acts promptly to reduce the risk.', 2, 56),
  ('7.7', 'Information Systems Audit Considerations', 'Audits that touch live systems are scheduled and coordinated so that they cause as little operational disruption as possible.', 1, 57),
  ('7.7.1', 'IS Audit Controls', 'Checks of production systems during audits are planned in advance and agreed with system owners, limiting their impact on business operations.', 2, 58),
  ('8.1', 'Network Security Management', 'Networks and the facilities that support them are protected so that information passing through them stays secure.', 1, 60),
  ('8.1.1', 'Network Controls', 'Networks are administered and secured to safeguard the information held in connected systems and applications.', 2, 61),
  ('8.1.2', 'Security of Network Services', 'For every network service, whether in-house or outsourced, the needed security features, service levels and management duties are identified and written into the service agreement.', 2, 62),
  ('8.2', 'Information Transfer', 'Exchanging information inside the organisation and with external parties is governed by rules, procedures and agreements that keep it secure.', 1, 63),
  ('8.2.1', 'Information Transfer Policies and Procedures', 'Documented rules and safeguards protect information sent via any communication channel, such as email, file transfer, phone or messaging.', 2, 64),
  ('9.1', 'Security Requirements of Information Systems', 'Security is built into information systems from the start and maintained throughout their life, from acquisition to retirement.', 1, 66),
  ('9.1.1', 'Information Security Requirements Analysis', 'When new systems are planned or existing ones extended, security needs are captured as part of the requirements from the outset.', 2, 67),
  ('9.2', 'Security in Development and Support Processes', 'Security is considered and built in at each phase of system development and support work.', 1, 68),
  ('9.2.1', 'Secure Development Policy', 'The organisation sets rules for developing software and systems securely and applies them to its own development work.', 2, 69),
  ('9.3', 'Test Data', 'Data used for testing is chosen with care and safeguarded against misuse or disclosure.', 1, 70),
  ('9.3.1', 'Protection of Test Data', 'The organisation selects test data deliberately, avoids or protects sensitive production data used in tests, and controls who can access it.', 2, 71),
  ('10.1', 'Information Security in Supplier Relationships', 'Organisational assets that suppliers can reach are kept secure throughout the supplier relationship.', 1, 73),
  ('10.1.1', 'Information Security Policy for Supplier Relationships', 'Security requirements that limit the risks of supplier access to the organisation''s assets are agreed with each supplier and recorded in writing.', 2, 74),
  ('10.2', 'Supplier Service Delivery Management', 'Supplier performance on security and service delivery is kept at the level set in the agreements.', 1, 75),
  ('10.2.1', 'Monitoring and Review of Supplier Services', 'The organisation checks on a regular basis how suppliers deliver their services, reviewing their performance and auditing them where appropriate.', 2, 76),
  ('11.1.1', 'Responsibilities and Procedures', 'Responsibilities and procedures for handling security incidents are set up in advance so the organisation can react promptly, effectively and in an orderly way.', 2, 79),
  ('11.1.2', 'Reporting Information Security Events', 'Staff report suspected security events without delay through defined reporting channels to the appropriate management contacts.', 2, 80),
  ('11.1.3', 'Learning from Information Security Incidents', 'Lessons from analysing and resolving incidents are fed back into security measures so that similar incidents become less likely or less damaging.', 2, 81),
  ('12.1', 'Information Security Continuity', 'Keeping security in place during disruptions is treated as part of the organisation''s wider business continuity arrangements.', 1, 83),
  ('12.1.1', 'Planning Information Security Continuity', 'The organisation decides what level of security it needs to maintain, and how its security management keeps running, during crises or disasters.', 2, 84),
  ('12.2', 'Redundancies', 'Critical processing facilities have enough duplicate capacity to keep services available as required.', 1, 85),
  ('12.2.1', 'Availability of Information Processing Facilities', 'Systems and facilities are designed with backup components or duplicate setups so that agreed availability targets can be met even when parts fail.', 2, 86),
  ('12.3', 'Verification and Testing', 'Continuity arrangements are checked, reviewed and assessed periodically to confirm they still work.', 1, 87),
  ('12.3.1', 'Verify, Review, and Evaluate Business Continuity', 'At regular intervals the organisation tests and reviews its security continuity measures to confirm they remain valid and work as intended.', 2, 88),
  ('13.1', 'Compliance with Legal and Contractual Requirements', 'The organisation avoids violating laws, regulations, contracts and its own security requirements.', 1, 90),
  ('13.1.1', 'Identification of Applicable Legislation', 'The organisation lists the laws, regulations and contractual obligations that apply to it, documents how it meets them, and keeps this record current.', 2, 91),
  ('13.2', 'Information Security Reviews', 'Reviews confirm that security is actually implemented and run as the organisation''s own policies and procedures prescribe.', 1, 92),
  ('13.2.1', 'Independent Review of Information Security', 'An independent party periodically, and after major changes, reviews how the organisation manages information security and how well that approach is put into practice.', 2, 93)
) AS v(code, name, description, level, sort_order)
WHERE c.source = 'vda_isa_tisax'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.description, ce.level, ce.sort_order)
      IS DISTINCT FROM (v.name, v.description, v.level::int, v.sort_order::int);

-- 5a. German texts (generated from packages/db/sql/catalog-i18n)

-- bsi_itgs_bausteine (154 entries)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('ISMS', NULL, 'Sicherheitsmanagement', NULL, 'Schicht des Managementsystems für Informationssicherheit'),
  ('ISMS.1', NULL, 'Sicherheitsmanagement', NULL, 'Aufbau und Betrieb des Informationssicherheitsmanagements einschließlich Leitlinien, Organisation und Ressourcen'),
  ('ISMS.1.A1', NULL, 'Übernahme der Gesamtverantwortung für Informationssicherheit durch die Leitung', NULL, 'Die Leitung muss die Gesamtverantwortung für die Informationssicherheit übernehmen.'),
  ('ISMS.1.A2', NULL, 'Festlegung der Sicherheitsziele und -strategie', NULL, 'Sicherheitsziele und eine Strategie zu ihrer Erreichung müssen festgelegt werden.'),
  ('ISMS.1.A3', NULL, 'Erstellung einer Leitlinie zur Informationssicherheit', NULL, 'Eine Leitlinie zur Informationssicherheit muss erstellt und bekannt gegeben werden.'),
  ('ISMS.1.A4', NULL, 'Benennung eines oder einer Informationssicherheitsbeauftragten', NULL, 'Ein oder eine Informationssicherheitsbeauftragte muss benannt und mit angemessenen Ressourcen ausgestattet werden.'),
  ('ISMS.1.A7', NULL, 'Festlegung eines Sicherheitsprozesses', NULL, 'Ein Sicherheitsprozess, der Planung, Umsetzung, Überwachung und Verbesserung umfasst, muss festgelegt werden.'),
  ('ISMS.1.A8', NULL, 'Managementbewertungen', NULL, 'Das ISMS muss regelmäßig durch die Leitung bewertet werden (Managementbewertung).'),
  ('ISMS.1.A9', NULL, 'Integration der Informationssicherheit in organisationsweite Abläufe und Prozesse', NULL, 'Informationssicherheit muss in alle Abläufe und Prozesse der Institution integriert werden.'),
  ('ORP', NULL, 'Organisation und Personal', NULL, 'Organisatorische und personelle Sicherheitsmaßnahmen'),
  ('ORP.1', NULL, 'Organisation', NULL, 'Organisatorische Maßnahmen für die Informationssicherheit einschließlich Rollen, Verantwortlichkeiten und Prozessen'),
  ('ORP.1.A1', NULL, 'Festlegung von Verantwortlichkeiten und Regelungen', NULL, 'Verantwortlichkeiten und Regelungen für die Informationssicherheit müssen eindeutig festgelegt werden.'),
  ('ORP.1.A2', NULL, 'Zuweisung der Verantwortung für Informationen, Anwendungen und IT-Komponenten', NULL, 'Für alle Informationswerte müssen Verantwortliche (Eigentümer) zugewiesen sein.'),
  ('ORP.1.A4', NULL, 'Beaufsichtigung von Tätigkeiten externer Dienstleister', NULL, 'Tätigkeiten von Fremdpersonal müssen beaufsichtigt und geregelt werden.'),
  ('ORP.2', NULL, 'Personal', NULL, 'Sicherheitsmaßnahmen über den gesamten Beschäftigungszyklus einschließlich Einstellung, Schulung und Ausscheiden'),
  ('ORP.2.A1', NULL, 'Geregeltes Verfahren bei der Einstellung von Mitarbeitenden', NULL, 'Ein geregeltes Verfahren für die Einstellung von Personal einschließlich Sicherheitsüberprüfungen muss etabliert werden.'),
  ('ORP.2.A2', NULL, 'Geregelte Verfahrensweise beim Weggang von Mitarbeitenden', NULL, 'Ein geregeltes Verfahren für ausscheidende Mitarbeitende einschließlich des Entzugs von Zugängen und Berechtigungen muss etabliert werden.'),
  ('ORP.2.A3', NULL, 'Festlegung von Vertretungsregelungen', NULL, 'Vertretungsregelungen müssen festgelegt werden, damit Sicherheitsaufgaben kontinuierlich wahrgenommen werden.'),
  ('ORP.3', NULL, 'Sensibilisierung und Schulung zur Informationssicherheit', NULL, 'Sensibilisierungsprogramme und zielgruppengerechte Schulungen zur Informationssicherheit für Mitarbeitende'),
  ('ORP.3.A1', NULL, 'Sensibilisierung für Informationssicherheit', NULL, 'Alle Mitarbeitenden müssen für die Anforderungen der Informationssicherheit sensibilisiert werden.'),
  ('ORP.3.A2', NULL, 'Ansprechpartner zu Sicherheitsfragen', NULL, 'Für sicherheitsrelevante Fragen muss ein Ansprechpartner benannt werden.'),
  ('ORP.4', NULL, 'Identitäts- und Berechtigungsmanagement', NULL, 'Identifikation und Authentisierung von Benutzenden sowie Verwaltung der Zugangs- und Zugriffssteuerung'),
  ('ORP.4.A1', NULL, 'Regelung des Zugriffs auf Informationen', NULL, 'Der Zugriff auf Informationen und IT-Systeme muss nach dem Need-to-know-Prinzip geregelt werden.'),
  ('ORP.4.A2', NULL, 'Regelung der Rechtevergabe', NULL, 'Zugriffsrechte müssen auf Basis dokumentierter Genehmigungsprozesse vergeben werden.'),
  ('ORP.4.A3', NULL, 'Regelung des Zugangs zu Betriebsmitteln', NULL, 'Der Zugang zu Betriebsmitteln muss geregelt und dokumentiert werden.'),
  ('ORP.5', NULL, 'Compliance Management (Anforderungsmanagement)', NULL, 'Ermittlung und Erfüllung gesetzlicher, regulatorischer und vertraglicher Anforderungen'),
  ('ORP.5.A1', NULL, 'Identifikation der rechtlichen Rahmenbedingungen', NULL, 'Die relevanten gesetzlichen, regulatorischen und vertraglichen Anforderungen müssen identifiziert werden.'),
  ('ORP.5.A2', NULL, 'Beachtung rechtlicher Rahmenbedingungen', NULL, 'Maßnahmen zur Einhaltung der gesetzlichen Anforderungen müssen umgesetzt und überwacht werden.'),
  ('CON', NULL, 'Konzeption und Vorgehensweise', NULL, 'Sicherheitskonzepte und themenspezifische Richtlinien'),
  ('CON.1', NULL, 'Kryptokonzept', NULL, 'Kryptografische Konzepte einschließlich Schlüsselmanagement, Auswahl von Algorithmen und Verschlüsselungsrichtlinien'),
  ('CON.1.A1', NULL, 'Auswahl geeigneter kryptografischer Verfahren', NULL, 'Geeignete kryptografische Verfahren müssen anhand des Schutzbedarfs ausgewählt werden.'),
  ('CON.1.A2', NULL, 'Verschlüsselung vertraulicher Daten', NULL, 'Daten, die vertraulich zu behandeln sind, müssen mit zugelassenen Verfahren verschlüsselt werden.'),
  ('CON.2', NULL, 'Datenschutz', NULL, 'Datenschutzkonzept für den Umgang mit personenbezogenen Daten gemäß DSGVO'),
  ('CON.2.A1', NULL, 'Umsetzung Standard-Datenschutzmodell', NULL, 'Standard-Datenschutzmaßnahmen müssen umgesetzt werden, um die Anforderungen der DSGVO zu erfüllen.'),
  ('CON.3', NULL, 'Datensicherungskonzept', NULL, 'Strategien und Verfahren zur Datensicherung sowie Wiederherstellungstests für Daten und Systeme'),
  ('CON.3.A1', NULL, 'Erhebung der Einflussfaktoren für Datensicherungen', NULL, 'Die Einflussfaktoren zur Festlegung der Anforderungen an Datensicherungen müssen ermittelt werden.'),
  ('CON.3.A4', NULL, 'Erstellung eines Datensicherungskonzepts', NULL, 'Ein Datensicherungskonzept muss erstellt und gepflegt werden.'),
  ('CON.6', NULL, 'Löschen und Vernichten', NULL, 'Sicheres Löschen von Daten und physische Vernichtung von Datenträgern'),
  ('CON.6.A1', NULL, 'Regelung für die Löschung und Vernichtung von Informationen', NULL, 'Verfahren zum Löschen und Vernichten von Informationen müssen geregelt werden.'),
  ('CON.7', NULL, 'Informationssicherheit auf Auslandsreisen', NULL, 'Schutz von Informationen und IT-Systemen auf Dienstreisen'),
  ('CON.7.A1', NULL, 'Sicherheitsrichtlinie zur Informationssicherheit auf Auslandsreisen', NULL, 'Eine Richtlinie für den sicheren Umgang mit Informationen auf Auslandsreisen muss erstellt werden.'),
  ('CON.8', NULL, 'Software-Entwicklung', NULL, 'Sicherheitsanforderungen an Prozesse und Lebenszyklus der Software-Entwicklung'),
  ('CON.8.A1', NULL, 'Festlegung von Anforderungen an die Software-Entwicklung', NULL, 'Für alle Tätigkeiten der Software-Entwicklung müssen Sicherheitsanforderungen festgelegt werden.'),
  ('CON.8.A2', NULL, 'Software-Design gemäß den Sicherheitsanforderungen', NULL, 'Software muss so entworfen werden, dass sie die festgelegten Sicherheitsanforderungen erfüllt.'),
  ('CON.9', NULL, 'Informationsaustausch', NULL, 'Sicherer Austausch von Informationen zwischen Organisationen und Partnern'),
  ('CON.9.A1', NULL, 'Regelungen zum Informationsaustausch', NULL, 'Regelungen für den sicheren Austausch von Informationen müssen festgelegt werden.'),
  ('CON.10', NULL, 'Entwicklung von Webanwendungen', NULL, 'Sicherheit bei der Entwicklung von Webanwendungen einschließlich der OWASP-Empfehlungen'),
  ('CON.10.A1', NULL, 'Absicherung von Webanwendungen', NULL, 'Webanwendungen müssen sicher entwickelt und betrieben werden.'),
  ('CON.11.1', NULL, 'Geheimschutz VS-NUR FÜR DEN DIENSTGEBRAUCH (VS-NfD)', NULL, 'Umgang mit Verschlusssachen des Geheimhaltungsgrads VS-NUR FÜR DEN DIENSTGEBRAUCH (VS-NfD) nach den Vorgaben der Verschlusssachenanweisung'),
  ('OPS', NULL, 'Betrieb', NULL, 'IT-Betrieb, Administration und Steuerung des IT-Betriebs durch Dritte'),
  ('OPS.1.1.2', NULL, 'Ordnungsgemäße IT-Administration', NULL, 'Geregelte, nachvollziehbare und sichere Durchführung der Aufgaben der IT-Administration'),
  ('OPS.1.1.2.A1', NULL, 'Dokumentation der IT-Administrationstätigkeiten', NULL, 'Alle Tätigkeiten der IT-Administration müssen dokumentiert werden.'),
  ('OPS.1.1.2.A2', NULL, 'Ordnungsgemäße IT-Administration', NULL, 'Die IT-Administration muss ordnungsgemäß und geregelt durchgeführt werden.'),
  ('OPS.1.1.3', NULL, 'Patch- und Änderungsmanagement', NULL, 'Systematische Steuerung von Software-Updates, Patches und Konfigurationsänderungen'),
  ('OPS.1.1.3.A1', NULL, 'Konzept für das Patch- und Änderungsmanagement', NULL, 'Ein Konzept für das Patch- und Änderungsmanagement muss erstellt und umgesetzt werden.'),
  ('OPS.1.1.3.A2', NULL, 'Zeitnahe Bereitstellung von Patches und Updates', NULL, 'Sicherheitspatches und Updates müssen zeitnah bereitgestellt und installiert werden.'),
  ('OPS.1.2.5', NULL, 'Fernwartung', NULL, 'Sicherer Fernzugriff für die Wartung von IT-Systemen'),
  ('OPS.1.2.5.A1', NULL, 'Planung des Einsatzes der Fernwartung', NULL, 'Die Fernwartung muss geplant und genehmigt werden.'),
  ('OPS.1.2.5.A2', NULL, 'Sicherer Verbindungsaufbau bei der Fernwartung', NULL, 'Verbindungen zur Fernwartung müssen durch Verschlüsselung und Authentisierung abgesichert werden.'),
  ('OPS.2.2', NULL, 'Cloud-Nutzung', NULL, 'Sicherheitsanforderungen an die Nutzung von Cloud-Diensten'),
  ('OPS.2.2.A1', NULL, 'Erstellung einer Strategie für die Cloud-Nutzung', NULL, 'Eine Strategie für die Cloud-Nutzung muss unter Berücksichtigung der Sicherheitsanforderungen festgelegt werden.'),
  ('OPS.2.2.A2', NULL, 'Planung der Cloud-Nutzung', NULL, 'Die Nutzung von Cloud-Diensten muss sorgfältig geplant und dokumentiert werden.'),
  ('DER', NULL, 'Detektion und Reaktion', NULL, 'Detektion sicherheitsrelevanter Ereignisse, Behandlung von Sicherheitsvorfällen und Notfallmanagement'),
  ('DER.1', NULL, 'Detektion von sicherheitsrelevanten Ereignissen', NULL, 'SIEM, Protokollauswertung und Überwachung zur Erkennung von Sicherheitsvorfällen'),
  ('DER.1.A1', NULL, 'Erstellung einer Sicherheitsrichtlinie für die Detektion von sicherheitsrelevanten Ereignissen', NULL, 'Eine Richtlinie für die Detektion sicherheitsrelevanter Ereignisse muss erstellt werden.'),
  ('DER.1.A2', NULL, 'Einhaltung von Meldepflichten', NULL, 'Gesetzliche und vertragliche Meldepflichten müssen eingehalten werden.'),
  ('DER.2.1', NULL, 'Behandlung von Sicherheitsvorfällen', NULL, 'Strukturierte Behandlung und Steuerung von Informationssicherheitsvorfällen'),
  ('DER.2.1.A1', NULL, 'Festlegung einer Richtlinie zur Behandlung von Sicherheitsvorfällen', NULL, 'Eine Richtlinie zur Behandlung von Sicherheitsvorfällen muss festgelegt werden.'),
  ('DER.2.1.A2', NULL, 'Erstellung von Handlungsanweisungen zur Behandlung von Sicherheitsvorfällen', NULL, 'Detaillierte Handlungsanweisungen zur Behandlung von Sicherheitsvorfällen müssen erstellt werden.'),
  ('DER.2.2', NULL, 'Vorsorge für die IT-Forensik', NULL, 'Verfahren für forensische IT-Untersuchungen und den Umgang mit Beweismitteln'),
  ('DER.2.2.A1', NULL, 'Untersuchung der Systemumgebung für die Forensik', NULL, 'Die Systemumgebung muss untersucht werden, um forensische Untersuchungen zu unterstützen.'),
  ('DER.3.1', NULL, 'Audits und Revisionen', NULL, 'Interne und externe Prüfung der Maßnahmen zur Informationssicherheit'),
  ('DER.3.1.A1', NULL, 'Festlegung einer Auditrichtlinie', NULL, 'Eine Auditrichtlinie, die Umfang, Zeitplan und Verantwortlichkeiten regelt, muss festgelegt werden.'),
  ('DER.4', NULL, 'Notfallmanagement', NULL, 'Business Continuity und IT-Notfallmanagement'),
  ('DER.4.A1', NULL, 'Erstellung eines Notfallhandbuchs', NULL, 'Ein Notfallhandbuch mit den Verfahren für Sicherheitsnotfälle muss erstellt werden.'),
  ('DER.4.A2', NULL, 'Integration in den Sicherheitsprozess', NULL, 'Das Notfallmanagement muss in den gesamten Sicherheitsprozess integriert werden.'),
  ('APP', NULL, 'Anwendungen', NULL, 'Sicherheit von Anwendungen einschließlich Office-, Web-, E-Mail- und Geschäftsanwendungen'),
  ('APP.1.1', NULL, 'Office-Produkte', NULL, 'Sicherheit von Office-Anwendungen (Textverarbeitung, Tabellenkalkulation, Präsentationen)'),
  ('APP.1.1.A1', NULL, 'Sicherstellung der Integrität von Office-Produkten', NULL, 'Die Integrität von Office-Produkten muss durch eine kontrollierte Installation sichergestellt werden.'),
  ('APP.1.1.A2', NULL, 'Einschränken von Aktivinhalten', NULL, 'Aktive Inhalte wie Makros müssen in Office-Dokumenten eingeschränkt werden.'),
  ('APP.1.2', NULL, 'Webbrowser', NULL, 'Sichere Konfiguration und sicherer Betrieb von Webbrowsern'),
  ('APP.1.2.A1', NULL, 'Verwendung von Sandboxing', NULL, 'Webbrowser müssen Sandboxing-Mechanismen nutzen, um Webinhalte zu isolieren.'),
  ('APP.1.2.A2', NULL, 'Verschlüsselung der Browser-Kommunikation', NULL, 'Die Kommunikation des Browsers muss mittels TLS verschlüsselt werden.'),
  ('APP.3.2', NULL, 'Webserver', NULL, 'Sicherheit der Webserver-Infrastruktur und -Konfiguration'),
  ('APP.3.2.A1', NULL, 'Sichere Konfiguration eines Webservers', NULL, 'Webserver müssen gemäß Härtungsvorgaben sicher konfiguriert werden.'),
  ('APP.3.2.A2', NULL, 'Schutz der Webserver-Dateien', NULL, 'Die Dateien des Webservers müssen vor unbefugtem Zugriff geschützt werden.'),
  ('APP.5.3', NULL, 'Allgemeiner E-Mail-Client und -Server', NULL, 'Sicherheit der E-Mail- und Groupware-Infrastruktur und -Kommunikation'),
  ('APP.5.3.A1', NULL, 'Sichere Konfiguration von E-Mail-Servern', NULL, 'E-Mail-Server müssen sicher konfiguriert und gehärtet werden.'),
  ('APP.5.3.A2', NULL, 'Verschlüsselung der E-Mail-Kommunikation', NULL, 'Die E-Mail-Kommunikation muss bei der Übertragung und optional auch bei der Speicherung verschlüsselt werden.'),
  ('APP.7', NULL, 'Entwicklung von Individualsoftware', NULL, 'Sicherheitsanforderungen an eigens für die Institution entwickelte Software, von Planung und Anforderungen bis zu Abnahme und Betrieb'),
  ('SYS', NULL, 'IT-Systeme', NULL, 'Sicherheit von Servern, Clients, mobilen Geräten und weiteren IT-Systemen'),
  ('SYS.1.1', NULL, 'Allgemeiner Server', NULL, 'Grundlegende Sicherheitsanforderungen an Serversysteme'),
  ('SYS.1.1.A1', NULL, 'Geeignete Aufstellung eines Servers', NULL, 'Server müssen in einer geeigneten und sicheren Umgebung aufgestellt werden.'),
  ('SYS.1.1.A2', NULL, 'Authentisierung an Servern', NULL, 'Die Authentisierung von Benutzenden an Servern muss sicher umgesetzt werden.'),
  ('SYS.1.3', NULL, 'Server unter Linux und Unix', NULL, 'Spezifische Sicherheitsanforderungen an Server mit Linux- und Unix-Betriebssystemen'),
  ('SYS.1.3.A1', NULL, 'Authentisierung von Benutzenden unter Linux', NULL, 'Die Authentisierung von Benutzenden unter Linux muss sichere Mechanismen wie PAM verwenden.'),
  ('SYS.1.3.A2', NULL, 'Sorgfältige Vergabe von Benutzer- und Gruppen-IDs', NULL, 'Benutzer- und Gruppen-IDs müssen sorgfältig und nach dem Prinzip der minimalen Rechte vergeben werden.'),
  ('SYS.1.5', NULL, 'Virtualisierung', NULL, 'Sicherheit von Virtualisierungsplattformen und der Verwaltung virtueller Maschinen'),
  ('SYS.1.5.A1', NULL, 'Planung des Einsatzes von Virtualisierung', NULL, 'Der Einsatz von Virtualisierung muss unter Berücksichtigung der Sicherheitsanforderungen geplant werden.'),
  ('SYS.1.5.A2', NULL, 'Sicherer Einsatz virtueller Umgebungen', NULL, 'Virtuelle Umgebungen müssen sicher und mit angemessener Isolation betrieben werden.'),
  ('SYS.2.1', NULL, 'Allgemeiner Client', NULL, 'Grundlegende Sicherheitsanforderungen an Clients und Arbeitsplatzrechner'),
  ('SYS.2.1.A1', NULL, 'Sichere Authentisierung von Benutzenden', NULL, 'Benutzende müssen sich authentisieren, bevor sie auf Clients zugreifen.'),
  ('SYS.2.1.A2', NULL, 'Rollout-Planung für Clients', NULL, 'Der Rollout von Clients muss einschließlich der Sicherheitskonfiguration geplant werden.'),
  ('SYS.2.1.A3', NULL, 'Aktivieren von Autoupdate-Mechanismen', NULL, 'Automatische Update-Mechanismen müssen für die Client-Betriebssysteme aktiviert werden.'),
  ('SYS.3.1', NULL, 'Laptops', NULL, 'Zusätzliche Sicherheitsanforderungen an mobile Laptops'),
  ('SYS.3.1.A1', NULL, 'Regelungen zur mobilen Nutzung von Laptops', NULL, 'Für die mobile Nutzung von Laptops müssen Regelungen festgelegt werden.'),
  ('SYS.3.1.A2', NULL, 'Zugriffsschutz am Laptop', NULL, 'Laptops müssen durch eine starke Zugriffskontrolle einschließlich vollständiger Festplattenverschlüsselung geschützt werden.'),
  ('SYS.4.1', NULL, 'Drucker, Kopierer und Multifunktionsgeräte', NULL, 'Sicherheit von Druckern, Kopierern und Multifunktionsgeräten in vernetzten Umgebungen'),
  ('SYS.4.1.A1', NULL, 'Planung des Einsatzes von Druckern, Kopierern und Multifunktionsgeräten', NULL, 'Der Einsatz von Druckern und Multifunktionsgeräten muss einschließlich der Netzsegmentierung geplant werden.'),
  ('SYS.4.1.A2', NULL, 'Einschränkung des Zugriffs auf Drucker', NULL, 'Der Zugriff auf Drucker muss auf berechtigte Benutzende beschränkt werden.'),
  ('NET', NULL, 'Netze und Kommunikation', NULL, 'Netzarchitektur, Netzmanagement und aktive Netzkomponenten'),
  ('NET.1.1', NULL, 'Netzarchitektur und -design', NULL, 'Entwurf sicherer Netzarchitekturen mit Segmentierung und Zonen'),
  ('NET.1.1.A1', NULL, 'Richtlinie zur Netzsegmentierung', NULL, 'Eine Richtlinie zur Netzsegmentierung muss auf Basis des Schutzbedarfs festgelegt werden.'),
  ('NET.1.1.A2', NULL, 'Dokumentation der Netzarchitektur', NULL, 'Die Netzarchitektur muss vollständig dokumentiert und aktuell gehalten werden.'),
  ('NET.1.2', NULL, 'Netzmanagement', NULL, 'Verwaltung und Überwachung der Netzinfrastruktur'),
  ('NET.1.2.A1', NULL, 'Planung des Netzmanagements', NULL, 'Das Netzmanagement muss einschließlich Werkzeugen und Prozessen geplant werden.'),
  ('NET.1.2.A2', NULL, 'Anforderungen an Netzmanagement-Protokolle', NULL, 'Sichere Protokolle für das Netzmanagement (z. B. SNMPv3, SSH) müssen vorgeschrieben werden.'),
  ('NET.3.1', NULL, 'Router und Switches', NULL, 'Sicherheit von Routern und Layer-3-Switches in der Netzinfrastruktur'),
  ('NET.3.1.A1', NULL, 'Sichere Grundkonfiguration von Routern', NULL, 'Router müssen mit sicheren Standardeinstellungen konfiguriert werden.'),
  ('NET.3.1.A2', NULL, 'Zugriffsbeschränkung auf administrative Schnittstellen', NULL, 'Der Zugriff auf die administrativen Schnittstellen von Routern muss beschränkt werden.'),
  ('NET.3.2', NULL, 'Firewall', NULL, 'Sicherheit von Firewall-Systemen einschließlich Regelverwaltung und Überwachung'),
  ('NET.3.2.A1', NULL, 'Festlegung einer Firewall-Richtlinie', NULL, 'Eine Firewall-Richtlinie, die erlaubten und verbotenen Datenverkehr festlegt, muss definiert werden.'),
  ('NET.3.2.A2', NULL, 'Festlegen der Firewall-Regeln', NULL, 'Firewall-Regeln müssen nach dem Prinzip der minimalen Rechte festgelegt werden.'),
  ('NET.4.1', NULL, 'TK-Anlagen', NULL, 'Sicherheit von VoIP- und klassischen Telekommunikationsanlagen'),
  ('NET.4.1.A1', NULL, 'Anforderungsanalyse für TK-Anlagen', NULL, 'Für Telekommunikationsanlagen muss eine Anforderungsanalyse durchgeführt werden.'),
  ('NET.4.1.A2', NULL, 'Auswahl von TK-Diensteanbietern', NULL, 'TK-Diensteanbieter müssen anhand von Sicherheitskriterien ausgewählt werden.'),
  ('INF', NULL, 'Infrastruktur', NULL, 'Physische Sicherheit von Gebäuden, Rechenzentren, Büros und mobilen Arbeitsplätzen'),
  ('INF.1', NULL, 'Allgemeines Gebäude', NULL, 'Allgemeine Anforderungen an die physische Sicherheit von Gebäuden'),
  ('INF.1.A1', NULL, 'Planung der Gebäudenutzung', NULL, 'Die Nutzung des Gebäudes muss unter Berücksichtigung des Schutzbedarfs geplant werden.'),
  ('INF.1.A2', NULL, 'Angepasstes Zutrittskontrollsystem', NULL, 'Ein an den Schutzbedarf angepasstes Zutrittskontrollsystem muss umgesetzt werden.'),
  ('INF.1.A3', NULL, 'Einhaltung von Brandschutzvorschriften', NULL, 'Die Brandschutzvorschriften müssen in allen Gebäudebereichen eingehalten werden.'),
  ('INF.2', NULL, 'Rechenzentrum sowie Serverraum', NULL, 'Physische Sicherheit von Rechenzentren und eigens eingerichteten Serverräumen'),
  ('INF.2.A1', NULL, 'Planung des Rechenzentrums', NULL, 'Das Rechenzentrum muss unter Berücksichtigung der Sicherheitsanforderungen geplant werden.'),
  ('INF.2.A2', NULL, 'Bildung von Redundanzen im Rechenzentrum', NULL, 'Kritische Infrastruktur im Rechenzentrum muss redundant ausgelegt werden.'),
  ('INF.2.A3', NULL, 'Zutrittskontrolle zum Rechenzentrum', NULL, 'Der Zutritt zum Rechenzentrum muss streng kontrolliert und protokolliert werden.'),
  ('INF.5', NULL, 'Raum sowie Schrank für technische Infrastruktur', NULL, 'Sicherheit von Technikräumen (Elektro, Netz, Klima- und Lüftungstechnik)'),
  ('INF.5.A1', NULL, 'Planung von Technikräumen', NULL, 'Technikräume müssen unter Berücksichtigung des Schutzbedarfs geplant werden.'),
  ('INF.5.A2', NULL, 'Zutrittsschutz für Technikräume', NULL, 'Der Zutritt zu Technikräumen muss auf berechtigtes Personal beschränkt werden.'),
  ('INF.7', NULL, 'Büroarbeitsplatz', NULL, 'Sicherheit von Büroarbeitsplätzen einschließlich Clean-Desk- und Bildschirmsperre-Regelungen'),
  ('INF.7.A1', NULL, 'Planung von Büroarbeitsplätzen', NULL, 'Büroarbeitsplätze müssen so geplant werden, dass sie die Sicherheitsanforderungen erfüllen.'),
  ('INF.7.A2', NULL, 'Regelungen für den Büroarbeitsplatz', NULL, 'Für den Büroarbeitsplatz müssen Regelungen einschließlich einer Clean-Desk-Policy festgelegt werden.'),
  ('INF.9', NULL, 'Mobiler Arbeitsplatz', NULL, 'Sicherheit mobiler Arbeitsplätze und von Arbeitsplätzen im Homeoffice'),
  ('INF.9.A1', NULL, 'Nutzungsregelungen für mobile Arbeitsplätze', NULL, 'Für mobile Arbeitsplätze müssen Nutzungsregelungen festgelegt werden.'),
  ('INF.9.A2', NULL, 'Schutzmaßnahmen am mobilen Arbeitsplatz', NULL, 'An mobilen Arbeitsplätzen müssen geeignete Schutzmaßnahmen umgesetzt werden.'),
  ('INF.14', NULL, 'Gebäudeautomation', NULL, 'Sicherheit von Gebäudeautomations- und Gebäudemanagementsystemen'),
  ('INF.14.A1', NULL, 'Planung der Gebäudeautomation', NULL, 'Systeme der Gebäudeautomation müssen unter Berücksichtigung der IT-Sicherheit geplant werden.'),
  ('INF.14.A2', NULL, 'Zugriffskontrolle für die Gebäudeautomation', NULL, 'Der Zugriff auf Systeme der Gebäudeautomation muss beschränkt und überwacht werden.'),
  ('IND', NULL, 'Industrielle IT', NULL, 'Sicherheit industrieller Steuerungssysteme und der Betriebstechnik (OT)'),
  ('IND.1', NULL, 'Prozessleit- und Automatisierungstechnik', NULL, 'Allgemeine Sicherheit von Prozessleit- und Automatisierungssystemen'),
  ('IND.1.A1', NULL, 'Sicherheitskonzept für die Betriebstechnik (OT)', NULL, 'Für OT-Umgebungen muss ein Sicherheitskonzept erstellt werden.'),
  ('IND.1.A2', NULL, 'Zugriffssteuerung für OT-Systeme', NULL, 'Der Zugriff auf OT-Systeme muss streng kontrolliert und überwacht werden.'),
  ('IND.2.1', NULL, 'Allgemeine ICS-Komponente', NULL, 'Sicherheit allgemeiner Komponenten industrieller Steuerungssysteme (SPS, HMI, SCADA)'),
  ('IND.2.1.A1', NULL, 'Einschränkung des Zugriffs auf ICS-Komponenten', NULL, 'Der Zugriff auf ICS-Komponenten muss auf berechtigtes Personal beschränkt werden.'),
  ('IND.2.1.A2', NULL, 'Einsatz sicherer Protokolle für ICS', NULL, 'Für ICS-Komponenten müssen sichere Kommunikationsprotokolle eingesetzt werden.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'bsi_itgs_bausteine'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));

-- cis_controls_v8 (171 entries)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('CIS-01', NULL, 'Inventarisierung und Steuerung der Unternehmenswerte', NULL, 'Regelt die aktive Verwaltung aller an die Infrastruktur angeschlossenen Unternehmenswerte, damit vollständig bekannt ist, was überwacht und geschützt werden muss.'),
  ('CIS-02', NULL, 'Inventarisierung und Steuerung der Software', NULL, 'Regelt die aktive Verwaltung der Software im Netz, sodass nur zugelassene Software installiert ist und ausgeführt werden kann.'),
  ('CIS-03', NULL, 'Datenschutz und Datensicherheit', NULL, 'Umfasst Prozesse und technische Maßnahmen, mit denen Daten erkannt, klassifiziert, sicher gehandhabt, aufbewahrt und entsorgt werden.'),
  ('CIS-04', NULL, 'Sichere Konfiguration von Unternehmenswerten und Software', NULL, 'Stellt sicher, dass Unternehmenswerte und Software sicher konfiguriert werden und diese Konfiguration erhalten bleibt.'),
  ('CIS-05', NULL, 'Kontenverwaltung', NULL, 'Regelt, wie Berechtigungen an Zugangsdaten von Benutzerkonten mit Prozessen und Werkzeugen vergeben und verwaltet werden.'),
  ('CIS-06', NULL, 'Verwaltung der Zugriffssteuerung', NULL, 'Regelt das Anlegen, Zuweisen, Verwalten und Entziehen von Zugangsdaten und Berechtigungen mit Prozessen und Werkzeugen.'),
  ('CIS-07', NULL, 'Kontinuierliches Schwachstellenmanagement', NULL, 'Die Organisation legt einen Plan fest, um Schwachstellen auf allen Unternehmenswerten laufend zu bewerten und nachzuverfolgen.'),
  ('CIS-08', NULL, 'Verwaltung von Audit-Protokollen', NULL, 'Regelt Erfassung, Alarmierung, Auswertung und Aufbewahrung von Ereignisprotokollen, die helfen, Angriffe zu erkennen, nachzuvollziehen oder sich davon zu erholen.'),
  ('CIS-09', NULL, 'Schutz von E-Mail und Webbrowser', NULL, 'Verbessert Schutz und Erkennung bei Bedrohungen, die über E-Mail und Web eintreffen.'),
  ('CIS-10', NULL, 'Abwehr von Schadsoftware', NULL, 'Verhindert oder steuert Installation, Verbreitung und Ausführung schädlicher Anwendungen, Codes oder Skripte.'),
  ('CIS-11', NULL, 'Datenwiederherstellung', NULL, 'Stellt Verfahren zur Datenwiederherstellung sicher, mit denen betroffene Unternehmenswerte in einen vertrauenswürdigen Zustand vor dem Vorfall zurückversetzt werden können.'),
  ('CIS-12', NULL, 'Verwaltung der Netzinfrastruktur', NULL, 'Stellt die sichere Konfiguration und Verwaltung der Netzinfrastruktur dauerhaft sicher.'),
  ('CIS-13', NULL, 'Netzüberwachung und -abwehr', NULL, 'Umfasst Prozesse und Werkzeuge für eine umfassende Überwachung und Verteidigung des Netzes.'),
  ('CIS-14', NULL, 'Sicherheitsbewusstsein und Kompetenzschulung', NULL, 'Die Organisation betreibt ein Sensibilisierungsprogramm, das das Verhalten der Beschäftigten in Richtung Sicherheitsbewusstsein lenkt.'),
  ('CIS-15', NULL, 'Steuerung von Dienstleistern', NULL, 'Legt einen Prozess fest, um Dienstleister zu bewerten, die sensible Daten halten oder für kritische IT-Plattformen verantwortlich sind.'),
  ('CIS-16', NULL, 'Sicherheit von Anwendungssoftware', NULL, 'Regelt den Sicherheitslebenszyklus selbst entwickelter, gehosteter oder zugekaufter Software.'),
  ('CIS-17', NULL, 'Management der Reaktion auf Sicherheitsvorfälle', NULL, 'Die Organisation richtet ein Programm ein, um eine Fähigkeit zur Reaktion auf Sicherheitsvorfälle aufzubauen und zu erhalten.'),
  ('CIS-18', NULL, 'Penetrationstests', NULL, 'Prüft Wirksamkeit und Widerstandsfähigkeit der Unternehmenswerte, indem Schwächen in den Maßnahmen gesucht und ausgenutzt werden.'),
  ('CIS-01.1', NULL, 'Detailliertes Inventar der Unternehmenswerte', NULL, 'Ein genaues, detailliertes und aktuelles Verzeichnis aller Unternehmenswerte führen, die Daten speichern oder verarbeiten können. IG1.'),
  ('CIS-01.2', NULL, 'Umgang mit nicht autorisierten Werten', NULL, 'Ein Prozess sorgt dafür, dass nicht autorisierte Werte wöchentlich behandelt werden. IG1.'),
  ('CIS-01.3', NULL, 'Einsatz eines aktiven Erkennungswerkzeugs', NULL, 'Mit einem aktiven Erkennungswerkzeug werden die mit dem Unternehmensnetz verbundenen Werte ermittelt. IG2.'),
  ('CIS-01.4', NULL, 'DHCP-Protokollierung nutzen', NULL, 'Protokolle aller DHCP-Server bzw. IP-Adressverwaltungswerkzeuge dienen zur Aktualisierung des Inventars der Unternehmenswerte. IG2.'),
  ('CIS-01.5', NULL, 'Einsatz eines passiven Erkennungswerkzeugs', NULL, 'Mit einem passiven Erkennungswerkzeug werden die mit dem Unternehmensnetz verbundenen Werte ermittelt. IG3.'),
  ('CIS-02.1', NULL, 'Softwareinventar', NULL, 'Ein detailliertes Verzeichnis aller auf Unternehmenswerten installierten lizenzierten Software anlegen und pflegen. IG1.'),
  ('CIS-02.2', NULL, 'Nur unterstützte Software zulassen', NULL, 'Im Softwareinventar wird nur Software als zugelassen geführt, für die aktuell noch Herstellerunterstützung besteht. IG1.'),
  ('CIS-02.3', NULL, 'Umgang mit nicht autorisierter Software', NULL, 'Nicht autorisierte Software wird entfernt oder das Inventar entsprechend nachgeführt. IG2.'),
  ('CIS-02.4', NULL, 'Automatisierte Softwareinventarisierung', NULL, 'Werkzeuge erkennen und dokumentieren installierte Software automatisiert. IG2.'),
  ('CIS-02.5', NULL, 'Allowlisting zugelassener Software', NULL, 'Technische Maßnahmen wie Application Allowlisting stellen sicher, dass nur zugelassene Software ausgeführt wird. IG2.'),
  ('CIS-02.6', NULL, 'Allowlisting zugelassener Bibliotheken', NULL, 'Technische Maßnahmen stellen sicher, dass nur zugelassene Softwarebibliotheken geladen werden. IG2.'),
  ('CIS-02.7', NULL, 'Allowlisting zugelassener Skripte', NULL, 'Technische Maßnahmen wie digitale Signaturen und Versionsverwaltung stellen sicher, dass nur zugelassene Skripte laufen. IG3.'),
  ('CIS-03.1', NULL, 'Datenmanagementprozess', NULL, 'Die Organisation legt einen dokumentierten Prozess für das Datenmanagement fest und hält ihn aktuell. IG1.'),
  ('CIS-03.2', NULL, 'Dateninventar', NULL, 'Auf Grundlage des Datenmanagementprozesses wird ein Verzeichnis der Daten geführt. IG1.'),
  ('CIS-03.3', NULL, 'Zugriffssteuerungslisten für Daten', NULL, 'Zugriffe auf Daten werden über Zugriffssteuerungslisten nach dem Need-to-know-Prinzip geregelt. IG1.'),
  ('CIS-03.4', NULL, 'Durchsetzung der Datenaufbewahrung', NULL, 'Daten werden entsprechend den Vorgaben des Datenmanagementprozesses aufbewahrt. IG1.'),
  ('CIS-03.5', NULL, 'Sichere Datenentsorgung', NULL, 'Daten werden gemäß Datenmanagementprozess sicher entsorgt. IG1.'),
  ('CIS-03.6', NULL, 'Verschlüsselung auf Endgeräten', NULL, 'Sensible Daten auf Endgeräten der Benutzer werden verschlüsselt. IG1.'),
  ('CIS-03.7', NULL, 'Schema zur Datenklassifizierung', NULL, 'Die Organisation legt ein unternehmensweites Klassifizierungsschema für Daten fest und hält es aktuell. IG2.'),
  ('CIS-03.8', NULL, 'Dokumentation von Datenflüssen', NULL, 'Datenflüsse werden dokumentiert, einschließlich der Daten über Verbindungen zu Dritten. IG2.'),
  ('CIS-03.9', NULL, 'Verschlüsselung auf Wechseldatenträgern', NULL, 'Daten auf Wechseldatenträgern werden verschlüsselt. IG2.'),
  ('CIS-03.10', NULL, 'Verschlüsselung sensibler Daten bei der Übertragung', NULL, 'Sensible Daten werden bei der Übertragung verschlüsselt. IG2.'),
  ('CIS-03.11', NULL, 'Verschlüsselung gespeicherter sensibler Daten', NULL, 'Sensible Daten werden auf Servern, in Anwendungen und Datenbanken im gespeicherten Zustand verschlüsselt. IG2.'),
  ('CIS-03.12', NULL, 'Segmentierung der Datenverarbeitung und -speicherung nach Sensibilität', NULL, 'Daten werden nach ihrer Sensibilität getrennt verarbeitet und gespeichert, sodass sensible Daten nicht auf Systemen für weniger sensible Daten verarbeitet werden. IG2.'),
  ('CIS-03.13', NULL, 'Einsatz einer DLP-Lösung', NULL, 'Auf Unternehmenswerten wird eine Lösung zur Verhinderung von Datenabfluss (DLP) eingesetzt. IG3.'),
  ('CIS-03.14', NULL, 'Protokollierung von Zugriffen auf sensible Daten', NULL, 'Zugriffe auf sensible Daten werden protokolliert, einschließlich Änderung und Entsorgung. IG3.'),
  ('CIS-04.1', NULL, 'Prozess für sichere Konfiguration', NULL, 'Die Organisation legt einen Prozess für die sichere Konfiguration von Unternehmenswerten und Software fest und hält ihn aktuell. IG1.'),
  ('CIS-04.2', NULL, 'Prozess für sichere Konfiguration der Netzinfrastruktur', NULL, 'Für Netzwerkgeräte besteht ein gepflegter Prozess zur sicheren Konfiguration. IG1.'),
  ('CIS-04.3', NULL, 'Automatische Sitzungssperre', NULL, 'Unternehmenswerte sperren Sitzungen nach einer festgelegten Inaktivitätsdauer automatisch. IG1.'),
  ('CIS-04.4', NULL, 'Firewall auf Servern', NULL, 'Auf Servern wird, soweit unterstützt, eine Firewall eingesetzt und verwaltet. IG1.'),
  ('CIS-04.5', NULL, 'Firewall auf Endgeräten', NULL, 'Auf Endgeräten wird eine hostbasierte Firewall oder ein Portfilter eingesetzt und verwaltet. IG1.'),
  ('CIS-04.6', NULL, 'Sichere Verwaltung von Unternehmenswerten und Software', NULL, 'Unternehmenswerte und Software werden ausschließlich über sichere Netzwerkprotokolle verwaltet. IG2.'),
  ('CIS-04.7', NULL, 'Verwaltung von Standardkonten', NULL, 'Standardkonten wie root, Administrator und andere vom Hersteller vorkonfigurierte Konten werden gezielt verwaltet. IG1.'),
  ('CIS-04.8', NULL, 'Deinstallation oder Deaktivierung unnötiger Dienste', NULL, 'Nicht benötigte Dienste auf Unternehmenswerten und in Software werden entfernt oder abgeschaltet. IG2.'),
  ('CIS-04.9', NULL, 'Vertrauenswürdige DNS-Server konfigurieren', NULL, 'Unternehmenswerte verwenden ausschließlich vertrauenswürdige DNS-Server. IG2.'),
  ('CIS-04.10', NULL, 'Automatische Gerätesperre auf mobilen Endgeräten', NULL, 'Nach einer festgelegten Anzahl fehlgeschlagener Anmeldeversuche wird das Gerät automatisch gesperrt. IG2.'),
  ('CIS-04.11', NULL, 'Fernlöschung auf mobilen Endgeräten', NULL, 'Unternehmensdaten auf unternehmenseigenen mobilen Endgeräten können bei Bedarf aus der Ferne gelöscht werden. IG2.'),
  ('CIS-04.12', NULL, 'Getrennte Unternehmensbereiche auf Mobilgeräten', NULL, 'Auf mobilen Endgeräten wird ein separater Arbeitsbereich für Unternehmensdaten genutzt. IG3.'),
  ('CIS-05.1', NULL, 'Kontenverzeichnis', NULL, 'Alle im Unternehmen verwalteten Konten werden in einem gepflegten Verzeichnis geführt. IG1.'),
  ('CIS-05.2', NULL, 'Eindeutige Passwörter', NULL, 'Für jeden Unternehmenswert werden eigene, nicht wiederverwendete Passwörter genutzt. IG1.'),
  ('CIS-05.3', NULL, 'Deaktivierung ruhender Konten', NULL, 'Konten, die 45 Tage lang nicht genutzt wurden, werden gelöscht oder deaktiviert. IG1.'),
  ('CIS-05.4', NULL, 'Beschränkung von Administratorrechten', NULL, 'Administratorrechte werden nur über dedizierte Administratorkonten vergeben. IG2.'),
  ('CIS-05.5', NULL, 'Verzeichnis der Dienstkonten', NULL, 'Dienstkonten werden in einem gepflegten Verzeichnis geführt. IG2.'),
  ('CIS-05.6', NULL, 'Zentrale Kontenverwaltung', NULL, 'Konten werden zentral über einen Verzeichnis- oder Identitätsdienst verwaltet. IG2.'),
  ('CIS-06.1', NULL, 'Prozess zur Vergabe von Zugriffen', NULL, 'Für die Vergabe von Zugriffen besteht ein festgelegter Prozess, der eingehalten wird. IG1.'),
  ('CIS-06.2', NULL, 'Prozess zum Entzug von Zugriffen', NULL, 'Für den Entzug von Zugriffen besteht ein festgelegter Prozess, der eingehalten wird. IG1.'),
  ('CIS-06.3', NULL, 'MFA für extern erreichbare Anwendungen', NULL, 'Alle von außen erreichbaren Anwendungen des Unternehmens oder von Drittanbietern verlangen MFA. IG1.'),
  ('CIS-06.4', NULL, 'MFA für Netzwerk-Fernzugriff', NULL, 'Fernzugriffe auf das Netz erfordern MFA. IG1.'),
  ('CIS-06.5', NULL, 'MFA für administrativen Zugriff', NULL, 'Alle Konten mit administrativem Zugriff erfordern MFA. IG1.'),
  ('CIS-06.6', NULL, 'Verzeichnis der Authentisierungs- und Autorisierungssysteme', NULL, 'Die eingesetzten Authentisierungs- und Autorisierungssysteme werden in einem gepflegten Verzeichnis geführt. IG2.'),
  ('CIS-06.7', NULL, 'Zentrale Zugriffssteuerung', NULL, 'Der Zugriff auf alle Unternehmenswerte wird zentral über einen Verzeichnisdienst oder SSO-Anbieter gesteuert. IG2.'),
  ('CIS-06.8', NULL, 'Rollenbasierte Zugriffssteuerung', NULL, 'Zugriffsrechte werden über Rollen vergeben (RBAC); die Rollenzuordnung wird festgelegt und gepflegt. IG2.'),
  ('CIS-07.1', NULL, 'Prozess für Schwachstellenmanagement', NULL, 'Für Unternehmenswerte besteht ein dokumentierter, gepflegter Prozess zum Umgang mit Schwachstellen. IG1.'),
  ('CIS-07.2', NULL, 'Prozess zur Behebung', NULL, 'Eine risikobasierte Strategie zur Behebung von Schwachstellen ist in einem Prozess dokumentiert und wird gepflegt. IG1.'),
  ('CIS-07.3', NULL, 'Automatisiertes Patch-Management für Betriebssysteme', NULL, 'Betriebssystem-Updates auf Unternehmenswerten werden über automatisiertes Patch-Management eingespielt. IG1.'),
  ('CIS-07.4', NULL, 'Automatisiertes Patch-Management für Anwendungen', NULL, 'Anwendungsupdates auf Unternehmenswerten werden über automatisiertes Patch-Management eingespielt. IG1.'),
  ('CIS-07.5', NULL, 'Automatisierte Schwachstellenscans interner Werte', NULL, 'Interne Unternehmenswerte werden mindestens vierteljährlich automatisiert auf Schwachstellen gescannt. IG2.'),
  ('CIS-07.6', NULL, 'Automatisierte Schwachstellenscans extern erreichbarer Werte', NULL, 'Von außen erreichbare Unternehmenswerte werden automatisiert auf Schwachstellen gescannt. IG2.'),
  ('CIS-07.7', NULL, 'Behebung erkannter Schwachstellen', NULL, 'Erkannte Schwachstellen in Software werden mit Prozessen und Werkzeugen behoben. IG2.'),
  ('CIS-08.1', NULL, 'Prozess für die Verwaltung von Audit-Protokollen', NULL, 'Für den Umgang mit Audit-Protokollen besteht ein festgelegter, gepflegter Prozess. IG1.'),
  ('CIS-08.2', NULL, 'Erfassung von Audit-Protokollen', NULL, 'Audit-Protokolle der Unternehmenswerte werden gesammelt. IG1.'),
  ('CIS-08.3', NULL, 'Ausreichender Speicher für Audit-Protokolle', NULL, 'Es steht genügend Speicherkapazität bereit, damit keine Protokolldaten verloren gehen. IG1.'),
  ('CIS-08.4', NULL, 'Einheitliche Zeitsynchronisation', NULL, 'Alle Unternehmenswerte synchronisieren ihre Uhrzeit nach einem einheitlichen Verfahren. IG2.'),
  ('CIS-08.5', NULL, 'Detaillierte Audit-Protokolle', NULL, 'Für Unternehmenswerte mit sensiblen Daten wird eine detaillierte Protokollierung eingerichtet. IG2.'),
  ('CIS-08.6', NULL, 'Protokollierung von DNS-Abfragen', NULL, 'DNS-Abfragen auf Unternehmenswerten werden protokolliert. IG2.'),
  ('CIS-08.7', NULL, 'Protokollierung von URL-Aufrufen', NULL, 'URL-Aufrufe auf Unternehmenswerten werden protokolliert. IG2.'),
  ('CIS-08.8', NULL, 'Protokollierung von Kommandozeilenbefehlen', NULL, 'Auf der Kommandozeile ausgeführte Befehle werden protokolliert. IG2.'),
  ('CIS-08.9', NULL, 'Zentralisierung von Audit-Protokollen', NULL, 'Erfassung und Aufbewahrung von Audit-Protokollen erfolgen soweit möglich zentral. IG2.'),
  ('CIS-08.10', NULL, 'Aufbewahrung von Audit-Protokollen', NULL, 'Audit-Protokolle aller Unternehmenswerte werden mindestens 90 Tage aufbewahrt. IG2.'),
  ('CIS-08.11', NULL, 'Auswertung von Audit-Protokollen', NULL, 'Audit-Protokolle werden ausgewertet, um Anomalien und auffällige Ereignisse zu erkennen. IG2.'),
  ('CIS-08.12', NULL, 'Erfassung von Dienstleister-Protokollen', NULL, 'Protokolle von Dienstleistern werden, soweit möglich, eingesammelt. IG3.'),
  ('CIS-09.1', NULL, 'Nur unterstützte Browser und E-Mail-Clients', NULL, 'Ausführen dürfen nur Browser und E-Mail-Clients, die vollständig vom Hersteller unterstützt werden. IG1.'),
  ('CIS-09.2', NULL, 'DNS-Filterdienste', NULL, 'Auf allen Unternehmenswerten werden DNS-Filterdienste genutzt. IG1.'),
  ('CIS-09.3', NULL, 'Netzbasierte URL-Filter', NULL, 'URL-Filter auf Netzebene werden gepflegt und durchgesetzt. IG2.'),
  ('CIS-09.4', NULL, 'Beschränkung von Browser- und E-Mail-Erweiterungen', NULL, 'Nicht autorisierte oder unnötige Erweiterungen für Browser und E-Mail-Clients werden unterbunden. IG2.'),
  ('CIS-09.5', NULL, 'DMARC einführen', NULL, 'DMARC wird eingesetzt, um das Risiko gefälschter E-Mails zu senken. IG2.'),
  ('CIS-09.6', NULL, 'Blockieren unnötiger Dateitypen', NULL, 'Nicht benötigte Dateitypen werden am E-Mail-Gateway des Unternehmens abgewiesen. IG2.'),
  ('CIS-09.7', NULL, 'Malware-Schutz auf E-Mail-Servern', NULL, 'E-Mail-Server werden mit Malware-Schutz wie Anhangscans oder Sandboxing ausgestattet und dieser wird gepflegt. IG3.'),
  ('CIS-10.1', NULL, 'Anti-Malware-Software', NULL, 'Auf allen Unternehmenswerten ist Anti-Malware-Software installiert und wird gepflegt. IG1.'),
  ('CIS-10.2', NULL, 'Automatische Signaturaktualisierung', NULL, 'Signaturdateien der Anti-Malware-Software werden automatisch aktualisiert. IG1.'),
  ('CIS-10.3', NULL, 'Autorun und Autoplay für Wechseldatenträger deaktivieren', NULL, 'Die automatische Ausführung von Inhalten auf Wechseldatenträgern wird abgeschaltet. IG1.'),
  ('CIS-10.4', NULL, 'Automatischer Malware-Scan von Wechseldatenträgern', NULL, 'Wechseldatenträger werden automatisch auf Schadsoftware geprüft. IG2.'),
  ('CIS-10.5', NULL, 'Exploit-Schutzfunktionen aktivieren', NULL, 'Funktionen zum Schutz gegen Exploits werden auf Unternehmenswerten und in Software eingeschaltet. IG2.'),
  ('CIS-10.6', NULL, 'Zentrale Verwaltung der Anti-Malware-Software', NULL, 'Anti-Malware-Software wird zentral verwaltet. IG2.'),
  ('CIS-10.7', NULL, 'Verhaltensbasierte Anti-Malware-Software', NULL, 'Es wird Anti-Malware-Software eingesetzt, die Schadsoftware anhand ihres Verhaltens erkennt. IG2.'),
  ('CIS-11.1', NULL, 'Prozess zur Datenwiederherstellung', NULL, 'Für die Wiederherstellung von Daten besteht ein festgelegter, gepflegter Prozess. IG1.'),
  ('CIS-11.2', NULL, 'Automatisierte Datensicherungen', NULL, 'Die betroffenen Unternehmenswerte werden automatisiert gesichert. IG1.'),
  ('CIS-11.3', NULL, 'Schutz der Sicherungsdaten', NULL, 'Sicherungsdaten erhalten denselben Schutz wie die Originaldaten. IG2.'),
  ('CIS-11.4', NULL, 'Isolierte Kopie der Sicherungsdaten', NULL, 'Eine isolierte Kopie der Sicherungsdaten wird vorgehalten, z. B. offline, lokal oder in einer abgeschotteten Cloud. IG2.'),
  ('CIS-11.5', NULL, 'Test der Datenwiederherstellung', NULL, 'Die Wiederherstellung aus Sicherungen wird mindestens vierteljährlich getestet. IG2.'),
  ('CIS-12.1', NULL, 'Aktuelle Netzinfrastruktur', NULL, 'Die Netzinfrastruktur wird mit Sicherheitspatches auf aktuellem Stand gehalten. IG1.'),
  ('CIS-12.2', NULL, 'Sichere Netzarchitektur', NULL, 'Die Organisation legt eine sichere Netzarchitektur mit Segmentierung und Funktionstrennung fest und hält sie aktuell. IG2.'),
  ('CIS-12.3', NULL, 'Sichere Verwaltung der Netzinfrastruktur', NULL, 'Die Netzinfrastruktur wird sicher verwaltet, mit versionierter Konfiguration und Zugriff nur über sichere Protokolle. IG2.'),
  ('CIS-12.4', NULL, 'Architekturdiagramme', NULL, 'Diagramme der Netzarchitektur werden erstellt und aktuell gehalten. IG2.'),
  ('CIS-12.5', NULL, 'Zentrale Netzwerk-Authentisierung, -Autorisierung und -Protokollierung (AAA)', NULL, 'AAA-Funktionen für das Netz werden zentral bereitgestellt. IG2.'),
  ('CIS-12.6', NULL, 'Sichere Protokolle für Netzverwaltung und Kommunikation', NULL, 'Für Netzverwaltung und Kommunikation werden sichere Protokolle eingesetzt (z. B. 802.1X, WPA2-Enterprise). IG2.'),
  ('CIS-12.7', NULL, 'VPN und AAA-Anbindung für entfernte Geräte', NULL, 'Entfernte Geräte leiten ihren Datenverkehr über die AAA-Infrastruktur des Unternehmens. IG2.'),
  ('CIS-12.8', NULL, 'Dedizierte Rechner für administrative Tätigkeiten', NULL, 'Administratoren erledigen administrative Aufgaben auf eigens dafür vorgesehenen Arbeitsplätzen. IG3.'),
  ('CIS-13.1', NULL, 'Zentrale Alarmierung bei Sicherheitsereignissen', NULL, 'Alarme zu Sicherheitsereignissen aller Unternehmenswerte laufen zentral zusammen. IG2.'),
  ('CIS-13.2', NULL, 'Hostbasierte Angriffserkennung', NULL, 'Es wird ein hostbasiertes System zur Angriffserkennung (HIDS) eingesetzt. IG2.'),
  ('CIS-13.3', NULL, 'Netzbasierte Angriffserkennung', NULL, 'Es wird ein netzbasiertes System zur Angriffserkennung (NIDS) eingesetzt. IG2.'),
  ('CIS-13.4', NULL, 'Filterung zwischen Netzsegmenten', NULL, 'Der Datenverkehr zwischen Netzsegmenten wird, wo sinnvoll, gefiltert. IG2.'),
  ('CIS-13.5', NULL, 'Zugriffssteuerung für entfernte Werte', NULL, 'Der Zugriff von Werten, die sich aus der Ferne mit Unternehmensressourcen verbinden, wird gesteuert. IG2.'),
  ('CIS-13.6', NULL, 'Erfassung von Netzwerkfluss-Protokollen', NULL, 'Flussdaten bzw. Netzwerkverkehr von Netzwerkgeräten werden erfasst, ausgewertet und für Alarme genutzt. IG2.'),
  ('CIS-13.7', NULL, 'Hostbasierte Angriffsverhinderung', NULL, 'Es wird ein hostbasiertes System zur Angriffsverhinderung (HIPS) eingesetzt. IG3.'),
  ('CIS-13.8', NULL, 'Netzbasierte Angriffsverhinderung', NULL, 'Es wird ein netzbasiertes System zur Angriffsverhinderung (NIPS) eingesetzt. IG3.'),
  ('CIS-13.9', NULL, 'Zugriffssteuerung auf Portebene', NULL, 'Der Netzzugang wird auf Portebene gesteuert, etwa mit 802.1X oder vergleichbaren Verfahren. IG3.'),
  ('CIS-13.10', NULL, 'Filterung auf Anwendungsebene', NULL, 'Am vom Unternehmen festgelegten Perimeter wird Datenverkehr auf Anwendungsebene gefiltert. IG3.'),
  ('CIS-13.11', NULL, 'Feinjustierung der Alarmschwellen', NULL, 'Die Schwellenwerte für Ereignisse im SIEM werden regelmäßig angepasst. IG3.'),
  ('CIS-14.1', NULL, 'Programm zur Sicherheitssensibilisierung', NULL, 'Die Organisation betreibt ein gepflegtes Programm zur Sensibilisierung für Informationssicherheit. IG1.'),
  ('CIS-14.2', NULL, 'Schulung zum Erkennen von Social Engineering', NULL, 'Beschäftigte lernen, Social-Engineering-Angriffe wie Phishing, Pretexting oder Tailgating zu erkennen. IG1.'),
  ('CIS-14.3', NULL, 'Schulung zu bewährten Authentisierungspraktiken', NULL, 'Beschäftigte werden zu guter Authentisierungspraxis geschult, etwa MFA und starke Passwörter. IG1.'),
  ('CIS-14.4', NULL, 'Schulung zum Umgang mit Daten', NULL, 'Beschäftigte lernen, sensible Daten zu erkennen und richtig zu speichern, zu übermitteln, zu archivieren und zu vernichten. IG2.'),
  ('CIS-14.5', NULL, 'Schulung zu Ursachen unbeabsichtigter Datenpreisgabe', NULL, 'Beschäftigte werden darüber aufgeklärt, wodurch Daten unbeabsichtigt offengelegt werden können. IG1.'),
  ('CIS-14.6', NULL, 'Schulung zum Erkennen und Melden von Sicherheitsvorfällen', NULL, 'Beschäftigte lernen, mögliche Sicherheitsvorfälle zu erkennen und zu melden. IG1.'),
  ('CIS-14.7', NULL, 'Schulung zum Erkennen fehlender Sicherheitsupdates', NULL, 'Beschäftigte lernen zu erkennen und zu melden, wenn auf ihren Geräten Sicherheitsupdates fehlen. IG1.'),
  ('CIS-14.8', NULL, 'Schulung zu Risiken unsicherer Netze', NULL, 'Beschäftigte werden über die Gefahren aufgeklärt, die mit der Nutzung unsicherer Netze wie öffentlichem WLAN verbunden sind. IG1.'),
  ('CIS-14.9', NULL, 'Rollenspezifische Sensibilisierung und Kompetenzschulung', NULL, 'Für bestimmte Rollen (z. B. Entwickler, Administratoren, Führungskräfte) gibt es zugeschnittene Sicherheitsschulungen. IG2.'),
  ('CIS-15.1', NULL, 'Verzeichnis der Dienstleister', NULL, 'Die eingesetzten Dienstleister werden in einem gepflegten Verzeichnis geführt. IG1.'),
  ('CIS-15.2', NULL, 'Richtlinie zur Steuerung von Dienstleistern', NULL, 'Die Organisation legt eine Richtlinie für die Steuerung von Dienstleistern fest und hält sie aktuell. IG1.'),
  ('CIS-15.3', NULL, 'Klassifizierung von Dienstleistern', NULL, 'Dienstleister werden nach Sensibilität und Umfang der Daten sowie nach Verfügbarkeitsanforderungen eingestuft. IG2.'),
  ('CIS-15.4', NULL, 'Sicherheitsanforderungen in Dienstleisterverträgen', NULL, 'Verträge mit Dienstleistern enthalten Sicherheitsanforderungen. IG2.'),
  ('CIS-15.5', NULL, 'Bewertung von Dienstleistern', NULL, 'Dienstleister werden in einem Rhythmus bewertet, der ihrer Einstufung entspricht. IG3.'),
  ('CIS-15.6', NULL, 'Überwachung von Dienstleistern', NULL, 'Es wird überwacht, ob Dienstleister die Richtlinie zur Dienstleistersteuerung einhalten. IG3.'),
  ('CIS-15.7', NULL, 'Sichere Beendigung von Dienstleisterbeziehungen', NULL, 'Bei Vertragsende werden Dienstleister geordnet und sicher abgelöst. IG3.'),
  ('CIS-16.1', NULL, 'Prozess für sichere Anwendungsentwicklung', NULL, 'Für die Anwendungsentwicklung besteht ein festgelegter, gepflegter Prozess mit Sicherheitsvorgaben. IG2.'),
  ('CIS-16.2', NULL, 'Prozess für die Annahme und Behandlung von Softwareschwachstellen', NULL, 'Ein gepflegter Prozess regelt, wie gemeldete Softwareschwachstellen entgegengenommen und behandelt werden. IG2.'),
  ('CIS-16.3', NULL, 'Ursachenanalyse bei Sicherheitsschwachstellen', NULL, 'Für Sicherheitsschwachstellen wird eine Ursachenanalyse durchgeführt. IG2.'),
  ('CIS-16.4', NULL, 'Inventar der Drittanbieter-Softwarekomponenten', NULL, 'Für selbst entwickelte Software wird eine Stückliste der Softwarekomponenten (SBOM) geführt. IG2.'),
  ('CIS-16.5', NULL, 'Aktuelle und vertrauenswürdige Drittanbieter-Komponenten', NULL, 'Es werden nur aktuelle und vertrauenswürdige Softwarekomponenten von Drittanbietern verwendet. IG2.'),
  ('CIS-16.6', NULL, 'Bewertungssystem für den Schweregrad von Anwendungsschwachstellen', NULL, 'Ein Bewertungssystem samt Prozess zur Einstufung des Schweregrads von Softwareschwachstellen wird gepflegt. IG2.'),
  ('CIS-16.7', NULL, 'Standardvorlagen zur Härtung der Anwendungsinfrastruktur', NULL, 'Für die Anwendungsinfrastruktur werden standardisierte Härtungsvorlagen genutzt. IG2.'),
  ('CIS-16.8', NULL, 'Trennung von Produktiv- und Nicht-Produktivsystemen', NULL, 'Produktivsysteme werden von Entwicklungs- und Testsystemen getrennt. IG2.'),
  ('CIS-16.9', NULL, 'Schulung von Entwicklern in Anwendungssicherheit und sicherer Programmierung', NULL, 'Entwickler werden in sicherer Programmierung geschult. IG2.'),
  ('CIS-16.10', NULL, 'Sichere Entwurfsprinzipien in Anwendungsarchitekturen', NULL, 'Beim Entwurf von Anwendungsarchitekturen werden Prinzipien der sicheren Gestaltung angewandt. IG2.'),
  ('CIS-16.11', NULL, 'Geprüfte Module für Sicherheitskomponenten', NULL, 'Für Sicherheitsfunktionen wie Authentisierung, Verschlüsselung oder Protokollierung werden bewährte, geprüfte Module oder Dienste genutzt. IG2.'),
  ('CIS-16.12', NULL, 'Sicherheitsprüfungen auf Code-Ebene', NULL, 'In der CI-Pipeline laufen Sicherheitsprüfungen des Codes, etwa SAST und SCA. IG3.'),
  ('CIS-16.13', NULL, 'Penetrationstests von Anwendungen', NULL, 'Anwendungen werden Penetrationstests unterzogen. IG3.'),
  ('CIS-16.14', NULL, 'Bedrohungsmodellierung', NULL, 'Für selbst entwickelte Anwendungen wird eine Bedrohungsmodellierung durchgeführt. IG3.'),
  ('CIS-17.1', NULL, 'Benennung von Personal für die Vorfallbehandlung', NULL, 'Für die Behandlung von Sicherheitsvorfällen werden eine verantwortliche Person und mindestens eine Vertretung benannt. IG1.'),
  ('CIS-17.2', NULL, 'Kontaktdaten für die Meldung von Sicherheitsvorfällen', NULL, 'Eine Kontaktliste interner und externer Stellen für die Meldung von Sicherheitsvorfällen wird gepflegt. IG1.'),
  ('CIS-17.3', NULL, 'Unternehmensweiter Meldeprozess für Vorfälle', NULL, 'Ein gepflegter Ablauf regelt, wie Sicherheitsvorfälle gemeldet werden. IG1.'),
  ('CIS-17.4', NULL, 'Prozess zur Reaktion auf Sicherheitsvorfälle', NULL, 'Ein gepflegter Prozess zur Vorfallreaktion regelt Rollen, Compliance-Anforderungen und Kommunikation. IG2.'),
  ('CIS-17.5', NULL, 'Zuweisung zentraler Rollen und Verantwortlichkeiten', NULL, 'Rollen und Verantwortlichkeiten für die Vorfallreaktion (z. B. Einsatzleitung, Kommunikation) werden festgelegt. IG2.'),
  ('CIS-17.6', NULL, 'Kommunikationswege während der Vorfallreaktion', NULL, 'Für die Vorfallreaktion werden vom regulären Netz unabhängige Kommunikationswege festgelegt. IG2.'),
  ('CIS-17.7', NULL, 'Regelmäßige Übungen zur Vorfallreaktion', NULL, 'Die Vorfallreaktion wird regelmäßig geübt, etwa als Planspiel oder technische Übung. IG2.'),
  ('CIS-17.8', NULL, 'Nachbetrachtung von Vorfällen', NULL, 'Nach Sicherheitsvorfällen werden Nachbetrachtungen durchgeführt und Erkenntnisse festgehalten (Lessons Learned). IG2.'),
  ('CIS-17.9', NULL, 'Schwellenwerte für Sicherheitsvorfälle', NULL, 'Schwellenwerte, ab denen ein Ereignis als Sicherheitsvorfall gilt, werden festgelegt und gepflegt. IG3.'),
  ('CIS-18.1', NULL, 'Programm für Penetrationstests', NULL, 'Die Organisation betreibt ein Penetrationstest-Programm, das zu ihrer Größe, Komplexität und Reife passt. IG2.'),
  ('CIS-18.2', NULL, 'Regelmäßige externe Penetrationstests', NULL, 'Externe Penetrationstests werden in regelmäßigen Abständen durchgeführt. IG2.'),
  ('CIS-18.3', NULL, 'Behebung von Feststellungen aus Penetrationstests', NULL, 'Feststellungen aus Penetrationstests werden nach Risiko und Priorität behoben. IG2.'),
  ('CIS-18.4', NULL, 'Validierung der Sicherheitsmaßnahmen', NULL, 'Nach der Behebung von Pentest-Feststellungen wird die Wirksamkeit der Sicherheitsmaßnahmen überprüft. IG3.'),
  ('CIS-18.5', NULL, 'Regelmäßige interne Penetrationstests', NULL, 'Interne Penetrationstests werden entsprechend den Programmvorgaben durchgeführt, mindestens jährlich. IG3.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'cis_controls_v8'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));

-- eu_ai_act (63 entries)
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

-- eu_dora (53 entries)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('DORA-I', NULL, 'Allgemeine Bestimmungen', NULL, 'Kapitel I — Gegenstand, Anwendungsbereich, Begriffsbestimmungen und Grundsatz der Verhältnismäßigkeit (Art. 1–4).'),
  ('DORA-I.1', NULL, 'Gegenstand (Art. 1)', NULL, 'Legt einheitliche Anforderungen an die Sicherheit der Netz- und Informationssysteme fest, die die Geschäftsprozesse von Finanzunternehmen unterstützen, einschließlich IKT-Risikomanagement, Meldung von Vorfällen, Testen der Resilienz und Management des IKT-Drittparteienrisikos.'),
  ('DORA-I.2', NULL, 'Anwendungsbereich (Art. 2)', NULL, 'Gilt für Kreditinstitute, Zahlungsinstitute, Wertpapierfirmen, Versicherungsunternehmen, Anbieter von Krypto-Dienstleistungen, Zentralverwahrer, Transaktionsregister und weitere Finanzunternehmen.'),
  ('DORA-I.3', NULL, 'Begriffsbestimmungen (Art. 3)', NULL, 'Begriffsbestimmungen unter anderem für digitale operationale Resilienz, IKT-Risiko, IKT-System, Netz- und Informationssystem, IKT-Drittdienstleister, IKT-bezogener Vorfall sowie kritische oder wichtige Funktion.'),
  ('DORA-I.4', NULL, 'Grundsatz der Verhältnismäßigkeit (Art. 4)', NULL, 'Finanzunternehmen setzen IKT-Risikomanagementrahmen um, die ihrer Größe, der Art, dem Umfang und der Komplexität ihrer Dienstleistungen, Tätigkeiten und Geschäfte sowie ihrem Gesamtrisikoprofil angemessen sind.'),
  ('DORA-II', NULL, 'IKT-Risikomanagement', NULL, 'Kapitel II — IKT-Risikomanagementrahmen, Governance, Identifizierung, Schutz, Erkennung, Reaktion und Wiederherstellung (Art. 5–16).'),
  ('DORA-II.5', NULL, 'Governance und Organisation (Art. 5)', NULL, 'Das Leitungsorgan legt den IKT-Risikomanagementrahmen fest, genehmigt und überwacht ihn und trägt die Verantwortung dafür; es bestimmt Rollen und Verantwortlichkeiten, legt die Risikotoleranz fest und genehmigt die IKT-Geschäftsfortführungsleitlinie.'),
  ('DORA-II.5a', NULL, 'Schulungen zum IKT-Risikomanagement (Art. 5 Abs. 4)', NULL, 'Die Mitglieder des Leitungsorgans verfügen über ausreichende Kenntnisse und Fähigkeiten, um IKT-Risiken zu verstehen und zu bewerten, und nehmen dazu regelmäßig an spezifischen Schulungen teil.'),
  ('DORA-II.6', NULL, 'IKT-Risikomanagementrahmen (Art. 6)', NULL, 'Finanzunternehmen verfügen über einen soliden, umfassenden und gut dokumentierten IKT-Risikomanagementrahmen mit Strategien, Leitlinien, Verfahren, Protokollen und Tools. Eine jährliche Überprüfung und Prüfung ist erforderlich.'),
  ('DORA-II.6a', NULL, 'Funktion für das IKT-Risikomanagement (Art. 6 Abs. 4)', NULL, 'Die Verantwortung für das Management und die Überwachung des IKT-Risikos wird einer Kontrollfunktion mit ausreichender Unabhängigkeit übertragen. Es gilt das Modell der drei Verteidigungslinien oder ein gleichwertiges Modell.'),
  ('DORA-II.7', NULL, 'IKT-Systeme, -Protokolle und -Tools (Art. 7)', NULL, 'Finanzunternehmen nutzen und pflegen aktuelle IKT-Systeme, -Protokolle und -Tools, die dem Umfang ihrer Geschäftstätigkeit angemessen sind und kritische oder wichtige Funktionen ausreichend unterstützen.'),
  ('DORA-II.8', NULL, 'Identifizierung (Art. 8)', NULL, 'Finanzunternehmen identifizieren, klassifizieren und dokumentieren alle IKT-gestützten Unternehmensfunktionen, Informations- und IKT-Assets und Ressourcen, auch solche von Drittdienstleistern, und führen mindestens jährlich Risikobewertungen durch.'),
  ('DORA-II.8a', NULL, 'Inventar der IKT-Assets (Art. 8 Abs. 1)', NULL, 'Finanzunternehmen identifizieren und dokumentieren alle IKT-Assets, klassifizieren sie nach Kritikalität und erfassen die Konfigurationsabhängigkeiten, auch zu IKT-Drittdienstleistern.'),
  ('DORA-II.9', NULL, 'Schutz und Prävention (Art. 9)', NULL, 'Finanzunternehmen verfügen über IKT-Sicherheitsleitlinien, -verfahren, -protokolle und -tools, die Resilienz, Kontinuität und Verfügbarkeit der IKT-Systeme gewährleisten, einschließlich Netzsegmentierung und starker Authentifizierung.'),
  ('DORA-II.9a', NULL, 'Zugriffsmanagement und Authentifizierung (Art. 9 Abs. 4)', NULL, 'Finanzunternehmen setzen auf einschlägigen Standards beruhende starke Authentifizierungsmechanismen, dedizierte Kontrollsysteme und Schutzmaßnahmen für kryptografische Schlüssel um.'),
  ('DORA-II.10', NULL, 'Erkennung (Art. 10)', NULL, 'Finanzunternehmen verfügen über Mechanismen, um anomale Aktivitäten, Leistungsprobleme im IKT-Netzwerk und IKT-bezogene Vorfälle umgehend zu erkennen, mit mehreren Kontrollebenen und festgelegten Alarmschwellen.'),
  ('DORA-II.11', NULL, 'Reaktion und Wiederherstellung (Art. 11)', NULL, 'Finanzunternehmen richten eine umfassende IKT-Geschäftsfortführungsleitlinie mit Reaktions- und Wiederherstellungsplänen für schwere Störungsszenarien ein und legen für jede kritische Funktion RTO und RPO fest.'),
  ('DORA-II.12', NULL, 'Backup-Richtlinien und -Verfahren (Art. 12)', NULL, 'Finanzunternehmen pflegen Richtlinien für Datensicherung und Wiederherstellung und testen diese regelmäßig. Die Wiederherstellung darf weder die Sicherheit noch die Integrität der Systeme oder die Vertraulichkeit der Daten gefährden.'),
  ('DORA-II.13', NULL, 'Lernprozesse und Weiterentwicklung (Art. 13)', NULL, 'Finanzunternehmen sammeln Informationen über Schwachstellen, Cyberbedrohungen und Vorfälle, analysieren deren Auswirkungen und leiten Erkenntnisse daraus ab. Nach schwerwiegenden Störungen werden Überprüfungen nach dem Vorfall durchgeführt.'),
  ('DORA-II.14', NULL, 'Kommunikation (Art. 14)', NULL, 'Finanzunternehmen verfügen über Kommunikationspläne für die verantwortungsvolle Offenlegung IKT-bezogener Vorfälle oder schwerwiegender Schwachstellen gegenüber Kunden, Gegenparteien, der Öffentlichkeit und den zuständigen Behörden.'),
  ('DORA-II.16', NULL, 'Vereinfachter IKT-Risikomanagementrahmen (Art. 16)', NULL, 'Bestimmte kleine und nicht verflochtene Unternehmen können einen vereinfachten IKT-Risikomanagementrahmen anwenden und dabei einen verhältnismäßigen, aber soliden und dokumentierten Ansatz verfolgen.'),
  ('DORA-III', NULL, 'Behandlung IKT-bezogener Vorfälle', NULL, 'Kapitel III — Klassifizierung, Behandlung, Meldung und Benachrichtigung bei IKT-bezogenen Vorfällen (Art. 17–23).'),
  ('DORA-III.17', NULL, 'Prozess für die Behandlung IKT-bezogener Vorfälle (Art. 17)', NULL, 'Finanzunternehmen legen einen Prozess für die Behandlung IKT-bezogener Vorfälle fest, richten ihn ein und setzen ihn um, um Vorfälle zu erkennen, zu behandeln und zu melden, einschließlich Frühwarnindikatoren, Kategorisierung und Rollenzuweisung.'),
  ('DORA-III.18', NULL, 'Klassifizierung IKT-bezogener Vorfälle (Art. 18)', NULL, 'Finanzunternehmen klassifizieren Vorfälle anhand der Zahl der betroffenen Kunden, der Dauer, der geografischen Ausbreitung, der Datenverluste, der Kritikalität der betroffenen Dienste und der wirtschaftlichen Auswirkungen.'),
  ('DORA-III.19', NULL, 'Meldung schwerwiegender IKT-bezogener Vorfälle (Art. 19)', NULL, 'Finanzunternehmen melden schwerwiegende IKT-bezogene Vorfälle den zuständigen Behörden innerhalb der vorgeschriebenen Fristen mit Erstmeldung, Zwischenbericht und Abschlussbericht.'),
  ('DORA-III.19a', NULL, 'Meldefristen (Art. 19 Abs. 4)', NULL, 'Erstmeldung innerhalb von 4 Stunden nach Einstufung als schwerwiegender Vorfall und spätestens 24 Stunden nach Erkennung. Zwischenbericht innerhalb von 72 Stunden. Abschlussbericht innerhalb eines Monats einschließlich Ursachenanalyse.'),
  ('DORA-III.19b', NULL, 'Freiwillige Meldung erheblicher Cyberbedrohungen (Art. 19 Abs. 2)', NULL, 'Finanzunternehmen können den zuständigen Behörden erhebliche Cyberbedrohungen freiwillig melden, wenn sie diese für das Finanzsystem, die Dienstnutzer oder die Kunden für relevant halten.'),
  ('DORA-III.20', NULL, 'Harmonisierung der Meldungen (Art. 20)', NULL, 'Die ESA entwickeln gemeinsame technische Regulierungsstandards für Inhalt, Fristen und Vorlagen der Meldungen schwerwiegender IKT-bezogener Vorfälle und erheblicher Cyberbedrohungen.'),
  ('DORA-III.21', NULL, 'Zentralisierung der Meldungen (Art. 21)', NULL, 'Die ESA prüfen die Durchführbarkeit einer Zentralisierung der Meldungen schwerwiegender IKT-bezogener Vorfälle über einen einzigen EU-Knotenpunkt (EU-Hub).'),
  ('DORA-III.22', NULL, 'Rückmeldungen der Aufsichtsbehörden (Art. 22)', NULL, 'Die zuständige Behörde gibt dem Finanzunternehmen nach der Erstmeldung eine Rückmeldung oder Orientierungshilfe, insbesondere wenn der Vorfall eine systemische Dimension hat.'),
  ('DORA-IV', NULL, 'Testen der digitalen operationalen Resilienz', NULL, 'Kapitel IV — Programm, Tools und TLPT für das Testen der digitalen operationalen Resilienz (Art. 24–27).'),
  ('DORA-IV.24', NULL, 'Allgemeine Anforderungen an das Testen (Art. 24)', NULL, 'Finanzunternehmen richten ein solides und umfassendes Programm für das Testen der digitalen operationalen Resilienz als integralen Bestandteil des IKT-Risikomanagementrahmens ein, pflegen und überprüfen es.'),
  ('DORA-IV.25', NULL, 'Testen von IKT-Tools und -Systemen (Art. 25)', NULL, 'Die Tests umfassen, soweit durchführbar, Schwachstellenbewertungen, Bewertungen der Netzwerksicherheit, szenariobasierte Tests, Leistungstests, End-to-End-Tests, Penetrationstests und Quellcodeprüfungen.'),
  ('DORA-IV.26', NULL, 'Bedrohungsorientierte Penetrationstests — TLPT (Art. 26)', NULL, 'Von den zuständigen Behörden bestimmte Finanzunternehmen führen mindestens alle 3 Jahre TLPT durch, die kritische oder wichtige Funktionen auf Live-Produktionssystemen abdecken und dem TIBER-EU-Rahmen folgen.'),
  ('DORA-IV.26a', NULL, 'Gepoolte Tests (Art. 26 Abs. 4)', NULL, 'Fällt ein IKT-Drittdienstleister in den Umfang eines TLPT, stellt das Finanzunternehmen dessen Beteiligung sicher. Gepoolte Tests gemeinsam genutzter Dienste können zugelassen werden.'),
  ('DORA-IV.27', NULL, 'Anforderungen an Tester (Art. 27)', NULL, 'TLPT werden von Testern mit höchster Eignung und gutem Ruf durchgeführt, die über angemessene technische und organisatorische Fähigkeiten, Zertifizierungen und eine Berufshaftpflichtversicherung verfügen.'),
  ('DORA-V', NULL, 'Management des IKT-Drittparteienrisikos', NULL, 'Kapitel V — Wesentliche Grundsätze, Vertragsbestimmungen, Überwachung kritischer Dienstleister und Ausstiegsstrategien (Art. 28–44).'),
  ('DORA-V.28', NULL, 'Allgemeine Prinzipien (Art. 28)', NULL, 'Finanzunternehmen managen das IKT-Drittparteienrisiko als integralen Bestandteil des IKT-Risikos in ihrem Rahmen und führen ein Register aller vertraglichen Vereinbarungen mit IKT-Drittdienstleistern.'),
  ('DORA-V.28a', NULL, 'Informationsregister (Art. 28 Abs. 3)', NULL, 'Finanzunternehmen führen und aktualisieren ein Register aller vertraglichen Vereinbarungen über IKT-Dienstleistungen und unterscheiden dabei die Vereinbarungen, die kritische oder wichtige Funktionen abdecken.'),
  ('DORA-V.28b', NULL, 'Strategie für das IKT-Drittparteienrisiko (Art. 28 Abs. 2)', NULL, 'Finanzunternehmen beschließen eine Strategie für das IKT-Drittparteienrisiko und überprüfen sie regelmäßig, einschließlich einer Leitlinie für die Nutzung von IKT-Dienstleistungen, die kritische oder wichtige Funktionen unterstützen.'),
  ('DORA-V.29', NULL, 'Vorläufige Bewertung und Konzentrationsrisiko (Art. 29)', NULL, 'Vor Abschluss einer vertraglichen Vereinbarung ermitteln und bewerten Finanzunternehmen alle relevanten Risiken, einschließlich der Frage, ob die Vereinbarung zu einem IKT-Konzentrationsrisiko führen kann.'),
  ('DORA-V.30', NULL, 'Wesentliche Vertragsbestimmungen (Art. 30)', NULL, 'Verträge enthalten Beschreibungen der Funktionen, die Orte der Datenverarbeitung, Bestimmungen zu Verfügbarkeit, Authentizität, Integrität und Vertraulichkeit, Dienstgüte (Service Levels) sowie Kündigungsfristen.'),
  ('DORA-V.30a', NULL, 'Vertragsbestimmungen für kritische Funktionen (Art. 30 Abs. 3)', NULL, 'Bei kritischen Funktionen enthalten Verträge zusätzlich vollständige SLA-Beschreibungen mit quantitativen und qualitativen Leistungszielen, Berichtspflichten sowie Zugangs-, Inspektions- und Prüfungsrechte.'),
  ('DORA-V.30b', NULL, 'Ausstiegsstrategien (Art. 30 Abs. 3 Buchst. f)', NULL, 'Verträge über kritische Funktionen enthalten Ausstiegsstrategien mit angemessenen Übergangszeiträumen, Bestimmungen zur Geschäftsfortführung während des Übergangs und Unterstützung bei der Migration.'),
  ('DORA-V.29b', NULL, 'Unterauslagerung (Art. 29 Abs. 2)', NULL, 'Finanzunternehmen prüfen, ob eine Unterauslagerung kritischer Funktionen die Beaufsichtigung beeinträchtigen würde, und berücksichtigen die Risiken langer oder komplexer Unterauslagerungsketten.'),
  ('DORA-V.28c', NULL, 'Überwachung von Drittparteienvereinbarungen (Art. 28 Abs. 5–6)', NULL, 'Finanzunternehmen überwachen die Leistung der Drittdienstleister fortlaufend durch festgelegte Berichterstattung, regelmäßige Prüfungen und Inspektionen sowie zeitnahe Reaktion auf festgestellte Probleme.'),
  ('DORA-V.31', NULL, 'Einstufung kritischer IKT-Drittdienstleister (Art. 31)', NULL, 'Die ESA stufen IKT-Drittdienstleister als kritisch ein, und zwar anhand der systemischen Auswirkungen eines Ausfalls, des Grads der Substituierbarkeit und der Zahl der abhängigen Finanzunternehmen.'),
  ('DORA-V.33', NULL, 'Überwachungsrahmen für kritische Dienstleister (Art. 33)', NULL, 'Die federführende Überwachungsbehörde beurteilt, ob jeder kritische Dienstleister über umfassende Regeln, Verfahren, Mechanismen und Vorkehrungen zum Management der IKT-Risiken verfügt, die er für Finanzunternehmen darstellt.'),
  ('DORA-V.35', NULL, 'Befugnisse der federführenden Überwachungsbehörde (Art. 35)', NULL, 'Die federführende Überwachungsbehörde kann Informationen anfordern, Untersuchungen und Inspektionen vor Ort durchführen, Empfehlungen zu IKT-Risiken aussprechen und Abhilfepläne verlangen.'),
  ('DORA-VI', NULL, 'Vereinbarungen über den Informationsaustausch', NULL, 'Kapitel VI — Austausch von Informationen und Erkenntnissen über Cyberbedrohungen (Art. 45).'),
  ('DORA-VI.45', NULL, 'Vereinbarungen über den Informationsaustausch (Art. 45)', NULL, 'Finanzunternehmen können untereinander Informationen und Erkenntnisse über Cyberbedrohungen austauschen, einschließlich Kompromittierungsindikatoren, Taktiken, Techniken und Verfahren, Cybersicherheitswarnungen und Konfigurationstools.'),
  ('DORA-VI.45a', NULL, 'Bedingungen für den Informationsaustausch (Art. 45 Abs. 2)', NULL, 'Der Informationsaustausch findet innerhalb vertrauenswürdiger Gemeinschaften statt, wird durch Vertraulichkeitsvereinbarungen geschützt und beachtet das Wettbewerbsrecht. Die Unternehmen teilen den zuständigen Behörden ihre Teilnahme mit.'),
  ('DORA-VI.45b', NULL, 'Datenschutz beim Informationsaustausch (Art. 45 Abs. 4)', NULL, 'Der Informationsaustausch erfolgt im Einklang mit den geltenden Datenschutzvorschriften einschließlich der DSGVO und umfasst Maßnahmen zum Schutz geschäftlich sensibler Informationen.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'eu_dora'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));

-- idw_ps (31 entries)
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

-- owasp_asvs (106 entries)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('V1', NULL, 'Architektur, Design und Bedrohungsmodellierung', NULL, 'Anforderungen an einen sicheren Entwicklungslebenszyklus mit Bedrohungsmodellierung, sicherer Architektur und Sicherheits-Entwurfsmustern.'),
  ('V1.1', NULL, 'Sicherer Softwareentwicklungslebenszyklus', NULL, 'Anforderungen an einen sicheren SDLC mit Bedrohungsmodellierung, Sicherheitsreviews des Designs und Sicherheitstests.'),
  ('V1.2', NULL, 'Authentifizierungsarchitektur', NULL, 'Architekturanforderungen an die Authentifizierung, etwa zentralisierte Authentifizierungsmechanismen.'),
  ('V1.4', NULL, 'Architektur der Zugriffskontrolle', NULL, 'Architekturanforderungen an die Zugriffskontrolle, insbesondere ihre Durchsetzung auf vertrauenswürdigen Serviceschichten.'),
  ('V1.5', NULL, 'Ein- und Ausgabearchitektur', NULL, 'Architekturanforderungen an Eingabevalidierung und Ausgabekodierung auf einer vertrauenswürdigen Serviceschicht.'),
  ('V1.1.1', NULL, 'Einsatz eines sicheren Softwareentwicklungslebenszyklus', NULL, 'Es wird ein sicherer SDLC angewendet, der Sicherheit in allen Entwicklungsphasen berücksichtigt (L2).'),
  ('V1.1.2', NULL, 'Bedrohungsmodellierung bei jeder Designänderung', NULL, 'Bei jeder Designänderung oder Sprintplanung wird eine Bedrohungsmodellierung durchgeführt, um Bedrohungen zu erkennen und Gegenmaßnahmen auszuwählen (L2).'),
  ('V1.1.5', NULL, 'Definition aller Anwendungskomponenten', NULL, 'Alle Anwendungskomponenten sind hinsichtlich der fachlichen und sicherheitsbezogenen Funktionen beschrieben, die sie bereitstellen (L2).'),
  ('V2', NULL, 'Authentifizierung', NULL, 'Anforderungen an die Überprüfung der Identität von Benutzern, Diensten oder Geräten, die auf die Anwendung zugreifen.'),
  ('V2.1', NULL, 'Passwortsicherheit', NULL, 'Anforderungen an die sichere Speicherung von Passwörtern und an Passwortrichtlinien.'),
  ('V2.2', NULL, 'Allgemeine Sicherheit von Authentifikatoren', NULL, 'Anforderungen an die Austauschbarkeit von Authentifikatoren, die Widerstandsfähigkeit gegen Brute-Force-Angriffe und die Erkennung von Standard-Anmeldedaten.'),
  ('V2.1.1', NULL, 'Mindestlänge von 12 Zeichen für Benutzerpasswörter', NULL, 'Von Benutzern festgelegte Passwörter umfassen nach dem Zusammenfassen von Leerzeichen mindestens 12 Zeichen (L1).'),
  ('V2.1.7', NULL, 'Abgleich von Passwörtern mit kompromittierten Passwörtern', NULL, 'Bei der Registrierung eingegebene Passwörter werden gegen eine Liste bekannter kompromittierter Passwörter geprüft (L1).'),
  ('V2.2.1', NULL, 'Wirksame Anti-Automatisierungsmaßnahmen gegen Credential Stuffing', NULL, 'Anti-Automatisierungsmaßnahmen wehren das Testen kompromittierter Anmeldedaten, Brute-Force-Angriffe und Angriffe zur Kontosperrung wirksam ab (L1).'),
  ('V2.8.1', NULL, 'Festgelegte Gültigkeitsdauer zeitbasierter OTPs', NULL, 'Zeitbasierte Einmalpasswörter (OTPs) haben eine festgelegte Gültigkeitsdauer, nach der sie verfallen (L1).'),
  ('V2.9.1', NULL, 'Sichere Speicherung kryptografischer Schlüssel für die Verifizierung', NULL, 'Für die Verifizierung genutzte kryptografische Schlüssel werden sicher gespeichert und vor Offenlegung geschützt (L2).'),
  ('V3', NULL, 'Sitzungsverwaltung', NULL, 'Anforderungen an den sicheren Umgang mit Benutzersitzungen.'),
  ('V3.1', NULL, 'Grundlegende Sicherheit der Sitzungsverwaltung', NULL, 'Anforderungen an die Erzeugung und Handhabung von Sitzungstokens.'),
  ('V3.2', NULL, 'Sitzungsbindung', NULL, 'Anforderungen an die Bindung von Sitzungen, um deren Übernahme (Session Hijacking) zu verhindern.'),
  ('V3.2.1', NULL, 'Neues Sitzungstoken bei der Authentifizierung', NULL, 'Bei der Authentifizierung eines Benutzers wird ein neues Sitzungstoken erzeugt, um Session Fixation zu verhindern (L1).'),
  ('V3.3.1', NULL, 'Ungültigkeit des Sitzungstokens nach Abmeldung und Ablauf', NULL, 'Abmeldung und Ablauf machen das Sitzungstoken ungültig, sodass weder die Zurück-Schaltfläche noch eine nachgelagerte vertrauende Partei eine authentifizierte Sitzung fortsetzen kann (L1).'),
  ('V3.4.1', NULL, 'Secure-Attribut für cookiebasierte Sitzungstokens', NULL, 'Bei cookiebasierten Sitzungstokens ist das Secure-Attribut gesetzt (L1).'),
  ('V3.5.1', NULL, 'Widerruf von OAuth-Tokens durch Benutzer', NULL, 'Benutzer können OAuth-Tokens widerrufen, die Vertrauensbeziehungen zu verknüpften Anwendungen begründen (L2).'),
  ('V3.7.1', NULL, 'Erneute Authentifizierung vor sensiblen Transaktionen', NULL, 'Vor sensiblen Transaktionen oder Kontoänderungen stellt die Anwendung eine vollständige, gültige Anmeldesitzung sicher oder verlangt eine erneute Authentifizierung bzw. eine zusätzliche Verifizierung (L1).'),
  ('V4', NULL, 'Zugriffskontrolle', NULL, 'Anforderungen an die Durchsetzung von Zugriffsrichtlinien auf einer vertrauenswürdigen Serviceschicht.'),
  ('V4.1', NULL, 'Allgemeiner Entwurf der Zugriffskontrolle', NULL, 'Anforderungen an allgemeine Entwurfsprinzipien der Zugriffskontrolle.'),
  ('V4.2', NULL, 'Zugriffskontrolle auf Operationsebene', NULL, 'Anforderungen an die Prüfung, ob Benutzer über die für eine Aktion erforderlichen Berechtigungen verfügen.'),
  ('V4.1.1', NULL, 'Durchsetzung von Zugriffsregeln auf einer vertrauenswürdigen Serviceschicht', NULL, 'Zugriffsregeln werden auf einer vertrauenswürdigen Serviceschicht und nicht auf Clientseite durchgesetzt (L1).'),
  ('V4.1.2', NULL, 'Manipulationsschutz für Attribute der Zugriffskontrolle', NULL, 'Benutzer- und Datenattribute sowie Richtlinieninformationen, auf denen die Zugriffskontrolle beruht, können von Endbenutzern nicht verändert werden (L1).'),
  ('V4.1.3', NULL, 'Prinzip der minimalen Rechtevergabe', NULL, 'Das Prinzip der minimalen Rechte wird umgesetzt: Benutzer erhalten nur Zugriff auf Funktionen, Dateien, URLs, Controller, Dienste und sonstige Ressourcen, für die sie ausdrücklich berechtigt sind (L1).'),
  ('V4.2.1', NULL, 'Schutz sensibler Daten und APIs vor IDOR-Angriffen', NULL, 'Sensible Daten und APIs sind gegen Angriffe über unsichere direkte Objektreferenzen (IDOR) geschützt, die auf das Anlegen, Lesen, Ändern oder Löschen von Datensätzen zielen (L1).'),
  ('V4.3.1', NULL, 'Multi-Faktor-Authentifizierung für Administrationsschnittstellen', NULL, 'Administrationsschnittstellen nutzen eine angemessene Multi-Faktor-Authentifizierung, um unbefugte Nutzung zu verhindern (L1).'),
  ('V5', NULL, 'Validierung, Bereinigung und Kodierung', NULL, 'Anforderungen an Eingabevalidierung, Ausgabekodierung und parametrisierte Abfragen.'),
  ('V5.1', NULL, 'Eingabevalidierung', NULL, 'Anforderungen an eine Positivvalidierung von Eingaben und die Durchsetzung von Datentypen.'),
  ('V5.2', NULL, 'Bereinigung und Sandboxing', NULL, 'Anforderungen an die Bereinigung nicht vertrauenswürdiger HTML-Eingaben und eine sichere Darstellung.'),
  ('V5.1.1', NULL, 'Abwehr von HTTP Parameter Pollution', NULL, 'Die Anwendung ist gegen HTTP-Parameter-Pollution-Angriffe geschützt, insbesondere wenn das Framework nicht nach der Herkunft von Anfrageparametern unterscheidet (L1).'),
  ('V5.2.1', NULL, 'Bereinigung nicht vertrauenswürdiger HTML-Eingaben', NULL, 'Nicht vertrauenswürdige HTML-Eingaben, etwa aus WYSIWYG-Editoren, werden mit einer HTML-Sanitizer-Bibliothek oder einer Framework-Funktion zuverlässig bereinigt (L1).'),
  ('V5.3.1', NULL, 'Kontextgerechte Ausgabekodierung', NULL, 'Die Ausgabekodierung ist auf den jeweiligen Interpreter und Kontext abgestimmt, um XSS zu verhindern (L1).'),
  ('V5.3.4', NULL, 'Parametrisierte Datenbankabfragen', NULL, 'Datenabfragen und Datenbankzugriffe verwenden parametrisierte Abfragen, ORMs oder Entity-Frameworks oder sind auf andere Weise gegen SQL-Injection geschützt (L1).'),
  ('V5.5.1', NULL, 'Integritätsschutz oder Verschlüsselung serialisierter Objekte', NULL, 'Serialisierte Objekte sind durch Integritätsprüfungen oder Verschlüsselung geschützt, um das Einschleusen bösartiger Objekte und Datenmanipulation zu verhindern (L1).'),
  ('V6', NULL, 'Kryptografie im Ruhezustand', NULL, 'Anforderungen an den korrekten Einsatz von Kryptografie zum Schutz sensibler Daten.'),
  ('V6.1', NULL, 'Datenklassifizierung', NULL, 'Anforderungen an die Klassifizierung von Daten, damit angemessene Schutzmaßnahmen angewendet werden.'),
  ('V6.2', NULL, 'Algorithmen', NULL, 'Anforderungen an den Einsatz zugelassener und aktueller kryptografischer Algorithmen.'),
  ('V6.1.1', NULL, 'Verschlüsselte Speicherung regulierter personenbezogener Daten', NULL, 'Regulierte private Daten wie personenbezogene Daten, besonders schutzwürdige Informationen oder voraussichtlich der DSGVO unterliegende Daten werden im Ruhezustand verschlüsselt gespeichert (L2).'),
  ('V6.2.1', NULL, 'Sicheres Fehlverhalten kryptografischer Module', NULL, 'Kryptografische Module schlagen sicher fehl, und Fehler werden so behandelt, dass keine Padding-Oracle-Angriffe möglich sind (L1).'),
  ('V6.2.5', NULL, 'Verzicht auf unsichere Blockmodi, Padding-Verfahren, Chiffren und Hashalgorithmen', NULL, 'Unsichere Blockmodi (ECB), Padding-Verfahren (PKCS#1 v1.5), Chiffren mit kleiner Blockgröße (Triple-DES, Blowfish) und schwache Hashalgorithmen (MD5, SHA1) werden nicht verwendet (L1).'),
  ('V6.3.1', NULL, 'Erzeugung von Zufallswerten mit einem CSPRNG', NULL, 'Zufallszahlen, zufällige Dateinamen, GUIDs und Zeichenketten werden mit dem zugelassenen kryptografisch sicheren Zufallszahlengenerator (CSPRNG) des Kryptomoduls erzeugt (L2).'),
  ('V6.4.1', NULL, 'Lösung für das Schlüsselmanagement', NULL, 'Eine Lösung für das Secrets-Management, etwa ein Key Vault, wird genutzt, um Geheimnisse sicher zu erzeugen, zu speichern, den Zugriff darauf zu steuern und sie zu vernichten (L2).'),
  ('V7', NULL, 'Fehlerbehandlung und Protokollierung', NULL, 'Anforderungen an eine sichere Fehlerbehandlung und eine Protokollierung, die zur Erkennung von Sicherheitsvorfällen ausreicht.'),
  ('V7.1', NULL, 'Protokollinhalte', NULL, 'Anforderungen an die Protokollierung sicherheitsrelevanter Ereignisse.'),
  ('V7.2', NULL, 'Protokollverarbeitung', NULL, 'Anforderungen an die sichere Verarbeitung und Speicherung von Protokollen.'),
  ('V7.1.1', NULL, 'Keine Protokollierung von Anmeldedaten oder Zahlungsdaten', NULL, 'Die Anwendung protokolliert weder Anmeldedaten noch Zahlungsdaten; Sitzungstokens erscheinen in Protokollen höchstens in nicht umkehrbar gehashter Form (L1).'),
  ('V7.1.2', NULL, 'Keine Protokollierung sonstiger sensibler Daten', NULL, 'Weitere Daten, die nach örtlichem Datenschutzrecht oder der Sicherheitsrichtlinie als sensibel gelten, gelangen nicht in die Protokolle (L2).'),
  ('V7.2.1', NULL, 'Protokollierung von Authentifizierungsentscheidungen ohne sensible Daten', NULL, 'Jede Authentifizierungsentscheidung wird mit den für Sicherheitsuntersuchungen nötigen Metadaten der Anfrage protokolliert, ohne Sitzungstokens oder Passwörter zu speichern (L2).'),
  ('V7.3.1', NULL, 'Kodierung von Protokolldaten gegen Log Injection', NULL, 'Alle Protokollierungskomponenten kodieren Daten angemessen, um Log Injection zu verhindern (L2).'),
  ('V7.4.1', NULL, 'Generische Fehlermeldung bei unerwarteten Fehlern', NULL, 'Bei unerwarteten oder sicherheitskritischen Fehlern wird eine allgemeine Meldung angezeigt, gegebenenfalls mit einer eindeutigen Kennung für den Support (L1).'),
  ('V8', NULL, 'Datenschutz', NULL, 'Anforderungen an den Schutz sensibler Daten vor unbefugtem Zugriff und Offenlegung.'),
  ('V8.1', NULL, 'Allgemeiner Datenschutz', NULL, 'Anforderungen an allgemeine Maßnahmen zum Schutz von Daten.'),
  ('V8.2', NULL, 'Clientseitiger Datenschutz', NULL, 'Anforderungen an den Schutz von Daten auf der Clientseite.'),
  ('V8.1.1', NULL, 'Schutz sensibler Daten vor Zwischenspeicherung in Serverkomponenten', NULL, 'Die Anwendung verhindert, dass sensible Daten in Serverkomponenten wie Load Balancern oder Anwendungscaches zwischengespeichert werden (L2).'),
  ('V8.1.2', NULL, 'Schutz zwischengespeicherter und temporärer Kopien sensibler Daten', NULL, 'Auf dem Server zwischengespeicherte oder temporäre Kopien sensibler Daten sind vor unbefugtem Zugriff geschützt oder werden nach dem Zugriff des berechtigten Benutzers gelöscht (L2).'),
  ('V8.2.1', NULL, 'Ausreichende Anti-Caching-Header', NULL, 'Die Anwendung setzt ausreichende Anti-Caching-Header, damit moderne Browser keine sensiblen Daten zwischenspeichern (L1).'),
  ('V8.3.1', NULL, 'Übermittlung sensibler Daten im HTTP-Body oder in Headern', NULL, 'Sensible Daten werden im HTTP-Nachrichtenrumpf oder in Headern an den Server übertragen; Query-String-Parameter enthalten bei keiner HTTP-Methode sensible Daten (L1).'),
  ('V8.3.4', NULL, 'Identifikation aller sensiblen Daten der Anwendung', NULL, 'Alle von der Anwendung erzeugten und verarbeiteten sensiblen Daten sind identifiziert, und es gibt eine Richtlinie für den Umgang mit ihnen (L1).'),
  ('V9', NULL, 'Kommunikation', NULL, 'Anforderungen an die Absicherung von Kommunikationskanälen.'),
  ('V9.1', NULL, 'Sicherheit der Client-Kommunikation', NULL, 'Anforderungen an die Absicherung der Kommunikation zwischen Client und Server mittels TLS.'),
  ('V9.2', NULL, 'Sicherheit der Server-Kommunikation', NULL, 'Anforderungen an die Absicherung der Kommunikation zwischen Servern.'),
  ('V9.1.1', NULL, 'TLS für alle Client-Verbindungen', NULL, 'Für alle Client-Verbindungen wird TLS genutzt, ohne Rückfall auf unsichere oder unverschlüsselte Kommunikation (L1).'),
  ('V9.1.2', NULL, 'Ausschließlich starke Cipher Suites', NULL, 'Es sind nur starke Cipher Suites aktiviert, wobei die stärksten bevorzugt werden; geprüft wird dies mit aktuellen TLS-Testwerkzeugen (L1).'),
  ('V9.1.3', NULL, 'Nur aktuell empfohlene TLS-Versionen', NULL, 'Es sind nur die aktuell empfohlenen Versionen des TLS-Protokolls aktiviert, etwa TLS 1.2 und TLS 1.3 (L1).'),
  ('V9.2.1', NULL, 'Vertrauenswürdige TLS-Zertifikate für Serververbindungen', NULL, 'Verbindungen vom und zum Server nutzen vertrauenswürdige TLS-Zertifikate, und der Server lehnt Verbindungen zu nicht vertrauenswürdigen Endpunkten ab (L2).'),
  ('V10', NULL, 'Schadcode', NULL, 'Anforderungen, die sicherstellen, dass der Code keine schädlichen Funktionen enthält.'),
  ('V10.1', NULL, 'Code-Integrität', NULL, 'Anforderungen an die Sicherstellung der Integrität des Anwendungscodes.'),
  ('V10.2', NULL, 'Suche nach Schadcode', NULL, 'Anforderungen an die Prüfung, dass der Code keine Hintertüren, Zeitbomben oder anderen Schadcode enthält.'),
  ('V10.1.1', NULL, 'Einsatz eines Code-Analysewerkzeugs', NULL, 'Ein Code-Analysewerkzeug wird eingesetzt, das potenziell schädlichen Code wie Zeitfunktionen, unsichere Dateioperationen und verdächtige Netzwerkverbindungen erkennt (L3).'),
  ('V10.2.1', NULL, 'Keine Hintertüren in Quellcode und Drittbibliotheken', NULL, 'Quellcode und Drittbibliotheken der Anwendung enthalten keine unautorisierten Funktionen zur Rückmeldung an Dritte (Phone Home) oder zur Datensammlung (L2).'),
  ('V10.3.1', NULL, 'Sichere und signierte automatische Updates', NULL, 'Verfügt die Anwendung client- oder serverseitig über eine automatische Updatefunktion, werden Updates über sichere Kanäle bezogen und sind digital signiert (L1).'),
  ('V11', NULL, 'Geschäftslogik', NULL, 'Anforderungen, die sicherstellen, dass Abläufe der Geschäftslogik in der richtigen Reihenfolge, in realistischer menschlicher Geschwindigkeit und ohne Umgehung verarbeitet werden.'),
  ('V11.1', NULL, 'Sicherheit der Geschäftslogik', NULL, 'Anforderungen an den Schutz der Geschäftslogik vor Missbrauch und Manipulation.'),
  ('V11.1.1', NULL, 'Verarbeitung von Geschäftsabläufen in fester Schrittfolge', NULL, 'Die Anwendung verarbeitet Geschäftsabläufe eines Benutzers nur in der vorgesehenen Schrittfolge, ohne dass Schritte übersprungen werden können (L1).'),
  ('V11.1.2', NULL, 'Verarbeitung von Geschäftsabläufen in realistischer menschlicher Zeit', NULL, 'Die Anwendung verarbeitet Geschäftsabläufe nur, wenn alle Schritte in realistischer menschlicher Zeit erfolgen, um automatisierte Angriffe zu verhindern (L1).'),
  ('V11.1.5', NULL, 'Grenzwerte und Validierungen der Geschäftslogik gegen Geschäftsrisiken', NULL, 'Die Anwendung verfügt über Grenzwerte oder Validierungen in der Geschäftslogik, die vor wahrscheinlichen, etwa in der Bedrohungsmodellierung erkannten Geschäftsrisiken und Bedrohungen schützen (L1).'),
  ('V11.1.6', NULL, 'Keine TOCTOU-Probleme zwischen Prüfung und Verwendung', NULL, 'Sensible Operationen der Geschäftslogik sind frei von TOCTOU-Problemen und anderen Race Conditions (L2).'),
  ('V12', NULL, 'Dateien und Ressourcen', NULL, 'Anforderungen an das sichere Hochladen, Speichern und Ausliefern von Dateien aus nicht vertrauenswürdigen Quellen.'),
  ('V12.1', NULL, 'Datei-Upload', NULL, 'Anforderungen an die sichere Verarbeitung hochgeladener Dateien.'),
  ('V12.3', NULL, 'Dateiausführung', NULL, 'Anforderungen, die die Ausführung hochgeladener Dateien verhindern.'),
  ('V12.1.1', NULL, 'Ablehnung großer Dateien zum Schutz vor Speicherüberlauf und Denial of Service', NULL, 'Die Anwendung nimmt keine großen Dateien an, die den Speicher füllen oder einen Denial of Service auslösen könnten (L1).'),
  ('V12.1.2', NULL, 'Prüfung komprimierter Dateien auf maximale entpackte Größe', NULL, 'Vor dem Entpacken prüft die Anwendung komprimierte Dateien auf die maximal zulässige entpackte Größe und die maximale Anzahl enthaltener Dateien (L2).'),
  ('V12.3.1', NULL, 'Keine direkte Verwendung von Dateinamen-Metadaten der Benutzer im Dateisystem', NULL, 'Vom Benutzer übermittelte Dateinamen-Metadaten werden nicht direkt von System- oder Framework-Dateisystemen verwendet; eine URL-API schützt vor Path Traversal (L1).'),
  ('V12.4.1', NULL, 'Speicherung nicht vertrauenswürdiger Dateien außerhalb des Web-Roots', NULL, 'Dateien aus nicht vertrauenswürdigen Quellen werden außerhalb des Web-Roots mit eingeschränkten Berechtigungen abgelegt (L1).'),
  ('V13', NULL, 'API und Webdienste', NULL, 'Anforderungen an die Absicherung von APIs und Webdiensten, darunter REST, GraphQL, SOAP und WebSocket.'),
  ('V13.1', NULL, 'Allgemeine Sicherheit von Webdiensten', NULL, 'Anforderungen an allgemeine Sicherheitsmaßnahmen für Webdienste.'),
  ('V13.2', NULL, 'RESTful-Webdienste', NULL, 'Spezifische Anforderungen an RESTful-Webdienste.'),
  ('V13.1.1', NULL, 'Einheitliche Kodierungen und Parser gegen Parsing-Angriffe', NULL, 'Alle Anwendungskomponenten verwenden dieselben Kodierungen und Parser, um Angriffe zu vermeiden, die unterschiedliches Verhalten beim Parsen von URIs oder Dateien ausnutzen (L1).'),
  ('V13.1.3', NULL, 'Keine sensiblen Informationen in API-URLs', NULL, 'API-URLs legen keine sensiblen Informationen wie API-Schlüssel oder Sitzungstokens offen (L1).'),
  ('V13.2.1', NULL, 'Zulässige RESTful-HTTP-Methoden je Benutzer und Aktion', NULL, 'Aktivierte RESTful-HTTP-Methoden sind für den jeweiligen Benutzer bzw. die Aktion zulässig; beispielsweise können normale Benutzer DELETE oder PUT nicht auf geschützte APIs oder Ressourcen anwenden (L1).'),
  ('V13.2.2', NULL, 'Validierung mit JSON-Schema vor Annahme der Eingabe', NULL, 'Eingaben werden erst nach erfolgreicher Validierung gegen ein JSON-Schema angenommen (L1).'),
  ('V13.4.1', NULL, 'Allowlist für GraphQL- und Datenschichtabfragen zur Begrenzung von Komplexität und Tiefe', NULL, 'Eine Allowlist für Abfragen oder eine Kombination aus Tiefen- und Mengenbegrenzung verhindert Denial of Service durch GraphQL- oder Datenschicht-Ausdrücke (L2).'),
  ('V14', NULL, 'Konfiguration', NULL, 'Anforderungen an die sichere Konfiguration von Anwendung, Frameworks, Server und Plattform.'),
  ('V14.1', NULL, 'Build und Deployment', NULL, 'Anforderungen an sichere Build- und Deployment-Pipelines.'),
  ('V14.2', NULL, 'Abhängigkeiten', NULL, 'Anforderungen an die sichere Verwaltung von Anwendungsabhängigkeiten.'),
  ('V14.1.1', NULL, 'Sichere und reproduzierbare Build- und Deployment-Prozesse', NULL, 'Build und Deployment der Anwendung erfolgen sicher und reproduzierbar, etwa durch CI/CD-Automatisierung, automatisiertes Konfigurationsmanagement und automatisierte Deployment-Skripte (L2).'),
  ('V14.2.1', NULL, 'Aktualität aller Komponenten', NULL, 'Alle Komponenten sind aktuell; vorzugsweise prüft ein Dependency Checker dies beim Build bzw. beim Kompilieren (L1).'),
  ('V14.2.2', NULL, 'Entfernung nicht benötigter Funktionen, Dokumentation, Beispielanwendungen und Konfigurationen', NULL, 'Nicht benötigte Funktionen, Dokumentation, Beispielanwendungen und Konfigurationen sind entfernt (L1).'),
  ('V14.3.2', NULL, 'Deaktivierte Debug-Modi in der Produktion', NULL, 'Debug-Modi von Web- oder Anwendungsservern und Frameworks sind in der Produktion abgeschaltet, sodass Debug-Funktionen, Entwicklerkonsolen und unbeabsichtigte sicherheitsrelevante Offenlegungen entfallen (L1).'),
  ('V14.4.1', NULL, 'Content-Type-Header mit sicherem Zeichensatz', NULL, 'Jede HTTP-Antwort enthält einen Content-Type-Header mit einem sicheren Zeichensatz wie UTF-8 oder ISO-8859-1 (L1).')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'owasp_asvs'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));

-- 5b. CIS v8: safeguards 3.11 and 3.12 belong to implementation group 2
UPDATE catalog_entry AS ce
SET metadata = COALESCE(ce.metadata, '{}'::jsonb)
               || '{"ig1": false, "ig2": true, "ig3": true, "ig_scope": "ig2"}'::jsonb
FROM catalog AS c
WHERE c.source = 'cis_controls_v8' AND c.scope = 'platform'
  AND ce.catalog_id = c.id AND ce.code IN ('CIS-03.11', 'CIS-03.12')
  AND ce.metadata->>'ig_scope' IS DISTINCT FROM 'ig2';

-- 5c. IDW catalog name and description
UPDATE catalog
SET name = 'IDW Prüfungsstandards (PS 980/981/982/983, PH 1/2016)',
    description = 'IDW auditing standards for compliance, risk management, internal control and internal audit systems, and the IDW practice note on tax compliance management systems.'
WHERE source = 'idw_ps' AND scope = 'platform'
  AND (name, description) IS DISTINCT FROM (
    'IDW Prüfungsstandards (PS 980/981/982/983, PH 1/2016)',
    'IDW auditing standards for compliance, risk management, internal control and internal audit systems, and the IDW practice note on tax compliance management systems.');

-- 5d. Typed tables: project the generic texts by source + code

UPDATE control_catalog_entry AS cce
SET title_de = COALESCE(ce.name_de, ce.name),
    title_en = ce.name,
    description_de = COALESCE(ce.description_de, cce.description_de),
    description_en = COALESCE(ce.description, cce.description_en),
    title = jsonb_build_object('de', COALESCE(ce.name_de, ce.name), 'en', ce.name),
    description = COALESCE(
      NULLIF(jsonb_strip_nulls(jsonb_build_object(
        'de', COALESCE(ce.description_de, cce.description_de),
        'en', COALESCE(ce.description, cce.description_en))), '{}'::jsonb),
      cce.description)
FROM control_catalog AS cc, catalog AS c, catalog_entry AS ce
WHERE cce.catalog_id = cc.id
  AND c.source = cc.source
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = cce.code
  AND (cce.title_de, cce.title_en, cce.description_de, cce.description_en, cce.title)
      IS DISTINCT FROM (COALESCE(ce.name_de, ce.name), ce.name,
                        COALESCE(ce.description_de, cce.description_de),
                        COALESCE(ce.description, cce.description_en),
                        jsonb_build_object('de', COALESCE(ce.name_de, ce.name), 'en', ce.name));

UPDATE risk_catalog_entry AS rce
SET title_de = COALESCE(ce.name_de, ce.name),
    title_en = ce.name,
    description_de = COALESCE(ce.description_de, rce.description_de),
    description_en = COALESCE(ce.description, rce.description_en),
    title = jsonb_build_object('de', COALESCE(ce.name_de, ce.name), 'en', ce.name),
    description = COALESCE(
      NULLIF(jsonb_strip_nulls(jsonb_build_object(
        'de', COALESCE(ce.description_de, rce.description_de),
        'en', COALESCE(ce.description, rce.description_en))), '{}'::jsonb),
      rce.description)
FROM risk_catalog AS rc, catalog AS c, catalog_entry AS ce
WHERE rce.catalog_id = rc.id
  AND c.source = rc.source
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = rce.code
  AND (rce.title_de, rce.title_en, rce.description_de, rce.description_en, rce.title)
      IS DISTINCT FROM (COALESCE(ce.name_de, ce.name), ce.name,
                        COALESCE(ce.description_de, rce.description_de),
                        COALESCE(ce.description, rce.description_en),
                        jsonb_build_object('de', COALESCE(ce.name_de, ce.name), 'en', ce.name));

-- 6. ISO/IEC 42001 <-> AI Act mappings. seed_cross_framework_mappings_v5.sql
--    named the AI Act entries "Art.9" … "Art.14", codes the catalog never had,
--    so insert_mapping() skipped all seven silently. Same rows as the seed
--    now creates, plus their framework_mapping counterparts (as migration
--    0106 derives them).
INSERT INTO catalog_entry_mapping (source_entry_id, target_entry_id, relationship, confidence, mapping_source, source_reference)
SELECT s.id, t.id, v.rel::mapping_relationship, v.confidence, 'official'::mapping_source, 'NIST OLIR / CIS official'
FROM (VALUES
  ('A.5.2', 'AIA-III.9', 'equivalent', 90),
  ('A.5.4', 'AIA-III.9', 'partial_overlap', 85),
  ('A.7.4', 'AIA-III.10', 'partial_overlap', 85),
  ('A.6.2.7', 'AIA-III.11', 'partial_overlap', 85),
  ('A.6.2.8', 'AIA-III.12', 'partial_overlap', 85),
  ('A.8.2', 'AIA-III.13', 'partial_overlap', 80),
  ('A.6.2.6', 'AIA-III.14', 'partial_overlap', 80)
) AS v(source_code, target_code, rel, confidence)
JOIN catalog AS sc ON sc.source = 'iso_42001_2023' AND sc.scope = 'platform'
JOIN catalog_entry AS s ON s.catalog_id = sc.id AND s.code = v.source_code
JOIN catalog AS tc ON tc.source = 'eu_ai_act' AND tc.scope = 'platform'
JOIN catalog_entry AS t ON t.catalog_id = tc.id AND t.code = v.target_code
WHERE NOT EXISTS (SELECT 1 FROM catalog_entry_mapping AS m
                  WHERE m.source_entry_id = s.id AND m.target_entry_id = t.id)
ON CONFLICT (source_entry_id, target_entry_id) DO NOTHING;

INSERT INTO framework_mapping (
  source_framework, source_control_id, source_control_title,
  target_framework, target_control_id, target_control_title,
  relationship_type, confidence, mapping_source, rationale, is_verified, is_built_in)
SELECT 'iso_42001_2023', s.code, COALESCE(s.name_de, s.name),
       'eu_ai_act', t.code, COALESCE(t.name_de, t.name),
       CASE v.rel WHEN 'equivalent' THEN 'equal' ELSE 'intersect' END,
       ROUND(v.confidence::numeric / 100.0, 2), 'nist_olir',
       'Backfilled from catalog_entry_mapping. Source: NIST OLIR / CIS official',
       TRUE, TRUE
FROM (VALUES
  ('A.5.2', 'AIA-III.9', 'equivalent', 90),
  ('A.5.4', 'AIA-III.9', 'partial_overlap', 85),
  ('A.7.4', 'AIA-III.10', 'partial_overlap', 85),
  ('A.6.2.7', 'AIA-III.11', 'partial_overlap', 85),
  ('A.6.2.8', 'AIA-III.12', 'partial_overlap', 85),
  ('A.8.2', 'AIA-III.13', 'partial_overlap', 80),
  ('A.6.2.6', 'AIA-III.14', 'partial_overlap', 80)
) AS v(source_code, target_code, rel, confidence)
JOIN catalog AS sc ON sc.source = 'iso_42001_2023' AND sc.scope = 'platform'
JOIN catalog_entry AS s ON s.catalog_id = sc.id AND s.code = v.source_code
JOIN catalog AS tc ON tc.source = 'eu_ai_act' AND tc.scope = 'platform'
JOIN catalog_entry AS t ON t.catalog_id = tc.id AND t.code = v.target_code
WHERE NOT EXISTS (SELECT 1 FROM framework_mapping AS m
                  WHERE m.source_framework = 'iso_42001_2023' AND m.source_control_id = s.code
                    AND m.target_framework = 'eu_ai_act' AND m.target_control_id = t.code)
ON CONFLICT (source_framework, source_control_id, target_framework, target_control_id) DO NOTHING;
