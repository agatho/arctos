-- 0513_op487_policy_attestation_split.sql
--
-- Migration: 0513_op487_policy_attestation_split
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op487-policy-attestation-split
--
-- [OP-487] Two mechanisms asked users to confirm they had read a policy:
-- the policy distribution (policy_distribution / policy_acknowledgment,
-- with version binding, read time, quiz and checksum) and the attestation
-- campaign of type "policy" (attestation_campaign / attestation_response,
-- a bare yes/no per user and document). A user saw the same policy twice
-- under "My policies", the compliance figures came from two places, and an
-- acknowledgement in one only answered the other through a side effect.
--
-- From now on policies are read and acknowledged through distributions
-- only. Attestation campaigns cover the other confirmations — training,
-- rights recertification and access reviews — and name the controls they
-- concern instead of documents.
--
-- This migration
--   1. adds control_ids, the conversion marker and the overdue marker to
--      attestation_campaign,
--   2. converts every policy campaign into one distribution per document,
--      carrying the target group, deadline, reminder days, status and every
--      answer (acknowledged stays acknowledged with its time; an answer
--      still open is pending, or overdue once the deadline has passed;
--      declined and expired answers become overdue — a distribution has no
--      "declined", and the user must still acknowledge),
--   3. keeps the converted campaigns and their answers untouched apart from
--      the marker, so nothing is lost; the API no longer lists them,
--   4. forbids new policy campaigns.

ALTER TABLE attestation_campaign
  ADD COLUMN IF NOT EXISTS control_ids uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS converted_to_distribution_at timestamptz,
  ADD COLUMN IF NOT EXISTS overdue_notified_at timestamptz;

COMMENT ON COLUMN attestation_campaign.control_ids IS
  'OP-487: the controls the attested statement concerns (access review, '
  'rights recertification, training).';
COMMENT ON COLUMN attestation_campaign.converted_to_distribution_at IS
  'OP-487: set on former policy campaigns when 0513 converted them into '
  'policy distributions; such campaigns are kept for the record only.';
COMMENT ON COLUMN attestation_campaign.overdue_notified_at IS
  'OP-487: when the campaign owner was told that answers are overdue.';

DO $$
DECLARE
  c record;
  d record;
  dist_id uuid;
  past_due boolean;
BEGIN
  FOR c IN
    SELECT * FROM attestation_campaign
     WHERE campaign_type = 'policy'
       AND converted_to_distribution_at IS NULL
  LOOP
    past_due := c.due_date < (now() AT TIME ZONE 'Europe/Berlin')::date;
    FOR d IN
      SELECT doc.id, doc.title, COALESCE(doc.current_version, 1) AS version
        FROM document doc
       WHERE doc.org_id = c.org_id
         AND doc.id = ANY (COALESCE(c.policy_ids, '{}'))
    LOOP
      INSERT INTO policy_distribution
        (org_id, document_id, document_version, title, target_scope, deadline,
         is_mandatory, reminder_days_before, status, distributed_at,
         distributed_by, created_by, created_at, updated_at)
      VALUES
        (c.org_id, d.id, d.version, left(d.title, 500),
         jsonb_build_object(
           'departments', '[]'::jsonb,
           'roles', CASE WHEN c.target_role IS NULL THEN '[]'::jsonb
                         ELSE jsonb_build_array(c.target_role) END,
           'userIds', to_jsonb(COALESCE(c.target_users, '{}')),
           'allUsers', false),
         (c.due_date + time '23:59:59') AT TIME ZONE 'Europe/Berlin',
         true,
         to_jsonb(COALESCE(c.reminder_days, '{7,3,1}')),
         CASE c.status WHEN 'draft' THEN 'draft'
                       WHEN 'active' THEN 'active'
                       ELSE 'closed' END,
         c.started_at,
         CASE WHEN c.started_at IS NULL THEN NULL ELSE c.created_by END,
         c.created_by, c.created_at, now())
      RETURNING id INTO dist_id;

      INSERT INTO policy_acknowledgment
        (org_id, distribution_id, user_id, status, acknowledged_at,
         document_hash_source, created_at, updated_at)
      SELECT c.org_id, dist_id, r.user_id,
             CASE
               WHEN r.response = 'acknowledged' THEN 'acknowledged'
               WHEN r.response = 'pending' AND NOT past_due THEN 'pending'
               ELSE 'overdue'
             END,
             CASE WHEN r.response = 'acknowledged' THEN r.attested_at END,
             'none', r.created_at, now()
        FROM attestation_response r
       WHERE r.campaign_id = c.id
         AND r.policy_id = d.id
      ON CONFLICT (distribution_id, user_id) DO NOTHING;
    END LOOP;

    UPDATE attestation_campaign
       SET converted_to_distribution_at = now()
     WHERE id = c.id;
  END LOOP;
END $$;

ALTER TABLE attestation_campaign
  ALTER COLUMN campaign_type SET DEFAULT 'access_review';

ALTER TABLE attestation_campaign
  DROP CONSTRAINT IF EXISTS attestation_campaign_no_policy_type;
ALTER TABLE attestation_campaign
  ADD CONSTRAINT attestation_campaign_no_policy_type
  CHECK (campaign_type <> 'policy' OR converted_to_distribution_at IS NOT NULL);
