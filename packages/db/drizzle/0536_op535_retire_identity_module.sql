-- 0536_op535_retire_identity_module.sql
--
-- Migration: 0536_op535_retire_identity_module
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: feature/op535-orphan-identity-module
--
-- Retire the orphaned module definition 'identity'.
--
-- [OP-535] 0032_sprint20_sso_scim.sql seeded a module_definition row
-- 'identity' (SSO, SCIM). The key was never added to MODULE_KEYS in
-- packages/shared/src/modules.ts, and no route or page gates on it: the SSO
-- and SCIM settings live under /admin/sso and are protected by the admin
-- role, the SCIM endpoints by their bearer token. The modules admin screen
-- still listed the row with a switch, and every attempt to switch it failed
-- with 400 "Unknown module key: 'identity'". A switch that cannot work and
-- would change nothing if it did is removed, not repaired: gating sign-in
-- behind a module toggle would let an administrator lock every user out.
--
-- Dependent rows first: module_config has a plain foreign key on the key
-- (ON DELETE NO ACTION), module_nav_item cascades but is cleared explicitly.
-- Idempotent: every statement is a no-op once the row is gone.
-- packages/db/tests/unit/module-definition-keys.test.ts keeps SQL-seeded
-- module keys and MODULE_KEYS aligned from here on.

BEGIN;

DELETE FROM module_config WHERE module_key = 'identity';

DELETE FROM module_nav_item WHERE module_key = 'identity';

DELETE FROM module_definition WHERE module_key = 'identity';

COMMIT;
