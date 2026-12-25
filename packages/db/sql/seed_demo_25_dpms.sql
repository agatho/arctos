-- =============================================================================
-- ARCTOS demo data seed 25 -- data protection: transfer impact assessments,
-- retention, deletion, consent, processor agreements, privacy by design
-- (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   tia                   /dpms/tia list and detail, DPMS dashboard
--   retention_schedule    /dpms/retention, retention-monitoring job
--   retention_exception   deletion-request routes (an active hold blocks)
--   deletion_request      deletion-request routes, retention-monitoring job
--   consent_type          /dpms/consent, consent-metrics job
--   consent_record        consent search, annual report
--   processor_agreement   processor-agreement routes, annual report
--   pbd_assessment        privacy-by-design routes
--
-- Values are the ones the API validates against
-- (packages/shared/src/schemas/dpms-advanced.ts, the tia_* enums,
-- packages/shared/src/types/dpms-advanced.ts and
-- packages/shared/src/state-machines/dpms-avv.ts):
--
--   * a TIA is created the way POST /dpms/tia does it: a work item of type
--     'tia' first, the TIA row pointing at it;
--   * a consent record stores the data subject only as
--     sha256('<org id>:<identifier>'), exactly as hashDataSubjectIdentifier()
--     does with the org id as salt -- searching for one of the example
--     addresses below finds it;
--   * consent_type's counters are computed from the records with the formula
--     of the consent-metrics-updater job, so the page is right before that
--     job first runs;
--   * every processor agreement carries the 16-item Art. 28(3) checklist in
--     the order and wording of ART_28_CHECKLIST_ITEMS, and its overall status
--     follows from it;
--   * PbD scores follow computePbdScore() (yes 100, partial 50, no 0, mean
--     per principle, mean of principles); DPIA required means at least two
--     trigger criteria met (assessDpiaTrigger()).
--
-- Retention categories are deliberately ones WITHOUT a retention_binding.
-- The retention-monitoring job purges bound tables by category; the bound
-- categories (access_log, session, notification, ...) are not in the value
-- set of a schedule, and none is used here. What the job does with these
-- schedules is open a manual deletion ticket for any active schedule that
-- has no open request -- that is the product working, not noise.
--
-- Dates are fixed. Against 2026-10-20: one TIA is overdue for review, one
-- falls due within a month; one processor agreement has expired.
--
-- Depends on: seed_demo_00 (tenant, personas), seed_demo_02 (RoPA, DPIAs),
-- seed_demo_04 (vendors).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING; the consent counters are
-- recomputed from the records on every run.
-- Deterministic ids: e2500000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'd0e1f2a3-b4c5-6789-3456-abcdef012345', true);
SELECT set_config('app.current_user_email', 'demo.dpo@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Dr. Julia Krause', true);

-- -----------------------------------------------------------------------------
-- Transfer impact assessments, each behind its work item.
-- -----------------------------------------------------------------------------
INSERT INTO work_item (id, org_id, type_key, name, status, responsible_id,
                       grc_perspective, created_by, updated_by)
SELECT v.id::uuid, o.id, 'tia', v.name, v.status::work_item_status_generic,
       'd0e1f2a3-b4c5-6789-3456-abcdef012345', ARRAY['dpms'],
       'd0e1f2a3-b4c5-6789-3456-abcdef012345', 'd0e1f2a3-b4c5-6789-3456-abcdef012345'
FROM (VALUES
  ('e2500000-0000-4000-8000-000000000801', 'TIA CRM-Support aus den USA',              'active'),
  ('e2500000-0000-4000-8000-000000000802', 'TIA Lohnabrechnung, Fernwartung aus Indien', 'active'),
  ('e2500000-0000-4000-8000-000000000803', 'TIA Sicherungskopien in der Schweiz',       'active'),
  ('e2500000-0000-4000-8000-000000000804', 'TIA IT-Beratung aus dem Vereinigten Koenigreich', 'draft')
) AS v(id, name, status)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

