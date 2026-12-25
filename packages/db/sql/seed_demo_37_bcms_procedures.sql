-- =============================================================================
-- ARCTOS demo data seed 37 -- business continuity, third part: contact trees,
-- exercise lessons, recovery procedures (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   crisis_contact_tree       alerting chains
--   crisis_contact_node       the chain's members and their escalation
--   bc_exercise_lesson        exercise detail, lessons learned
--   recovery_procedure        recovery procedures per process or asset
--   recovery_procedure_step   their steps
--
-- Every row is written the way its create route writes it, and no further:
--
--   * POST /bcms/contact-trees sets the author; nothing records a review, so
--     last_reviewed_at and next_review_at stay empty.
--   * POST /bcms/contact-trees/[treeId]/nodes takes the body as it is; the
--     sort order keeps its default.
--   * POST /bcms/exercises/[id]/lessons stores the lesson as `open`; no route
--     changes a lesson or creates its task.
--   * POST /bcms/recovery-procedures creates a draft and its steps, numbered
--     from 0, with the dependency on an earlier step. No route approves a
--     procedure, completes a step or validates one in an exercise, so all of
--     them stay drafts with open steps.
--
-- The lessons are the ones seed_demo_05 records for its ransomware tabletop
-- exercise (licence activation at the recovery site, outdated customer
-- templates); the recovery procedures belong to the ERP system of
-- seed_demo_01, whose failover that exercise missed by 35 minutes, and to
-- the incident response process of seed_demo_09.
--
-- crisis_communication_log is NOT seeded: nothing in the product writes it,
-- and the crisis transition counts its entries as a fixed 0 (OP-353). A
-- seeded log would show alerting that the product cannot do.
--
-- Depends on: seed_demo_00 (personas), 01 (ERP asset), 05 (exercise),
-- 09 (processes). Rows whose parent is missing are skipped.
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e3700000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', true);
SELECT set_config('app.current_user_email', 'demo.bcm@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Lisa Wagner', true);

-- -----------------------------------------------------------------------------
-- Contact trees and their members.
-- -----------------------------------------------------------------------------
INSERT INTO crisis_contact_tree (id, org_id, name, crisis_type, review_cycle_months, created_by)
SELECT v.id::uuid, o.id, v.name, v.ctype, v.cycle, 'e5f6a7b8-c9d0-1234-ef01-56789abcdef0'
FROM (VALUES
  ('e3700000-0000-4000-8000-000000000101', 'Alarmierungskette IT-Krise',          'it_crisis',        6),
  ('e3700000-0000-4000-8000-000000000102', 'Alarmierungskette Lieferantenausfall', 'supplier_failure', 12)
) AS v(id, name, ctype, cycle)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

-- Roots first, then the members below them: the node route checks that a
-- parent exists.
INSERT INTO crisis_contact_node (id, tree_id, parent_node_id, role_title, user_id, name, phone,
                                 email, escalation_minutes, deputy_user_id, deputy_name,
                                 deputy_phone, deputy_email)
SELECT v.id::uuid, t.id, NULL, v.role, v.uid::uuid, v.name, v.phone, v.email, v.esc,
       v.dep::uuid, v.dep_name, v.dep_phone, v.dep_email
FROM (VALUES
  ('e3700000-0000-4000-8000-000000000201', 'e3700000-0000-4000-8000-000000000101', 'Leitung Krisenstab',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'Sarah Mueller', 'Durchwahl 4101', 'demo.ciso@arctos.dev', 10,
   'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', 'Lisa Wagner', 'Durchwahl 4105', 'demo.bcm@arctos.dev'),
  ('e3700000-0000-4000-8000-000000000211', 'e3700000-0000-4000-8000-000000000102', 'BCM-Beauftragte',
   'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', 'Lisa Wagner', 'Durchwahl 4105', 'demo.bcm@arctos.dev', 30,
   NULL, NULL, NULL, NULL)
) AS v(id, tree, role, uid, name, phone, email, esc, dep, dep_name, dep_phone, dep_email)
JOIN crisis_contact_tree t ON t.id = v.tree::uuid
ON CONFLICT (id) DO NOTHING;

INSERT INTO crisis_contact_node (id, tree_id, parent_node_id, role_title, user_id, name, phone,
                                 email, escalation_minutes, deputy_user_id, deputy_name,
                                 deputy_phone, deputy_email)
SELECT v.id::uuid, p.tree_id, p.id, v.role, v.uid::uuid, v.name, v.phone, v.email, v.esc,
       v.dep::uuid, v.dep_name, v.dep_phone, v.dep_email
FROM (VALUES
  ('e3700000-0000-4000-8000-000000000202', 'e3700000-0000-4000-8000-000000000201', 'IT-Sicherheit',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 'Markus Bauer', 'Durchwahl 4102', 'demo.security@arctos.dev', 15,
   NULL, NULL, NULL, NULL),
  ('e3700000-0000-4000-8000-000000000203', 'e3700000-0000-4000-8000-000000000201', 'Krisenkommunikation',
   'd4e5f6a7-b8c9-0123-def0-456789abcdef', 'Thomas Schmidt', 'Durchwahl 4103', 'demo.compliance@arctos.dev', 15,
   NULL, NULL, NULL, NULL),
  ('e3700000-0000-4000-8000-000000000204', 'e3700000-0000-4000-8000-000000000201', 'Datenschutz',
   'd0e1f2a3-b4c5-6789-3456-abcdef012345', 'Dr. Julia Krause', 'Durchwahl 4104', 'demo.dpo@arctos.dev', 30,
   NULL, NULL, NULL, NULL),
  ('e3700000-0000-4000-8000-000000000212', 'e3700000-0000-4000-8000-000000000211', 'Einkauf und Vertraege',
   'f6a7b8c9-d0e1-2345-f012-6789abcdef01', 'Michael Hoffmann', 'Durchwahl 4120', 'demo.contracts@arctos.dev', 60,
   NULL, NULL, NULL, NULL),
  ('e3700000-0000-4000-8000-000000000213', 'e3700000-0000-4000-8000-000000000211', 'Qualitaetsmanagement',
   'a7b8c9d0-e1f2-3456-0123-789abcdef012', 'Andrea Fischer', 'Durchwahl 4130', 'demo.qm@arctos.dev', 60,
   NULL, NULL, NULL, NULL)
) AS v(id, parent, role, uid, name, phone, email, esc, dep, dep_name, dep_phone, dep_email)
JOIN crisis_contact_node p ON p.id = v.parent::uuid
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Lessons from the ransomware tabletop exercise of seed_demo_05.
-- -----------------------------------------------------------------------------
INSERT INTO bc_exercise_lesson (id, exercise_id, org_id, lesson, category, severity,
                                improvement_action, action_owner_id, action_deadline)
SELECT v.id::uuid, e.id, e.org_id, v.lesson, v.cat, v.sev, v.action, v.owner::uuid, v.deadline::date
FROM (VALUES
  ('e3700000-0000-4000-8000-000000000301', 'technology', 'high',
   'Der ERP-Failover dauerte 4 h 35 min statt der vorgesehenen 4 h, weil die Lizenzaktivierung am Ausweichstandort eine Verbindung zum Hersteller brauchte.',
   'Offline-Lizenzschluessel fuer alle ERP-Komponenten am Ausweichstandort hinterlegen und im naechsten Test pruefen.',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '2026-05-31'),
  ('e3700000-0000-4000-8000-000000000302', 'communication', 'medium',
   'Die Kommunikationsvorlagen fuer Kunden waren nicht aktuell und mussten waehrend der Uebung umgeschrieben werden.',
   'Kundenvorlagen ueberarbeiten und als Teil der Plan-Ueberpruefung jaehrlich freigeben lassen.',
   'd4e5f6a7-b8c9-0123-def0-456789abcdef', '2026-04-30'),
  ('e3700000-0000-4000-8000-000000000303', 'coordination', 'low',
   'Die Alarmierung des Krisenstabs war nach 12 Minuten abgeschlossen, innerhalb des Ziels von 15 Minuten.',
   NULL, NULL, NULL)
) AS v(id, cat, sev, lesson, action, owner, deadline)
JOIN bc_exercise e ON e.id = 'd0000000-0000-0000-0000-000000000860'
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Recovery procedures, drafts with open steps as the create route leaves them.
-- -----------------------------------------------------------------------------
INSERT INTO recovery_procedure (id, org_id, title, description, entity_type, entity_id,
                                review_cycle_months, created_by)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.title, v.descr, v.etype,
       v.eid::uuid, v.cycle, 'e5f6a7b8-c9d0-1234-ef01-56789abcdef0'
FROM (VALUES
  ('e3700000-0000-4000-8000-000000000401', 'Wiederanlauf ERP-System am Ausweichstandort',
   'Failover des ERP-Systems auf den Ausweichstandort innerhalb der RTO von 4 Stunden.',
   'asset', 'd0000000-0000-0000-0000-000000000402', 6),
  ('e3700000-0000-4000-8000-000000000402', 'Notbetrieb Incident-Response bei Ausfall des Ticketsystems',
   'Vorfallbearbeitung ohne Ticketsystem, bis dieses wieder verfuegbar ist.',
   'process', 'd0000000-0000-0000-0000-000000000C01', 12)
) AS v(id, title, descr, etype, eid, cycle)
WHERE (v.etype = 'asset'   AND EXISTS (SELECT 1 FROM asset   a WHERE a.id = v.eid::uuid))
   OR (v.etype = 'process' AND EXISTS (SELECT 1 FROM process p WHERE p.id = v.eid::uuid))
ON CONFLICT (id) DO NOTHING;

-- Steps are numbered from 0 like the route does; a dependency points at the
-- id of the earlier step.
INSERT INTO recovery_procedure_step (id, procedure_id, sort_order, title, description,
                                     responsible_role, estimated_duration_minutes,
                                     required_resources, depends_on_step_id)
SELECT v.id::uuid, r.id, v.ord, v.title, v.descr, v.role, v.mins, v.res, v.dep::uuid
FROM (VALUES
  ('e3700000-0000-4000-8000-000000000501', 'e3700000-0000-4000-8000-000000000401', 0,
   'Failover-Entscheidung treffen', 'Krisenstab bestaetigt den Ausfall am Hauptstandort und gibt den Failover frei.',
   'Leitung Krisenstab', 15, NULL, NULL),
  ('e3700000-0000-4000-8000-000000000502', 'e3700000-0000-4000-8000-000000000401', 1,
   'Datenbank am Ausweichstandort aktivieren', 'Replikat zur primaeren Datenbank heraufstufen und Konsistenz pruefen.',
   'IT-Betrieb', 60, 'Zugang zum Ausweichrechenzentrum, Runbook Datenbank', 'e3700000-0000-4000-8000-000000000501'),
  ('e3700000-0000-4000-8000-000000000503', 'e3700000-0000-4000-8000-000000000401', 2,
   'Lizenzen offline aktivieren', 'Hinterlegte Offline-Lizenzschluessel einspielen; Lehre aus der Tabletop-Uebung Q1 2026.',
   'IT-Betrieb', 30, 'Offline-Lizenzschluessel im Tresor des Ausweichstandorts', 'e3700000-0000-4000-8000-000000000502'),
  ('e3700000-0000-4000-8000-000000000504', 'e3700000-0000-4000-8000-000000000401', 3,
   'Anwendungsserver starten und Funktionstest', 'Anwendungsserver starten, Schnittstellen pruefen, Stichprobe mit Fachbereichen.',
   'IT-Betrieb', 90, NULL, 'e3700000-0000-4000-8000-000000000503'),
  ('e3700000-0000-4000-8000-000000000505', 'e3700000-0000-4000-8000-000000000401', 4,
   'Freigabe an Fachbereiche melden', 'Wiederanlauf an den Krisenstab und die Fachbereiche melden.',
   'Krisenkommunikation', 15, NULL, 'e3700000-0000-4000-8000-000000000504'),
  ('e3700000-0000-4000-8000-000000000511', 'e3700000-0000-4000-8000-000000000402', 0,
   'Erfassung auf Papiervorlage umstellen', 'Vorfaelle mit der Notfallvorlage erfassen und laufend nummerieren.',
   'IT-Sicherheit', 10, 'Ausgedruckte Notfallvorlagen', NULL),
  ('e3700000-0000-4000-8000-000000000512', 'e3700000-0000-4000-8000-000000000402', 1,
   'Meldefristen manuell ueberwachen', 'Fristen fuer Meldungen nach NIS2 und DSGVO in einer Liste fuehren.',
   'Datenschutz', 20, NULL, 'e3700000-0000-4000-8000-000000000511'),
  ('e3700000-0000-4000-8000-000000000513', 'e3700000-0000-4000-8000-000000000402', 2,
   'Nacherfassung im Ticketsystem', 'Nach Wiederanlauf alle Papiervorgaenge im Ticketsystem nacherfassen.',
   'IT-Sicherheit', 60, NULL, 'e3700000-0000-4000-8000-000000000512')
) AS v(id, proc, ord, title, descr, role, mins, res, dep)
JOIN recovery_procedure r ON r.id = v.proc::uuid
ON CONFLICT (id) DO NOTHING;
