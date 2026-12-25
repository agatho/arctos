-- 0534_op531_architecture_change_vote_org_id.sql
--
-- Migration: 0534_op531_architecture_change_vote_org_id
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op531-eam-auditor-votes
--
-- [OP-531] architecture_change_vote carries its own org_id.
--
-- The votes on an EAM change request (0049) had no org_id. Since 0391 they
-- were isolated only through the parent row: one FOR ALL policy with
-- EXISTS (SELECT 1 FROM architecture_change_request p WHERE p.id =
-- change_request_id AND p.org_id = <org>). Every sibling EAM table is
-- isolated by its own org_id, which is what ADR-001 asks for ("org_id per
-- row") and what the audit trigger, the RLS coverage report and the
-- route code expect.
--
-- 1. org_id is added, backfilled from the change request, NOT NULL, with a
--    foreign key to organization and an index.
-- 2. A composite foreign key (change_request_id, org_id) ->
--    architecture_change_request (id, org_id) keeps the vote in the
--    organisation of its request. Foreign key checks bypass RLS, so without
--    it a session of organisation A could attach a vote stamped with A to a
--    request of organisation B whose id it knows. The parent policy of 0391
--    prevented that; the composite key keeps the guarantee once that policy
--    goes. It needs a unique key on (id, org_id) of the request, which is
--    trivially unique because id is the primary key.
-- 3. The parent policy is replaced by the four per-command policies the
--    sibling architecture_change_request has (0315 shape, NULLIF guard).
--    RLS stays enabled and forced.
--
-- The audit trigger architecture_change_vote_audit (0049) stays as it is;
-- it now records the organisation of each vote.

ALTER TABLE architecture_change_vote
  ADD COLUMN IF NOT EXISTS org_id uuid;

UPDATE architecture_change_vote v
   SET org_id = r.org_id
  FROM architecture_change_request r
 WHERE r.id = v.change_request_id
   AND v.org_id IS NULL;

ALTER TABLE architecture_change_vote
  ALTER COLUMN org_id SET NOT NULL;

DO $$ BEGIN
  ALTER TABLE architecture_change_vote
    ADD CONSTRAINT architecture_change_vote_org_id_organization_id_fk
    FOREIGN KEY (org_id) REFERENCES organization(id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS acr_id_org_uidx
  ON architecture_change_request (id, org_id);

DO $$ BEGIN
  ALTER TABLE architecture_change_vote
    ADD CONSTRAINT architecture_change_vote_request_org_fk
    FOREIGN KEY (change_request_id, org_id)
    REFERENCES architecture_change_request (id, org_id)
    ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS acv_org_idx
  ON architecture_change_vote (org_id);

ALTER TABLE architecture_change_vote ENABLE ROW LEVEL SECURITY;
ALTER TABLE architecture_change_vote FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS architecture_change_vote_parent_org_isolation
  ON architecture_change_vote;

DROP POLICY IF EXISTS architecture_change_vote_tenant_select
  ON architecture_change_vote;
CREATE POLICY architecture_change_vote_tenant_select
  ON architecture_change_vote FOR SELECT
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

DROP POLICY IF EXISTS architecture_change_vote_tenant_insert
  ON architecture_change_vote;
CREATE POLICY architecture_change_vote_tenant_insert
  ON architecture_change_vote FOR INSERT
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

DROP POLICY IF EXISTS architecture_change_vote_tenant_update
  ON architecture_change_vote;
CREATE POLICY architecture_change_vote_tenant_update
  ON architecture_change_vote FOR UPDATE
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

DROP POLICY IF EXISTS architecture_change_vote_tenant_delete
  ON architecture_change_vote;
CREATE POLICY architecture_change_vote_tenant_delete
  ON architecture_change_vote FOR DELETE
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