INSERT INTO tia (id, org_id, work_item_id, title, transfer_country, legal_basis,
                 schrems_ii_assessment, risk_rating, supporting_documents,
                 responsible_id, assessment_date, next_review_date, created_by)
SELECT v.id::uuid, w.org_id, w.id, w.name, v.country,
       v.basis::tia_legal_basis, v.schrems, v.rating::tia_risk_rating, v.docs,
       'd0e1f2a3-b4c5-6789-3456-abcdef012345', v.assessed::date, v.review::date,
       'd0e1f2a3-b4c5-6789-3456-abcdef012345'
FROM (VALUES
  ('e2500000-0000-4000-8000-000000000701', 'e2500000-0000-4000-8000-000000000801', 'US', 'sccs', 'medium',
   'Zugriff des Supports auf Kundenstammdaten nur im Stoerungsfall, protokolliert. Behoerdlicher Zugriff nach FISA 702 moeglich, da der Anbieter als Anbieter elektronischer Kommunikationsdienste gilt. Ergaenzende Massnahmen: Verschluesselung mit Schluesseln beim Verantwortlichen, Zugriff nur nach Freigabe, Transparenzbericht des Anbieters jaehrlich geprueft.',
   'Standardvertragsklauseln Modul 3 (2021/914); Transparenzbericht 2025; Protokoll der Supportzugriffe Q2/2026',
   '2026-03-12', '2027-03-12'),
  ('e2500000-0000-4000-8000-000000000702', 'e2500000-0000-4000-8000-000000000802', 'IN', 'sccs', 'high',
   'Fernwartung der Lohnabrechnung durch den Unterauftragnehmer des Anbieters. Gesundheits- und Bankdaten im Zugriff. Rechtslage zum behoerdlichen Zugriff nicht abschliessend bewertbar; Pseudonymisierung der Testdaten vereinbart, Produktivzugriff nur in Begleitung.',
   'Standardvertragsklauseln Modul 3; Unterauftragnehmer-Liste des Anbieters Stand 05/2026',
   '2025-11-20', '2026-11-15'),
  ('e2500000-0000-4000-8000-000000000703', 'e2500000-0000-4000-8000-000000000803', 'CH', 'adequacy', 'low',
   'Angemessenheitsbeschluss fuer die Schweiz besteht. Verschluesselte Sicherungen im zweiten Rechenzentrum des Anbieters.',
   'Angemessenheitsbeschluss 2000/518/EG; Rechenzentrumszertifikat ISO 27001',
   '2026-01-28', '2027-01-28'),
  ('e2500000-0000-4000-8000-000000000704', 'e2500000-0000-4000-8000-000000000804', 'GB', 'adequacy', 'low',
   'Beratungsleistungen mit Lesezugriff auf das Ticketsystem. Angemessenheitsbeschluss fuer das Vereinigte Koenigreich; dessen Verlaengerung ist zu beobachten.',
   NULL,
   '2025-09-30', '2026-09-30')
) AS v(id, wi, country, basis, rating, schrems, docs, assessed, review)
JOIN work_item w ON w.id = v.wi::uuid
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Retention schedules, exceptions and deletion requests.
-- -----------------------------------------------------------------------------
INSERT INTO retention_schedule (id, org_id, name, data_category, legal_basis_reference,
                                retention_period_months, retention_start_event,
                                responsible_department, responsible_id, deletion_method,
                                affected_systems, is_active, notes, created_by)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.name, v.cat, v.basis,
       v.months, v.start_event, v.dept, v.resp::uuid, v.method, v.systems::jsonb,
       true, v.notes, 'd0e1f2a3-b4c5-6789-3456-abcdef012345'
