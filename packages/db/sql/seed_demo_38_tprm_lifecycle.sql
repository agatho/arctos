-- =============================================================================
-- ARCTOS demo data seed 38 -- third parties, second part: sub-processors,
-- exit plans, SLA monitoring, sign-off chain, contract amendments and the
-- concentration snapshot (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   vendor_sub_processor           sub-processor register per vendor
--   vendor_exit_plan               exit plans, exit readiness
--   vendor_sla_definition          SLA catalogue per vendor
--   vendor_sla_measurement         SLA measurements, breaches
--   vendor_sign_off                the vendor's sign-off chain
--   contract_amendment             contract detail, amendments
--   vendor_concentration_analysis  concentration dashboard
--
-- Every derived value is computed the way its route computes it, from the
-- vendors and contracts of seed_demo_04:
--
--   * sub-processors (POST /tprm/sub-processors): is_eu, is_adequate_country
--     and requires_tia follow from the hosting country exactly as the route
--     derives them; approval stays `pending_review` -- no route decides it.
--   * exit plans (POST /tprm/exit-plans): one per vendor (unique index);
--     exit_readiness_score = 40 + 20 for each of alternatives, data migration
--     plan and notice period; status stays `draft` -- no route reviews one.
--   * SLA measurements (POST /tprm/sla-measurements): target copied from the
--     definition; met when actual >= target for availability and quality,
--     <= target otherwise; breach severity from the relative deviation
--     (<= 5 % minor, <= 15 % major, above critical).
--   * sign-offs (POST /tprm/vendors/[id]/sign-off): payload hash over the
--     route's payload with its sorted keys, chain hash =
--     sha256(previous chain hash || payload hash), so GET's chain check
--     passes. No IP address or user agent: no request carried them.
--   * the concentration snapshot (POST /tprm/concentration): annual spend of
--     the active contracts per vendor, HHI and risk level by the route's
--     formula, computed here from the contracts rather than written down.
--
-- Sub-processor names describe a service, not a company.
--
-- Depends on: seed_demo_00 (personas), 04 (vendors, contracts). Rows whose
-- parent is missing are skipped.
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e3800000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'e1f2a3b4-c5d6-7890-4567-bcdef0123456', true);
SELECT set_config('app.current_user_email', 'demo.risk@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Peter Zimmermann', true);

-- -----------------------------------------------------------------------------
-- Sub-processors. Country lists as in the route: EU/EEA, and the countries
-- with an adequacy decision that the route knows.
-- -----------------------------------------------------------------------------
WITH v(id, vendor, name, descr, cats, country, added) AS (VALUES
  ('e3800000-0000-4000-8000-000000000101', 'd0000000-0000-0000-0000-000000000701',
   'Colocation-Rechenzentrum Frankfurt', 'Betrieb der Rechenzentrumsflaechen und physische Sicherheit.',
   '{Beschaeftigtendaten,Kundendaten}', 'DE', '2025-04-01'),
  ('e3800000-0000-4000-8000-000000000102', 'd0000000-0000-0000-0000-000000000701',
   'Second-Level-Support (Nordamerika)', 'Supportbereitschaft ausserhalb der europaeischen Geschaeftszeiten.',
   '{Kontaktdaten,Protokolldaten}', 'US', '2025-09-15'),
  ('e3800000-0000-4000-8000-000000000103', 'd0000000-0000-0000-0000-000000000703',
   'Druck- und Versanddienst Entgeltabrechnung', 'Druck und Versand der Entgeltabrechnungen in Papierform.',
   '{Beschaeftigtendaten,Bankverbindung}', 'AT', '2024-01-01'),
  ('e3800000-0000-4000-8000-000000000104', 'd0000000-0000-0000-0000-000000000703',
   'Softwareentwicklung Abrechnungskern', 'Weiterentwicklung und Fehlerbehebung der Abrechnungssoftware mit Zugriff auf Testdaten.',
   '{Beschaeftigtendaten}', 'IN', '2026-03-01')
),
d AS (
  SELECT v.*,
         upper(v.country) = ANY (ARRAY['AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU',
           'IE','IT','LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES','SE','IS','LI','NO']) AS eu,
         upper(v.country) = ANY (ARRAY['AD','AR','CA','FO','GG','JE','IM','IL','JP','NZ','CH','UY','KR','GB','US']) AS adequacy
  FROM v
)
INSERT INTO vendor_sub_processor (id, org_id, vendor_id, name, service_description, data_categories,
                                  hosting_country, is_eu, is_adequate_country, requires_tia, date_added)
SELECT d.id::uuid, vd.org_id, vd.id, d.name, d.descr, d.cats::text[], d.country,
       d.eu, d.adequacy OR d.eu, NOT (d.eu OR d.adequacy), d.added::date
