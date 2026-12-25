-- 0520_op501_calendar_from_template.sql
--
-- Migration: 0520_op501_calendar_from_template
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: feat/op501-calendar-from-template
--
-- [OP-501] "Create from template" for the compliance calendar, announced by
-- 0104 and never built. An organisation picks templates from the platform
-- catalog c1040000-… (0519) and gets one recurring calendar event per
-- template.
--
-- Recurrence model: unchanged from OP-364. An event stores its first date and
-- its recurrence; the calendar derives every occurrence at query time
-- (start_at + n steps, n = 0, 1, …). Nothing is materialised, so there is no
-- "next occurrence" to create: it exists as soon as the series does. What was
-- missing is the state of a single occurrence. compliance_calendar_completion
-- records that occurrence n of an event is done; the calendar shows it as
-- completed (not overdue), and the next occurrence stays open.
--
-- compliance_calendar_event gains:
--   template_entry_id — the catalog entry the event was created from. The
--                       title and description are written in the creator's
--                       language; the template keeps both languages, so the
--                       calendar can show the template in the viewer's.
--   owner_id          — the person responsible; the calendar used created_by.
--
-- Idempotency: applying the same template twice with the same first date
-- creates one event, enforced by a partial unique index on
-- (org_id, template_entry_id, start_at) over live rows. A deleted event does
-- not block re-applying the template.

ALTER TABLE compliance_calendar_event
  ADD COLUMN IF NOT EXISTS template_entry_id uuid
    REFERENCES catalog_entry(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES "user"(id);

COMMENT ON COLUMN compliance_calendar_event.template_entry_id IS
  'OP-501: catalog entry (compliance calendar templates, 0519) the event was '
  'created from; NULL for events entered by hand.';
COMMENT ON COLUMN compliance_calendar_event.owner_id IS
  'OP-501: person responsible for the event; the calendar falls back to '
  'created_by when NULL.';

CREATE UNIQUE INDEX IF NOT EXISTS compliance_calendar_event_template_start_uidx
  ON compliance_calendar_event (org_id, template_entry_id, start_at)
  WHERE template_entry_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS compliance_calendar_completion (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id            uuid NOT NULL REFERENCES organization(id),
  event_id          uuid NOT NULL
                      REFERENCES compliance_calendar_event(id) ON DELETE CASCADE,
  occurrence_index  integer NOT NULL,
  occurrence_at     timestamptz NOT NULL,
  completed_at      timestamptz NOT NULL DEFAULT now(),
  completed_by      uuid REFERENCES "user"(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT compliance_calendar_completion_index_check
    CHECK (occurrence_index >= 0)
);

COMMENT ON TABLE compliance_calendar_completion IS
  'OP-501: an occurrence of a (recurring) compliance calendar event marked as '
  'done. Occurrence n is start_at + n recurrence steps; occurrence_at keeps '
  'the date it had when it was completed.';

CREATE UNIQUE INDEX IF NOT EXISTS compliance_calendar_completion_occurrence_uidx
  ON compliance_calendar_completion (event_id, occurrence_index);

CREATE INDEX IF NOT EXISTS compliance_calendar_completion_org_idx
  ON compliance_calendar_completion (org_id);

-- ── Tenant isolation ────────────────────────────────────────────────────
ALTER TABLE compliance_calendar_completion ENABLE ROW LEVEL SECURITY;
ALTER TABLE compliance_calendar_completion FORCE  ROW LEVEL SECURITY;

DROP POLICY IF EXISTS compliance_calendar_completion_org_isolation
  ON compliance_calendar_completion;
CREATE POLICY compliance_calendar_completion_org_isolation
  ON compliance_calendar_completion FOR ALL
  USING      (org_id = (NULLIF(current_setting('app.current_org_id', true), ''))::uuid)
  WITH CHECK (org_id = (NULLIF(current_setting('app.current_org_id', true), ''))::uuid);

-- ── Audit ───────────────────────────────────────────────────────────────
DROP TRIGGER IF EXISTS compliance_calendar_completion_audit_trigger
  ON compliance_calendar_completion;
CREATE TRIGGER compliance_calendar_completion_audit_trigger
  AFTER INSERT OR UPDATE OR DELETE ON compliance_calendar_completion
  FOR EACH ROW EXECUTE FUNCTION audit_trigger();