FROM (VALUES
  ('e2500000-0000-4000-8000-000000000101', 'Personalakten', 'employee_data',
   '§ 147 AO, § 257 HGB, § 195 BGB', 120, 'employment_end', 'Personal', 'd0e1f2a3-b4c5-6789-3456-abcdef012345', 'manual',
   '[{"systemName":"Personalverwaltung","dataLocation":"ERP-System, Modul HR","deletionCapability":"manual"},{"systemName":"Papierakte","dataLocation":"Archiv Verwaltung","deletionCapability":"manual"}]',
   'Gesundheitsdaten werden getrennt gefuehrt und nach drei Jahren geloescht.'),
  ('e2500000-0000-4000-8000-000000000102', 'Bewerbungsunterlagen', 'applicant',
   '§ 15 Abs. 4 AGG, § 61b ArbGG', 6, 'purpose_fulfilled', 'Personal', 'd0e1f2a3-b4c5-6789-3456-abcdef012345', 'automated',
   '[{"systemName":"Bewerbermanagement","dataLocation":"Cloud-Dienst","deletionCapability":"auto"}]',
   NULL),
  ('e2500000-0000-4000-8000-000000000103', 'Buchhaltungsbelege', 'financial',
   '§ 147 AO, § 257 HGB', 120, 'creation', 'Finanzen', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', 'manual',
   '[{"systemName":"ERP-System","dataLocation":"Finanzbuchhaltung","deletionCapability":"manual"},{"systemName":"Belegarchiv","dataLocation":"Revisionssicheres Archiv","deletionCapability":"manual"}]',
   NULL),
  ('e2500000-0000-4000-8000-000000000104', 'Newsletter-Empfaenger', 'marketing',
   'Art. 7 Abs. 3, Art. 17 DSGVO', 1, 'consent_withdrawal', 'Marketing', 'd0e1f2a3-b4c5-6789-3456-abcdef012345', 'anonymization',
   '[{"systemName":"Newsletter-System","dataLocation":"Cloud-Dienst","deletionCapability":"auto"},{"systemName":"CRM-System","dataLocation":"Kontakthistorie","deletionCapability":"manual"}]',
   'Abmeldenachweis bleibt drei Jahre in einer Sperrliste.'),
  ('e2500000-0000-4000-8000-000000000105', 'Ansprechpartner bei Lieferanten', 'vendor_contact',
   'Art. 6 Abs. 1 lit. f DSGVO', 36, 'contract_end', 'Einkauf', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01', 'manual',
   '[{"systemName":"ERP-System","dataLocation":"Lieferantenstamm","deletionCapability":"manual"}]',
   NULL),
  ('e2500000-0000-4000-8000-000000000106', 'Besucherprotokolle', 'visitor',
   'Art. 6 Abs. 1 lit. f DSGVO', 3, 'creation', 'Werkschutz', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 'automated',
   '[{"systemName":"Besucheranmeldung","dataLocation":"Empfang","deletionCapability":"auto"}]',
   NULL)
) AS v(id, name, cat, basis, months, start_event, dept, resp, method, systems, notes)
ON CONFLICT (id) DO NOTHING;

INSERT INTO retention_exception (id, org_id, schedule_id, reason, legal_basis, description,
                                 expires_at, responsible_id, status, released_by, released_at,
                                 created_by)
SELECT v.id::uuid, s.org_id, s.id, v.reason, v.basis, v.descr, v.expires::date,
       'd0e1f2a3-b4c5-6789-3456-abcdef012345', v.status, v.released_by::uuid,
       v.released_at::timestamptz, 'd0e1f2a3-b4c5-6789-3456-abcdef012345'