FROM d
JOIN vendor vd ON vd.id = d.vendor::uuid
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Exit plans for the two critical vendors.
-- -----------------------------------------------------------------------------
WITH v(id, vendor, approach, migration, transfer, notice, months, cost, alts, risks) AS (VALUES
  ('e3800000-0000-4000-8000-000000000201', 'd0000000-0000-0000-0000-000000000701', 'hybrid',
   'Export aller virtuellen Maschinen und Datenbanken in offene Formate; Wiederaufbau der Kernsysteme im eigenen Rechenzentrum, Randdienste bei einem neuen Anbieter.',
   'Uebergabe der Betriebshandbuecher und Netzplaene; zwei Workshops mit dem Betriebsteam des Anbieters.',
   180, 9, 240000.00, '{}', 'Abhaengigkeit von anbieterspezifischen Verwaltungsdiensten; Kapazitaet im eigenen Rechenzentrum.'),
  ('e3800000-0000-4000-8000-000000000202', 'd0000000-0000-0000-0000-000000000703', 'in_house',
   'Uebernahme der Stamm- und Bewegungsdaten der letzten zehn Jahre in die eigene Lohnsoftware; Parallellauf ueber zwei Abrechnungsmonate.',
   NULL, 90, 6, 85000.00, '{}', 'Fehlendes Fachpersonal fuer die Entgeltabrechnung im eigenen Haus.')
)
INSERT INTO vendor_exit_plan (id, org_id, vendor_id, transition_approach, data_migration_plan,
                              knowledge_transfer_requirements, termination_notice_days,
                              estimated_timeline_months, estimated_cost, alternative_vendor_ids,
                              key_risks, review_cycle_months, exit_readiness_score, created_by)
SELECT v.id::uuid, vd.org_id, vd.id, v.approach, v.migration, v.transfer, v.notice, v.months,
       v.cost, v.alts::uuid[], v.risks, 12,
       40 + CASE WHEN cardinality(v.alts::uuid[]) > 0 THEN 20 ELSE 0 END
          + CASE WHEN coalesce(v.migration, '') <> '' THEN 20 ELSE 0 END
          + CASE WHEN coalesce(v.notice, 0) <> 0 THEN 20 ELSE 0 END,
       'e1f2a3b4-c5d6-7890-4567-bcdef0123456'
FROM v
JOIN vendor vd ON vd.id = v.vendor::uuid
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- SLA definitions, on the terms of the contracts of seed_demo_04.
-- -----------------------------------------------------------------------------
INSERT INTO vendor_sla_definition (id, org_id, vendor_id, contract_id, metric_name, metric_type,
                                   target_value, unit, measurement_period, penalty_clause,
                                   evidence_source)
SELECT v.id::uuid, c.org_id, c.vendor_id, c.id, v.metric, v.mtype, v.target, v.unit, v.period,
       v.penalty, v.evidence
FROM (VALUES
  ('e3800000-0000-4000-8000-000000000301', 'd0000000-0000-0000-0000-000000000740',
   'Verfuegbarkeit Infrastruktur', 'availability', 99.9, 'percent', 'monthly',
   'Gutschrift von 5 % der Monatsverguetung je angefangene 0,1 Prozentpunkte unter Ziel.',
   'Monatlicher Verfuegbarkeitsbericht des Anbieters'),
  ('e3800000-0000-4000-8000-000000000302', 'd0000000-0000-0000-0000-000000000740',
   'Reaktionszeit Severity 1', 'response_time', 15, 'minutes', 'monthly',
   NULL, 'Ticketexport des Anbieters'),
  ('e3800000-0000-4000-8000-000000000303', 'd0000000-0000-0000-0000-000000000741',
   'Abrechnungsgenauigkeit', 'quality', 99.5, 'percent', 'monthly',
   'Nachberechnung fehlerhafter Abrechnungen ohne zusaetzliche Kosten.',
   'Korrekturliste der Personalabteilung')
) AS v(id, contract, metric, mtype, target, unit, period, penalty, evidence)
JOIN contract c ON c.id = v.contract::uuid
ON CONFLICT (id) DO NOTHING;

-- Measurements for July to September 2026, judged like the route.
INSERT INTO vendor_sla_measurement (id, sla_definition_id, org_id, period_start, period_end,
                                    actual_value, target_value, is_met, breach_severity,
                                    evidence, notes, measured_by, measured_at)
SELECT m.id::uuid, s.id, s.org_id, m.pstart::date,
       (date_trunc('month', m.pstart::date) + interval '1 month - 1 day')::date,
       m.actual, s.target_value, j.met,
       CASE WHEN j.met THEN NULL
            WHEN abs(m.actual - s.target_value) / s.target_value <= 0.05 THEN 'minor'
            WHEN abs(m.actual - s.target_value) / s.target_value <= 0.15 THEN 'major'
            ELSE 'critical' END,
       m.evidence, m.notes, 'e1f2a3b4-c5d6-7890-4567-bcdef0123456',
       (date_trunc('month', m.pstart::date) + interval '1 month 4 days 9 hours')::timestamptz
