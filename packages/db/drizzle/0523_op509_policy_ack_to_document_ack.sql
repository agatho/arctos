-- 0523_op509_policy_ack_to_document_ack.sql
--
-- Migration: 0523_op509_policy_ack_to_document_ack
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op509-walkthrough-findings
--
-- [OP-509] A document that requires acknowledgment is confirmed in two
-- places: the document's own acknowledgment (one row per user, with the
-- version) and the policy distribution (policy_acknowledgment, with read
-- time, quiz and checksum). Confirming through a distribution never wrote the
-- first, so the document list and the document's acknowledgment status
-- reported 0 % for a policy whose distribution showed 3 of 4 confirmations.
--
-- The acknowledge route now records both. This carries over every
-- confirmation given through a distribution before: the highest distributed
-- version a user confirmed, never lowering a version already recorded.

INSERT INTO acknowledgment (org_id, document_id, user_id, version_acknowledged, acknowledged_at)
SELECT DISTINCT ON (pd.document_id, pa.user_id)
       pa.org_id, pd.document_id, pa.user_id, pd.document_version, pa.acknowledged_at
  FROM policy_acknowledgment pa
  JOIN policy_distribution pd ON pd.id = pa.distribution_id
 WHERE pa.status = 'acknowledged'
   AND pa.acknowledged_at IS NOT NULL
 ORDER BY pd.document_id, pa.user_id, pd.document_version DESC, pa.acknowledged_at DESC
ON CONFLICT (document_id, user_id) DO UPDATE
   SET version_acknowledged = GREATEST(acknowledgment.version_acknowledged,
                                       EXCLUDED.version_acknowledged),
       acknowledged_at = CASE
         WHEN EXCLUDED.version_acknowledged > acknowledgment.version_acknowledged
           THEN EXCLUDED.acknowledged_at
         ELSE acknowledgment.acknowledged_at
       END;
