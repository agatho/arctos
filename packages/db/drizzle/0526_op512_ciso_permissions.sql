-- 0526_op512_ciso_permissions.sql
--
-- Migration: 0526_op512_ciso_permissions
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op512-ciso-role
--
-- [OP-512] The role matrix (CLAUDE.md, "Role Matrix") gives the CISO / ISB
-- ISMS and ICS in full, ERM read (0319: the second line does not author
-- risks), and read access to audit, BCMS, DPMS, ESG and TPRM. The system role
-- `ciso` carried these rows in role_permission since 0096/0322, but nothing
-- read them at runtime: the custom-role fallback in withAuth only looks at
-- user_custom_role, and almost no explicit role list names `ciso`. An ISB
-- could not create a control, a policy, a programme step or an IS risk
-- scenario. withAuth now consults the matrix of the `ciso` system role
-- (apps/web/src/lib/api.ts); this migration completes the matrix:
--
--   ics        read  -> write   ("ISMS/ICS full")
--   dms        (none) -> write   the ISB writes the information security
--                                policies (ISO 27001 5.2)
--   programme  (none) -> write   the ISMS introduction programme
--
-- ERM stays read. Existing organisations are updated here; new ones get the
-- rows from the trigger function below.

-- Not SECURITY DEFINER: it runs from the trigger function below, which
-- already is, and from this migration as its owner.
CREATE OR REPLACE FUNCTION op512_ciso_permissions(p_org uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
BEGIN
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, m.key, m.action
    FROM custom_role cr
   CROSS JOIN (VALUES ('ics', 'write'), ('dms', 'write'), ('programme', 'write'))
         AS m(key, action)
   WHERE cr.system_role_key = 'ciso' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO UPDATE
     SET action = EXCLUDED.action
   WHERE role_permission.action IN ('none', 'read');
END
$fn$;

REVOKE ALL ON FUNCTION op512_ciso_permissions(uuid) FROM PUBLIC;

SELECT op512_ciso_permissions(id) FROM organization;

CREATE OR REPLACE FUNCTION organization_install_system_roles()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $trg$
BEGIN
  PERFORM install_system_roles(NEW.id);
  PERFORM op512_ciso_permissions(NEW.id);
  RETURN NEW;
END
$trg$;