FROM (VALUES
  ('e3800000-0000-4000-8000-000000000401', 'e3800000-0000-4000-8000-000000000301', '2026-07-01', 99.95, 'Bericht Juli', NULL),
  ('e3800000-0000-4000-8000-000000000402', 'e3800000-0000-4000-8000-000000000301', '2026-08-01', 99.82, 'Bericht August', 'Speicherausfall am 14.08., 78 Minuten.'),
  ('e3800000-0000-4000-8000-000000000403', 'e3800000-0000-4000-8000-000000000301', '2026-09-01', 99.97, 'Bericht September', NULL),
  ('e3800000-0000-4000-8000-000000000411', 'e3800000-0000-4000-8000-000000000302', '2026-07-01', 12, 'Ticketexport Juli', NULL),
  ('e3800000-0000-4000-8000-000000000412', 'e3800000-0000-4000-8000-000000000302', '2026-08-01', 18, 'Ticketexport August', 'Reaktion beim Speicherausfall nach 18 Minuten.'),
  ('e3800000-0000-4000-8000-000000000413', 'e3800000-0000-4000-8000-000000000302', '2026-09-01', 14, 'Ticketexport September', NULL),
  ('e3800000-0000-4000-8000-000000000421', 'e3800000-0000-4000-8000-000000000303', '2026-07-01', 99.7, 'Korrekturliste Juli', NULL),
  ('e3800000-0000-4000-8000-000000000422', 'e3800000-0000-4000-8000-000000000303', '2026-08-01', 99.6, 'Korrekturliste August', NULL),
  ('e3800000-0000-4000-8000-000000000423', 'e3800000-0000-4000-8000-000000000303', '2026-09-01', 99.4, 'Korrekturliste September', 'Fehlerhafte Zuschlaege bei 12 Abrechnungen.')
) AS m(id, sla, pstart, actual, evidence, notes)
JOIN vendor_sla_definition s ON s.id = m.sla::uuid
CROSS JOIN LATERAL (
  SELECT CASE WHEN s.metric_type IN ('availability', 'quality') THEN m.actual >= s.target_value
              ELSE m.actual <= s.target_value END AS met
) j
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Sign-off chain for CloudNova: onboarding, then due diligence complete.
-- The payload is the route's, serialised with sorted keys like
-- JSON.stringify over a sorted object.
-- -----------------------------------------------------------------------------
INSERT INTO vendor_sign_off (id, org_id, vendor_id, signer_id, signer_role, signoff_type, comments,
                             payload_hash, previous_chain_hash, chain_hash, signed_at)
SELECT p.id, p.org_id, p.vendor_id, p.signer, p.role, p.stype, p.comments, p.payload_hash, NULL,
       encode(sha256(convert_to(p.payload_hash, 'UTF8')), 'hex'), p.signed_at
FROM (
  SELECT 'e3800000-0000-4000-8000-000000000501'::uuid AS id, vd.org_id, vd.id AS vendor_id,
         'e1f2a3b4-c5d6-7890-4567-bcdef0123456'::uuid AS signer, 'risk_manager' AS role,
         'onboarding' AS stype, 'Risikobewertung und Vertragspruefung abgeschlossen.' AS comments,
         timestamptz '2025-03-20 09:00:00+00' AS signed_at,
         encode(sha256(convert_to(
           '{"comments":' || to_json('Risikobewertung und Vertragspruefung abgeschlossen.'::text)::text ||
           ',"processId":' || to_json(vd.id::text)::text ||
           ',"processName":' || to_json(vd.name::text)::text ||
           ',"processVersionId":null' ||
           ',"signedAt":"2025-03-20T09:00:00.000Z"' ||
           ',"signerId":"e1f2a3b4-c5d6-7890-4567-bcdef0123456"' ||
           ',"signerRole":"risk_manager","signoffType":"onboarding"' ||
           ',"statusAtSign":' || to_json(vd.status::text)::text || '}', 'UTF8')), 'hex') AS payload_hash
  FROM vendor vd WHERE vd.id = 'd0000000-0000-0000-0000-000000000701'
) p
ON CONFLICT DO NOTHING;

INSERT INTO vendor_sign_off (id, org_id, vendor_id, signer_id, signer_role, signoff_type, comments,
                             payload_hash, previous_chain_hash, chain_hash, signed_at)
SELECT p.id, p.org_id, p.vendor_id, p.signer, p.role, p.stype, p.comments, p.payload_hash,
       prev.chain_hash,
       encode(sha256(convert_to(prev.chain_hash || p.payload_hash, 'UTF8')), 'hex'), p.signed_at
