-- 0515_op491_dd_clarification_request.sql
--
-- Migration: 0515_op491_dd_clarification_request
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: fix/op491-dd-results-review
--
-- [OP-491] The due-diligence results page offered "Request clarification",
-- but the button did nothing and there was nowhere to record a request. A
-- reviewer can now send a submitted, not yet accepted questionnaire back to
-- the supplier with a message and, optionally, the questions it concerns
-- (POST /api/v1/dd-sessions/:id/request-clarification). The session goes back
-- to 'in_progress' so the portal lets the supplier edit again; the request is
-- recorded here and marked resolved when the supplier submits again.
--
-- question_ids is a plain uuid[] rather than a join table: the list is
-- informational (which questions the supplier should look at), is written
-- once with the request and never edited, and the questions belong to the
-- session's template, which the route checks before inserting.

CREATE TABLE IF NOT EXISTS dd_clarification_request (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES organization(id),
  session_id    uuid NOT NULL REFERENCES dd_session(id) ON DELETE CASCADE,
  message       text NOT NULL,
  question_ids  uuid[] NOT NULL DEFAULT '{}',
  requested_by  uuid REFERENCES "user"(id),
  requested_at  timestamptz NOT NULL DEFAULT now(),
  resolved_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dd_clarification_request_message_length
    CHECK (char_length(btrim(message)) BETWEEN 1 AND 4000),
  CONSTRAINT dd_clarification_request_resolved_after_request
    CHECK (resolved_at IS NULL OR resolved_at >= requested_at)
);

COMMENT ON TABLE dd_clarification_request IS
  'OP-491: a reviewer''s request for clarification on a submitted '
  'due-diligence questionnaire. Reopens the session for the supplier; '
  'resolved_at is set when the supplier submits again.';
COMMENT ON COLUMN dd_clarification_request.question_ids IS
  'OP-491: the questions the request concerns (questions of the session''s '
  'template); empty when the request is about the questionnaire as a whole.';
COMMENT ON COLUMN dd_clarification_request.resolved_at IS
  'OP-491: when the supplier re-submitted the questionnaire; NULL while the '
  'request is open.';

CREATE INDEX IF NOT EXISTS dd_clarification_request_session_idx
  ON dd_clarification_request (session_id, requested_at DESC);

CREATE INDEX IF NOT EXISTS dd_clarification_request_org_idx
  ON dd_clarification_request (org_id);

-- A session can only be reopened from 'submitted', so at most one request is
-- open at a time. The index makes that an invariant rather than a habit.
CREATE UNIQUE INDEX IF NOT EXISTS dd_clarification_request_one_open_uidx
  ON dd_clarification_request (session_id)
  WHERE resolved_at IS NULL;

-- ── Tenant isolation ────────────────────────────────────────────────────
ALTER TABLE dd_clarification_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE dd_clarification_request FORCE  ROW LEVEL SECURITY;

DROP POLICY IF EXISTS dd_clarification_request_org_isolation
  ON dd_clarification_request;
CREATE POLICY dd_clarification_request_org_isolation
  ON dd_clarification_request FOR ALL
  USING      (org_id = (NULLIF(current_setting('app.current_org_id', true), ''))::uuid)
  WITH CHECK (org_id = (NULLIF(current_setting('app.current_org_id', true), ''))::uuid);

-- ── Audit ───────────────────────────────────────────────────────────────
DROP TRIGGER IF EXISTS dd_clarification_request_audit_trigger
  ON dd_clarification_request;
CREATE TRIGGER dd_clarification_request_audit_trigger
  AFTER INSERT OR UPDATE OR DELETE ON dd_clarification_request
  FOR EACH ROW EXECUTE FUNCTION audit_trigger();
