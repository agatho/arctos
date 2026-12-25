-- 0547_incident_timeline_action_types.sql
--
-- Migration: 0547_incident_timeline_action_types
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/incident-timeline-action-types
--
-- The CHECK on incident_timeline_entry.action_type and the application have
-- named two different vocabularies since migration 0125:
--
--   database (0125)   detected, reported, escalated, contained, mitigated,
--                     resolved, post_mortem, other
--   application       detection, triage, containment, communication,
--                     escalation, recovery, eradication, lessons_learned,
--                     other                    (createIncidentTimelineEntrySchema
--                                               and the select on the incident page)
--   playbook engine   playbook_activated, phase_advanced, playbook_completed,
--                     playbook_aborted
--
-- The only value both sides share is 'other'. Consequences:
--
--   * every timeline entry a user adds with a type other than "other" is
--     accepted by the API validation and then rejected by the database;
--   * activating a playbook writes the activation row and all its tasks and
--     only then inserts a 'playbook_activated' entry, which the CHECK rejects
--     -- outside a transaction. The request fails, the activation stays, and
--     a retry answers "already activated". Advancing, completing and aborting
--     a playbook and the playbook-phase-escalation cron fail the same way.
--
-- The application vocabulary is the one with labels in both languages and a
-- UI, so the constraint follows it. The seven values of 0125 stay allowed:
-- nothing writes them any more, but a row that carries one must not make this
-- migration fail.

ALTER TABLE incident_timeline_entry
  DROP CONSTRAINT IF EXISTS ite_action_type_check;

ALTER TABLE incident_timeline_entry
  ADD CONSTRAINT ite_action_type_check
  CHECK (action_type IN (
    -- application (packages/shared/src/schemas/isms.ts)
    'detection', 'triage', 'containment', 'communication', 'escalation',
    'recovery', 'eradication', 'lessons_learned', 'other',
    -- playbook engine and playbook-phase-escalation cron
    'playbook_activated', 'phase_advanced', 'playbook_completed',
    'playbook_aborted',
    -- vocabulary of migration 0125, kept for rows that already carry it
    'detected', 'reported', 'escalated', 'contained', 'mitigated',
    'resolved', 'post_mortem'
  ));