FROM (
  SELECT 'e3800000-0000-4000-8000-000000000502'::uuid AS id, vd.org_id, vd.id AS vendor_id,
         '8c148f0a-f558-4a9f-8886-a3d7096da6cf'::uuid AS signer, 'ciso' AS role,
         'dd_complete' AS stype, 'Due-Diligence-Fragebogen v2.1 ausgewertet, Restrisiko akzeptiert.' AS comments,
         timestamptz '2026-01-12 14:30:00+00' AS signed_at,
         encode(sha256(convert_to(
           '{"comments":' || to_json('Due-Diligence-Fragebogen v2.1 ausgewertet, Restrisiko akzeptiert.'::text)::text ||
           ',"processId":' || to_json(vd.id::text)::text ||
           ',"processName":' || to_json(vd.name::text)::text ||
           ',"processVersionId":null' ||
           ',"signedAt":"2026-01-12T14:30:00.000Z"' ||
           ',"signerId":"8c148f0a-f558-4a9f-8886-a3d7096da6cf"' ||
           ',"signerRole":"ciso","signoffType":"dd_complete"' ||
           ',"statusAtSign":' || to_json(vd.status::text)::text || '}', 'UTF8')), 'hex') AS payload_hash
  FROM vendor vd WHERE vd.id = 'd0000000-0000-0000-0000-000000000701'
) p
JOIN vendor_sign_off prev ON prev.id = 'e3800000-0000-4000-8000-000000000501'
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Contract amendments.
-- -----------------------------------------------------------------------------
INSERT INTO contract_amendment (id, contract_id, org_id, title, description, effective_date, created_by)
SELECT v.id::uuid, c.id, c.org_id, v.title, v.descr, v.eff::date, 'e1f2a3b4-c5d6-7890-4567-bcdef0123456'
FROM (VALUES
  ('e3800000-0000-4000-8000-000000000601', 'd0000000-0000-0000-0000-000000000740',
   'Nachtrag 1: Zusaetzlicher Backup-Speicher',
   'Erweiterung um georedundanten Backup-Speicher; Verguetung unveraendert im Rahmen des Jahresbudgets.', '2026-01-01'),
  ('e3800000-0000-4000-8000-000000000602', 'd0000000-0000-0000-0000-000000000740',
   'Nachtrag 2: Meldepflichten nach DORA und NIS2',
   'Vertragliche Meldefristen fuer Sicherheitsvorfaelle und Mitwirkung an Pruefungen ergaenzt.', '2026-04-01'),
  ('e3800000-0000-4000-8000-000000000603', 'd0000000-0000-0000-0000-000000000741',
   'Nachtrag 1: Unterauftragsverarbeiter Softwareentwicklung',
   'Zustimmung zum Einsatz eines Unterauftragsverarbeiters ausserhalb des EWR unter Standardvertragsklauseln.', '2026-03-01')
) AS v(id, contract, title, descr, eff)
JOIN contract c ON c.id = v.contract::uuid
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Concentration snapshot, computed like POST /tprm/concentration.
-- -----------------------------------------------------------------------------
WITH spend AS (
  SELECT c.vendor_id, v.name, sum(coalesce(c.annual_value, 0))::float8 AS annual
  FROM contract c
  JOIN vendor v ON v.id = c.vendor_id
  WHERE c.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
    AND c.deleted_at IS NULL AND v.deleted_at IS NULL
    AND c.status IN ('active', 'negotiation', 'renewal', 'pending_approval')
  GROUP BY c.vendor_id, v.name
  HAVING sum(coalesce(c.annual_value, 0)) > 0
),
tot AS (SELECT sum(annual) AS total, count(*)::int AS n FROM spend),
hhi AS (
  SELECT CASE WHEN t.total > 0
              THEN round(sum(power(s.annual / t.total * 100, 2)))::int ELSE 0 END AS score
  FROM spend s, tot t GROUP BY t.total
)
INSERT INTO vendor_concentration_analysis (id, org_id, analysis_type, analysis_date, results,
                                           hhi_score, risk_level)
SELECT 'e3800000-0000-4000-8000-000000000701', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'spend',
       date '2026-10-01',
       jsonb_build_object(
         'vendors', (SELECT jsonb_agg(jsonb_build_object('vendorId', s.vendor_id,
                                                         'vendorName', s.name,
                                                         'annualSpend', s.annual)
                                      ORDER BY s.annual DESC) FROM spend s),
         'totalSpend', t.total,
         'vendorCount', t.n),
       h.score,
       CASE WHEN h.score < 1500 THEN 'low' WHEN h.score <= 2500 THEN 'moderate' ELSE 'high' END
FROM tot t, hhi h
WHERE t.n > 0
ON CONFLICT (id) DO NOTHING;