FROM (VALUES
  ('e2500000-0000-4000-8000-000000000201', 'e2500000-0000-4000-8000-000000000101', 'litigation_hold',
   'Arbeitsgerichtliches Verfahren, Az. 3 Ca 1187/26',
   'Die Personalakten zweier ausgeschiedener Mitarbeiter bleiben bis zum Abschluss des Verfahrens gesperrt.',
   '2027-06-30', 'active', NULL, NULL),
  ('e2500000-0000-4000-8000-000000000202', 'e2500000-0000-4000-8000-000000000103', 'audit_requirement',
   'Betriebspruefung 2021 bis 2023',
   'Belege des Jahres 2015 wurden bis zum Ende der Betriebspruefung zurueckgehalten.',
   '2026-06-30', 'released', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', '2026-07-15 09:00:00+00')
) AS v(id, sched, reason, basis, descr, expires, status, released_by, released_at)
JOIN retention_schedule s ON s.id = v.sched::uuid
ON CONFLICT (id) DO NOTHING;

-- One request per state of DELETION_TRANSITIONS, with the timestamps each
-- state implies.
INSERT INTO deletion_request (id, org_id, schedule_id, title, data_category,
                              record_count_estimate, affected_system_ids, status,
                              approved_by, approved_at, rejected_by, rejection_reason,
                              deletion_started_at, deletion_completed_at,
                              verified_by, verified_at, verification_method,
                              evidence_description, closed_at, created_by, created_at)
SELECT v.id::uuid, s.org_id, s.id, v.title, s.data_category, v.records, v.systems::jsonb,
       v.status, v.appr_by::uuid, v.appr_at::timestamptz, v.rej_by::uuid, v.rej_reason,
       v.started::timestamptz, v.completed::timestamptz, v.ver_by::uuid,
       v.ver_at::timestamptz, v.ver_method, v.evidence, v.closed::timestamptz,
       'd0e1f2a3-b4c5-6789-3456-abcdef012345', v.created::timestamptz
FROM (VALUES
  ('e2500000-0000-4000-8000-000000000301', 'e2500000-0000-4000-8000-000000000102',
   'Bewerbungen des Auswahlverfahrens Q4/2025', 214, '["Bewerbermanagement"]', 'closed',
   'd0e1f2a3-b4c5-6789-3456-abcdef012345', '2026-07-02 10:00:00+00', NULL, NULL,
   '2026-07-03 08:00:00+00', '2026-07-03 08:20:00+00',
   'd0e1f2a3-b4c5-6789-3456-abcdef012345', '2026-07-06 14:00:00+00', 'system_confirmation',
   'Loeschprotokoll des Bewerbermanagements: 214 Datensaetze, keine Fehler.',
   '2026-07-07 09:00:00+00', '2026-06-30 07:00:00+00'),
  ('e2500000-0000-4000-8000-000000000302', 'e2500000-0000-4000-8000-000000000106',
   'Besucherprotokolle Juni und Juli 2026', 1380, '["Besucheranmeldung"]', 'deletion_in_progress',
   'd0e1f2a3-b4c5-6789-3456-abcdef012345', '2026-10-14 11:00:00+00', NULL, NULL,
   '2026-10-15 06:00:00+00', NULL, NULL, NULL, NULL, NULL, NULL, '2026-10-13 07:00:00+00'),
  ('e2500000-0000-4000-8000-000000000303', 'e2500000-0000-4000-8000-000000000104',
   'Abgemeldete Newsletter-Empfaenger im CRM', 37, '["CRM-System"]', 'pending_approval',
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, '2026-10-16 07:00:00+00'),
  ('e2500000-0000-4000-8000-000000000304', 'e2500000-0000-4000-8000-000000000105',
   'Ansprechpartner beendeter Liefervertraege 2023', 52, '["ERP-System"]', 'identified',
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, '2026-10-19 07:00:00+00'),
  ('e2500000-0000-4000-8000-000000000305', 'e2500000-0000-4000-8000-000000000101',
   'Personalakten der 2015 ausgeschiedenen Mitarbeiter', 9, '["Personalverwaltung","Papierakte"]', 'rejected',
   NULL, NULL, 'd0e1f2a3-b4c5-6789-3456-abcdef012345',
   'Zwei der Akten unterliegen der Sperre wegen des laufenden arbeitsgerichtlichen Verfahrens; die uebrigen werden in einem eigenen Antrag erfasst.',
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, '2026-08-04 07:00:00+00')
) AS v(id, sched, title, records, systems, status, appr_by, appr_at, rej_by, rej_reason,
       started, completed, ver_by, ver_at, ver_method, evidence, closed, created)
JOIN retention_schedule s ON s.id = v.sched::uuid
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Consent types and records.
-- -----------------------------------------------------------------------------
INSERT INTO consent_type (id, org_id, name, purpose, description, collection_point,
                          legal_requirements, linked_ropa_entry_ids,
                          freely_given_status, specific_status, informed_status,
                          unambiguous_status, validity_notes, validity_assessed_by,
                          validity_assessed_at, created_by)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.name, v.purpose, v.descr,
       v.point, v.req::jsonb, v.ropa::jsonb, v.fg, v.sp, v.inf, v.unamb, v.notes,
       'd0e1f2a3-b4c5-6789-3456-abcdef012345', v.assessed::timestamptz,
       'd0e1f2a3-b4c5-6789-3456-abcdef012345'
FROM (VALUES
  ('e2500000-0000-4000-8000-000000000401', 'Newsletter', 'marketing',
   'Monatlicher Newsletter zu Produkten und Veranstaltungen.', 'website',
   '{"granular":true,"withdrawable":true,"ageVerification":false,"doubleOptIn":true}',
   '["d0000000-0000-0000-0000-000000000504"]',
   'valid', 'valid', 'valid', 'valid', 'Double-Opt-In, Abmeldelink in jeder Ausgabe.', '2026-02-10 10:00:00+00'),
  ('e2500000-0000-4000-8000-000000000402', 'Webanalyse', 'analytics',
   'Reichweitenmessung auf der Website.', 'website',
   '{"granular":true,"withdrawable":true,"ageVerification":false,"doubleOptIn":false}',
   '["d0000000-0000-0000-0000-000000000503"]',
   'questionable', 'valid', 'valid', 'valid',
   'Der Ablehnen-Knopf liegt in der zweiten Ebene des Banners; Anpassung beauftragt.', '2026-04-22 10:00:00+00'),
  ('e2500000-0000-4000-8000-000000000403', 'Kundenbefragung', 'research',
   'Zufriedenheitsbefragung nach Abschluss einer Reklamation.', 'email',
   '{"granular":true,"withdrawable":true,"ageVerification":false,"doubleOptIn":false}',
   '[]',
   NULL, NULL, NULL, NULL, NULL, NULL)
) AS v(id, name, purpose, descr, point, req, ropa, fg, sp, inf, unamb, notes, assessed)
ON CONFLICT (id) DO NOTHING;

-- Records are generated: per type a fixed number of data subjects, one a
-- week, every k-th withdrawn 120 days later. Identifiers are example
-- addresses, stored only as the salted hash.
INSERT INTO consent_record (id, org_id, consent_type_id, data_subject_identifier,
                            consent_given_at, consent_mechanism, consent_text_version,
                            withdrawn_at, withdrawal_mechanism, source_system, metadata)
SELECT ('e2500000-0000-4000-8000-00000000' || lpad((g.base + n)::text, 4, '0'))::uuid,
       t.org_id, t.id,
       encode(digest(t.org_id::text || ':' || g.prefix || n || '@example.com', 'sha256'), 'hex'),
       g.first_at + n * interval '7 days 3 hours',
       g.mechanism, g.text_version,
       CASE WHEN n % g.every = 0 THEN g.first_at + n * interval '7 days 3 hours' + interval '120 days' END,
       CASE WHEN n % g.every = 0 THEN g.withdrawal END,
       g.source, '{}'::jsonb
FROM (VALUES
  ('e2500000-0000-4000-8000-000000000401', 1000, 40, 6, 'newsletter', timestamptz '2025-02-03 10:00:00+00', 'double_opt_in', 'v2.1', 'Abmeldelink',   'Newsletter-System'),
  ('e2500000-0000-4000-8000-000000000402', 2000, 30, 4, 'besucher',   timestamptz '2025-03-10 09:00:00+00', 'checkbox',      'v3.0', 'Cookie-Banner', 'Website'),
  ('e2500000-0000-4000-8000-000000000403', 3000, 12, 12, 'kunde',     timestamptz '2025-06-02 08:00:00+00', 'checkbox',      'v1.0', 'E-Mail',        'Reklamationsportal')
) AS g(type_id, base, total, every, prefix, first_at, mechanism, text_version, withdrawal, source)
JOIN consent_type t ON t.id = g.type_id::uuid
CROSS JOIN LATERAL generate_series(1, g.total) AS n
ON CONFLICT (id) DO NOTHING;

-- The counters, computed the way consent-metrics-updater does.
UPDATE consent_type t
SET total_given      = m.given,
    total_withdrawn  = m.withdrawn,
    active_consents  = m.given - m.withdrawn,
    withdrawal_rate  = CASE WHEN m.given > 0 THEN round(m.withdrawn * 100.0 / m.given, 2) ELSE 0 END,
    metrics_updated_at = timestamptz '2026-10-20 02:00:00+00'
FROM (
  SELECT consent_type_id,
         count(*)::int AS given,
         count(withdrawn_at)::int AS withdrawn
  FROM consent_record
  WHERE consent_type_id IN ('e2500000-0000-4000-8000-000000000401',
                            'e2500000-0000-4000-8000-000000000402',
                            'e2500000-0000-4000-8000-000000000403')
  GROUP BY consent_type_id
) m
WHERE t.id = m.consent_type_id;

-- -----------------------------------------------------------------------------
-- Processor agreements with the Art. 28(3) checklist. The statuses string
-- holds one letter per checklist item in ART_28_CHECKLIST_ITEMS order:
-- c compliant, p partial, m missing.
-- -----------------------------------------------------------------------------
WITH items(ord, requirement, article, category) AS (VALUES
  ( 1, 'Subject matter and duration of processing defined',       'Art. 28(3)',            'scope'),
  ( 2, 'Nature and purpose of processing specified',              'Art. 28(3)',            'scope'),
  ( 3, 'Types of personal data specified',                        'Art. 28(3)',            'scope'),
  ( 4, 'Categories of data subjects specified',                   'Art. 28(3)',            'scope'),
  ( 5, 'Obligations and rights of the controller defined',        'Art. 28(3)',            'obligations'),
  ( 6, 'Processing only on documented instructions',              'Art. 28(3a)',           'instructions'),
  ( 7, 'Confidentiality obligation for processing staff',         'Art. 28(3b)',           'confidentiality'),
  ( 8, 'Appropriate technical and organizational measures',       'Art. 28(3c)/Art. 32',   'security'),
  ( 9, 'Sub-processor engagement conditions defined',             'Art. 28(3d)',           'sub_processors'),
  (10, 'Prior written authorization for sub-processors',          'Art. 28(2)',            'sub_processors'),
  (11, 'Assistance with data subject rights',                     'Art. 28(3e)',           'data_subjects'),
  (12, 'Assistance with security obligations (Art. 32-36)',       'Art. 28(3f)',           'security'),
  (13, 'Deletion or return of data after end of services',        'Art. 28(3g)',           'termination'),
  (14, 'Audit and inspection rights granted',                     'Art. 28(3h)',           'audit'),
  (15, 'Information obligation regarding instruction conflicts',  'Art. 28(3) last para',  'instructions'),
  (16, 'International transfer safeguards (if applicable)',       'Art. 28(3)/Art. 44-49', 'transfers')
),
agreements(id, vendor, name, dpo, activities, status, effective, expiry, review,
           marks, overall, subs, last_audit, next_audit, findings) AS (VALUES
  ('e2500000-0000-4000-8000-000000000501', 'd0000000-0000-0000-0000-000000000701', 'CloudNova GmbH',
   'datenschutz@cloudnova.example',
   '[{"description":"Betrieb der Cloud-Infrastruktur fuer ERP und CRM"},{"ropaEntryId":"d0000000-0000-0000-0000-000000000502","description":"Hosting der Kundenstammdaten"}]',
   'active', '2024-04-01', '2027-03-31', '2026-12-01',
   'cccccccccccccccc', 'compliant',
   '[{"name":"Colocation-Anbieter, Rechenzentrum Frankfurt","country":"DE","scope":"Colocation"},{"name":"Zweites Rechenzentrum des Anbieters, Basel","country":"CH","scope":"Sicherungskopien"}]',
   '2026-05-14', '2027-05-14', 0),
  ('e2500000-0000-4000-8000-000000000502', 'd0000000-0000-0000-0000-000000000703', 'PayPilot AG',
   'dsb@paypilot.example',
   '[{"ropaEntryId":"d0000000-0000-0000-0000-000000000505","description":"Lohn- und Gehaltsabrechnung"}]',
   'active', '2023-07-01', NULL, '2026-11-30',
   'cccccccccppccccp', 'partially_compliant',
   '[{"name":"Unterauftragnehmer des Anbieters fuer Fernwartung, Pune","country":"IN","scope":"Fernwartung"}]',
   '2025-10-08', '2026-10-08', 2),
  ('e2500000-0000-4000-8000-000000000503', 'd0000000-0000-0000-0000-000000000702', 'SalesTech CRM',
   NULL,
   '[{"ropaEntryId":"d0000000-0000-0000-0000-000000000502","description":"CRM-Software als Dienst, Supportzugriff"}]',
   'pending', NULL, NULL, NULL,
   'ccccccmcmmpcpccp', 'non_compliant',
   '[]',
   NULL, NULL, 0),
  ('e2500000-0000-4000-8000-000000000504', 'd0000000-0000-0000-0000-000000000704', 'FloorClean GmbH',
   'info@floorclean.example',
   '[{"description":"Reinigung der Bueros mit Zugang zu Arbeitsplaetzen"}]',
   'expired', '2022-07-01', '2026-06-30', NULL,
   'cccccccccccccccc', 'compliant',
   '[]',
   '2024-06-12', NULL, 0)
)
INSERT INTO processor_agreement (id, org_id, vendor_id, processor_name, processor_dpo_contact,
                                 processing_activities, agreement_status, effective_date,
                                 expiry_date, review_date, compliance_checklist,
                                 overall_compliance_status, authorized_sub_processors,
                                 last_audit_date, next_audit_date, audit_findings_count,
                                 created_by)
SELECT a.id::uuid, v.org_id, v.id, a.name, a.dpo, a.activities::jsonb, a.status,
       a.effective::date, a.expiry::date, a.review::date,
       (SELECT jsonb_agg(jsonb_build_object(
                 'requirement', i.requirement, 'article', i.article, 'category', i.category,
                 'status', CASE substr(a.marks, i.ord, 1)
                             WHEN 'c' THEN 'compliant' WHEN 'p' THEN 'partial' ELSE 'missing' END,
                 'notes', '') ORDER BY i.ord)
          FROM items i),
       a.overall, a.subs::jsonb, a.last_audit::date, a.next_audit::date, a.findings,
       'd0e1f2a3-b4c5-6789-3456-abcdef012345'
FROM agreements a
JOIN vendor v ON v.id = a.vendor::uuid
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Privacy by design. Scores per computePbdScore():
--   customer portal  principles 100 / 75 / 75   -> 83, one trigger  -> no DPIA
--   AI analysis      principles  75 / 25 / 100  -> 67, three triggers -> DPIA
--                    (the DPIA of seed_demo_02 that is still in progress)
-- -----------------------------------------------------------------------------
INSERT INTO pbd_assessment (id, org_id, project_name, project_description, project_type,
                            assessment_data, overall_score, dpia_criteria_met, dpia_required,
                            dpia_id, status, assessed_by, assessed_at, approved_by,
                            approved_at, improvement_actions, created_by)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.name, v.descr, v.ptype,
       v.data::jsonb, v.score, v.criteria::jsonb, v.dpia_required,
       (SELECT d.id FROM dpia d WHERE d.id = v.dpia::uuid), v.status, v.assessed_by::uuid,
       v.assessed_at::timestamptz, v.approved_by::uuid, v.approved_at::timestamptz,
       v.actions::jsonb, 'd0e1f2a3-b4c5-6789-3456-abcdef012345'
FROM (VALUES
  ('e2500000-0000-4000-8000-000000000601', 'Relaunch Kundenportal',
   'Neues Kundenportal mit Auftragsverfolgung und Reklamationen.', 'software_development',
   '[{"principle":"Proaktiv statt reaktiv","questions":[{"question":"Wurden Datenschutzanforderungen vor Projektbeginn erhoben?","answer":"yes"},{"question":"Gibt es eine Bedrohungsanalyse?","answer":"yes"}]},{"principle":"Datenschutz als Voreinstellung","questions":[{"question":"Sind optionale Felder standardmaessig leer?","answer":"yes"},{"question":"Ist die Speicherdauer je Datenfeld festgelegt?","answer":"partial","notes":"Fuer Reklamationsfotos noch offen."}]},{"principle":"Ende-zu-Ende-Sicherheit","questions":[{"question":"Ist die Uebertragung verschluesselt?","answer":"yes"},{"question":"Werden Daten nach Ablauf automatisch geloescht?","answer":"partial"}]}]',
   83,
   '[{"criterion":"systematic_monitoring","met":false},{"criterion":"sensitive_data","met":false},{"criterion":"large_scale","met":true},{"criterion":"vulnerable_subjects","met":false},{"criterion":"innovative_technology","met":false},{"criterion":"automated_decision","met":false},{"criterion":"cross_referencing","met":false},{"criterion":"profiling","met":false},{"criterion":"preventing_rights","met":false}]',
   false, NULL, 'approved',
   'd0e1f2a3-b4c5-6789-3456-abcdef012345', '2026-05-20 13:00:00+00',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-05-27 09:00:00+00',
   '[{"action":"Speicherdauer fuer Reklamationsfotos festlegen","status":"open"}]'),
  ('e2500000-0000-4000-8000-000000000602', 'KI-gestuetzte Kundenanalyse',
   'Bewertung der Abwanderungswahrscheinlichkeit aus Auftrags- und Reklamationsdaten.', 'data_initiative',
   '[{"principle":"Proaktiv statt reaktiv","questions":[{"question":"Wurden Datenschutzanforderungen vor Projektbeginn erhoben?","answer":"yes"},{"question":"Gibt es eine Bedrohungsanalyse?","answer":"partial"}]},{"principle":"Datenschutz als Voreinstellung","questions":[{"question":"Werden nur die noetigen Merkmale verarbeitet?","answer":"partial","notes":"Freitext der Reklamationen ist noch im Modell."},{"question":"Ist eine Pseudonymisierung umgesetzt?","answer":"no"}]},{"principle":"Ende-zu-Ende-Sicherheit","questions":[{"question":"Ist der Zugriff auf das Modell beschraenkt?","answer":"yes"},{"question":"Werden Trainingsdaten verschluesselt gespeichert?","answer":"yes"}]}]',
   67,
   '[{"criterion":"systematic_monitoring","met":false},{"criterion":"sensitive_data","met":false},{"criterion":"large_scale","met":true},{"criterion":"vulnerable_subjects","met":false},{"criterion":"innovative_technology","met":false},{"criterion":"automated_decision","met":true},{"criterion":"cross_referencing","met":false},{"criterion":"profiling","met":true},{"criterion":"preventing_rights","met":false}]',
   true, 'd0000000-0000-0000-0000-000000000541', 'completed',
   'd0e1f2a3-b4c5-6789-3456-abcdef012345', '2026-08-11 15:00:00+00', NULL, NULL,
   '[{"action":"Freitext aus den Trainingsdaten entfernen","status":"open"},{"action":"Pseudonymisierung der Kundennummer","status":"open"}]'),
  ('e2500000-0000-4000-8000-000000000603', 'Neues Zeiterfassungssystem',
   'Abloesung der Stempeluhren durch eine App.', 'business_process',
   '[]', NULL, '[]', false, NULL, 'draft', NULL, NULL, NULL, NULL, '[]')
) AS v(id, name, descr, ptype, data, score, criteria, dpia_required, dpia, status,
       assessed_by, assessed_at, approved_by, approved_at, actions)
ON CONFLICT (id) DO NOTHING;
