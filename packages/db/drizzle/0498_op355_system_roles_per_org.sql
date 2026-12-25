-- 0498_op355_system_roles_per_org.sql
--
-- Migration: 0498_op355_system_roles_per_org
-- Breaking: no
-- Estimated-Duration: 5
-- Locking: no
-- Compensating-Required: no
-- Reviewer: fix/op355-system-roles-per-org
--
-- [OP-355] Every organisation gets the system roles and their permission
-- matrix, not only the ones that existed when 0095/0096 ran.
--
-- 0095 and 0096 created the 19 system roles and 0095, 0096 and 0322 their
-- permission matrix with INSERT ... SELECT FROM organization, i.e. for the
-- organisations that existed at that moment; 0319 then changed one
-- permission. On a fresh installation that is no organisation at all:
-- measured 0 rows in custom_role on two freshly migrated databases. Step
-- RACI, lane carriers, SoD rules, "my processes" and the fallback grants via
-- user_custom_role all build on these roles.
--
-- WHAT THIS MIGRATION DOES
--
--   1. install_system_roles(p_org) runs exactly the statements of 0095, 0096
--      and 0322, each restricted to one organisation (generated from those
--      files, not retyped), then the 0319 correction for that organisation.
--      Every statement is ON CONFLICT DO NOTHING, so calling it twice, or for
--      an organisation that already has the roles, changes nothing.
--   2. An AFTER INSERT trigger on organization calls it, so every way of
--      creating an organisation -- POST /organizations, the approval of a
--      self-registration, the demo seed, an operator at the prompt -- gets
--      the roles in the same transaction, with no call site to forget.
--   3. A backfill for every organisation that exists now.
--
-- WHY SECURITY DEFINER
--
-- custom_role and role_permission are tenant tables with forced RLS, and an
-- organisation is created while the session still acts in the context of
-- its parent (or of none). The rows for the NEW organisation would fail the
-- insert policy. The function runs as its owner (the migration role) with a
-- fixed search_path; EXECUTE is revoked from PUBLIC, so the application can
-- only reach it through the trigger, i.e. by creating an organisation, which
-- RLS on organization already governs (0438).

CREATE OR REPLACE FUNCTION install_system_roles(p_org uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $install$
BEGIN
  -- from 0095_custom_roles_permissions.sql
  INSERT INTO custom_role (org_id, name, description, color, is_system, system_role_key)
  SELECT o.id, r.name, r.description, r.color, true, r.key
  FROM organization o
  CROSS JOIN (VALUES
    ('admin',                  'Administrator',              'Voller Zugriff auf alle Module und Einstellungen', '#7c3aed'),
    ('risk_manager',           'Risikomanager',              'ERM, ISMS, BCMS, TPRM — Risikobewertung und -behandlung', '#2563eb'),
    ('control_owner',          'Kontrollverantwortlicher',   'ICS — Eigene Kontrollen, Testergebnisse, Nachweise', '#0d9488'),
    ('auditor',                'Auditor',                    'Audit-Management, Read-Only auf andere Module', '#ea580c'),
    ('dpo',                    'Datenschutzbeauftragter',    'DPMS — VVT, DSFA, DSR, Datenpannen', '#4f46e5'),
    ('process_owner',          'Prozessverantwortlicher',    'BPM — Eigene Prozesse, BPMN-Editor', '#16a34a'),
    ('esg_manager',            'ESG-Manager',                'ESG — Wesentlichkeit, Emissionen, Ziele, Berichte', '#059669'),
    ('esg_contributor',        'ESG-Dateneingeber',          'ESG — Dateneingabe und Messwerte', '#65a30d'),
    ('viewer',                 'Betrachter',                 'Read-Only auf alle freigegebenen Module', '#6b7280'),
    ('whistleblowing_officer', 'Hinweisgeberbeauftragter',   'Nur Whistleblowing — rechtlich isoliert', '#dc2626'),
    ('ombudsperson',           'Ombudsperson',               'Externe Ombudsperson fuer Hinweisgeberfaelle', '#991b1b')
  ) AS r(key, name, description, color)
  WHERE o.id = p_org
  ON CONFLICT (org_id, name) DO NOTHING;

  -- from 0096_additional_system_roles.sql
  INSERT INTO custom_role (org_id, name, description, color, is_system, system_role_key)
  SELECT o.id, r.name, r.description, r.color, true, r.key
  FROM organization o
  CROSS JOIN (VALUES
    ('compliance_officer', 'Compliance Officer',         'Compliance-Management: ERM + ICS + Audit + DPMS cross-modular', '#6366f1'),
    ('ciso',               'CISO / ISB',                 'Informationssicherheitsbeauftragter: ISMS Admin, ERM + BCMS Lesen', '#0ea5e9'),
    ('bcm_manager',        'BCM-Manager',                'Business Continuity Manager: BCMS Admin, ERM + ISMS Lesen', '#f59e0b'),
    ('contract_manager',   'Vertragsmanager',             'Vertrags- und Lieferantenmanagement: Contracts + TPRM Admin', '#8b5cf6'),
    ('quality_manager',    'Qualitaetsmanager',           'QMB: ICS Schreiben, Audit Lesen, BPM Schreiben', '#14b8a6'),
    ('security_analyst',   'IT-Sicherheitsanalyst',       'SOC/Security Engineer: ISMS Schreiben, ERM Lesen', '#06b6d4'),
    ('department_head',    'Fachbereichsleiter',          'Bereichsleiter: Lesen auf ERM, ICS, BPM, ESG + eigene Risiken', '#78716c'),
    ('external_auditor',   'Externer Pruefer',            'WP/Zertifizierungsauditor: Read-Only auf Audit, ICS, ISMS', '#a3a3a3')
  ) AS r(key, name, description, color)
  WHERE o.id = p_org
  ON CONFLICT (org_id, name) DO NOTHING;

  -- from 0095_custom_roles_permissions.sql
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, m.key, 'admin'
  FROM custom_role cr
  CROSS JOIN (VALUES ('erm'),('isms'),('ics'),('dpms'),('bcms'),('audit'),('tprm'),('contract'),('esg'),('bpm'),('eam'),('reporting'),('whistleblowing'),('academy'),('dms')) AS m(key)
  WHERE cr.system_role_key = 'admin' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO NOTHING;

  -- from 0095_custom_roles_permissions.sql
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, m.key, m.action
  FROM custom_role cr
  CROSS JOIN (VALUES ('erm','admin'),('isms','write'),('bcms','write'),('tprm','write'),('ics','read'),('audit','read'),('esg','read'),('dpms','read'),('bpm','read'),('reporting','write')) AS m(key, action)
  WHERE cr.system_role_key = 'risk_manager' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO NOTHING;

  -- from 0095_custom_roles_permissions.sql
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, m.key, m.action
  FROM custom_role cr
  CROSS JOIN (VALUES ('ics','admin'),('erm','read'),('audit','read'),('bpm','read')) AS m(key, action)
  WHERE cr.system_role_key = 'control_owner' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO NOTHING;

  -- from 0095_custom_roles_permissions.sql
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, m.key, m.action
  FROM custom_role cr
  CROSS JOIN (VALUES ('audit','admin'),('erm','read'),('ics','read'),('isms','read'),('bcms','read'),('dpms','read'),('tprm','read'),('esg','read'),('bpm','read')) AS m(key, action)
  WHERE cr.system_role_key = 'auditor' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO NOTHING;

  -- from 0095_custom_roles_permissions.sql
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, m.key, m.action
  FROM custom_role cr
  CROSS JOIN (VALUES ('dpms','admin'),('isms','read'),('tprm','read'),('erm','read'),('audit','read')) AS m(key, action)
  WHERE cr.system_role_key = 'dpo' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO NOTHING;

  -- from 0095_custom_roles_permissions.sql
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, m.key, m.action
  FROM custom_role cr
  CROSS JOIN (VALUES ('bpm','admin'),('eam','write'),('ics','read'),('erm','read')) AS m(key, action)
  WHERE cr.system_role_key = 'process_owner' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO NOTHING;

  -- from 0095_custom_roles_permissions.sql
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, m.key, m.action
  FROM custom_role cr
  CROSS JOIN (VALUES ('esg','admin'),('erm','read'),('tprm','read'),('reporting','write')) AS m(key, action)
  WHERE cr.system_role_key = 'esg_manager' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO NOTHING;

  -- from 0095_custom_roles_permissions.sql
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, m.key, m.action
  FROM custom_role cr
  CROSS JOIN (VALUES ('esg','write')) AS m(key, action)
  WHERE cr.system_role_key = 'esg_contributor' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO NOTHING;

  -- from 0095_custom_roles_permissions.sql
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, m.key, 'read'
  FROM custom_role cr
  CROSS JOIN (VALUES ('erm'),('isms'),('ics'),('dpms'),('bcms'),('audit'),('tprm'),('contract'),('esg'),('bpm'),('eam'),('reporting'),('dms')) AS m(key)
  WHERE cr.system_role_key = 'viewer' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO NOTHING;

  -- from 0095_custom_roles_permissions.sql
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, 'whistleblowing', 'admin'
  FROM custom_role cr
  WHERE cr.system_role_key = 'whistleblowing_officer' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO NOTHING;

  -- from 0095_custom_roles_permissions.sql
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, 'whistleblowing', 'read'
  FROM custom_role cr
  WHERE cr.system_role_key = 'ombudsperson' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO NOTHING;

  -- from 0096_additional_system_roles.sql
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, m.key, m.action
  FROM custom_role cr
  CROSS JOIN (VALUES
    ('erm','write'), ('ics','write'), ('audit','write'), ('dpms','write'),
    ('isms','read'), ('bcms','read'), ('tprm','read'), ('esg','read'),
    ('bpm','read'), ('reporting','write'), ('dms','write')
  ) AS m(key, action)
  WHERE cr.system_role_key = 'compliance_officer' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO NOTHING;

  -- from 0096_additional_system_roles.sql
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, m.key, m.action
  FROM custom_role cr
  CROSS JOIN (VALUES
    ('isms','admin'), ('erm','write'), ('bcms','read'), ('tprm','read'),
    ('audit','read'), ('ics','read'), ('reporting','write')
  ) AS m(key, action)
  WHERE cr.system_role_key = 'ciso' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO NOTHING;

  -- from 0096_additional_system_roles.sql
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, m.key, m.action
  FROM custom_role cr
  CROSS JOIN (VALUES
    ('bcms','admin'), ('erm','read'), ('isms','read'), ('tprm','read'),
    ('bpm','read'), ('reporting','write')
  ) AS m(key, action)
  WHERE cr.system_role_key = 'bcm_manager' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO NOTHING;

  -- from 0096_additional_system_roles.sql
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, m.key, m.action
  FROM custom_role cr
  CROSS JOIN (VALUES
    ('contract','admin'), ('tprm','admin'), ('erm','read'),
    ('dpms','read'), ('dms','write')
  ) AS m(key, action)
  WHERE cr.system_role_key = 'contract_manager' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO NOTHING;

  -- from 0096_additional_system_roles.sql
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, m.key, m.action
  FROM custom_role cr
  CROSS JOIN (VALUES
    ('ics','write'), ('audit','read'), ('bpm','write'),
    ('erm','read'), ('dms','write'), ('reporting','write')
  ) AS m(key, action)
  WHERE cr.system_role_key = 'quality_manager' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO NOTHING;

  -- from 0096_additional_system_roles.sql
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, m.key, m.action
  FROM custom_role cr
  CROSS JOIN (VALUES
    ('isms','write'), ('erm','read'), ('bcms','read'),
    ('tprm','read'), ('audit','read')
  ) AS m(key, action)
  WHERE cr.system_role_key = 'security_analyst' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO NOTHING;

  -- from 0096_additional_system_roles.sql
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, m.key, m.action
  FROM custom_role cr
  CROSS JOIN (VALUES
    ('erm','read'), ('ics','read'), ('bpm','read'), ('esg','read'),
    ('bcms','read'), ('reporting','read'), ('dms','read')
  ) AS m(key, action)
  WHERE cr.system_role_key = 'department_head' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO NOTHING;

  -- from 0096_additional_system_roles.sql
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, m.key, m.action
  FROM custom_role cr
  CROSS JOIN (VALUES
    ('audit','read'), ('ics','read'), ('isms','read'),
    ('erm','read'), ('bcms','read'), ('dms','read')
  ) AS m(key, action)
  WHERE cr.system_role_key = 'external_auditor' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO NOTHING;

  -- from 0322_ciso_dpms_esg_read.sql
  INSERT INTO role_permission (role_id, module_key, action)
  SELECT cr.id, m.key, m.action
  FROM custom_role cr
  CROSS JOIN (VALUES
    ('dpms', 'read'),
    ('esg',  'read')
  ) AS m(key, action)
  WHERE cr.system_role_key = 'ciso' AND cr.is_system = true AND cr.org_id = p_org
  ON CONFLICT (role_id, module_key) DO NOTHING;

  -- from 0319_fix_ciso_erm_read_only.sql
  UPDATE role_permission rp
  SET action = 'read'
  FROM custom_role cr
  WHERE rp.role_id = cr.id
    AND cr.system_role_key = 'ciso'
    AND cr.is_system = true
    AND cr.org_id = p_org
    AND rp.module_key = 'erm'
    AND rp.action = 'write';
END
$install$;

REVOKE ALL ON FUNCTION install_system_roles(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION organization_install_system_roles()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $trg$
BEGIN
  PERFORM install_system_roles(NEW.id);
  RETURN NEW;
END
$trg$;

REVOKE ALL ON FUNCTION organization_install_system_roles() FROM PUBLIC;

DROP TRIGGER IF EXISTS organization_install_system_roles ON organization;
CREATE TRIGGER organization_install_system_roles
  AFTER INSERT ON organization
  FOR EACH ROW EXECUTE FUNCTION organization_install_system_roles();

-- Backfill: every organisation that exists now.
DO $backfill$
DECLARE
  o record;
BEGIN
  FOR o IN SELECT id FROM organization ORDER BY id LOOP
    PERFORM install_system_roles(o.id);
  END LOOP;
END
$backfill$;

-- ============================================================
-- THE CHAIN ORDER UNDER CONTENTION
-- ============================================================
--
-- Installing the roles writes 122 role_permission rows per organisation.
-- That table has no org_id, so their audit rows belong to the shared
-- 'org:platform' chain, and two organisations created at the same time now
-- write to that chain concurrently. That exposed a defect in
-- audit_log_chain_assign() (0401): it serialises writers per scope with an
-- advisory lock, but the row's chain_seq came from the column default,
-- which is evaluated before the trigger -- before the lock. Reproduced on
-- 2026-10-21 with four concurrent INSERT INTO organization: the waiting
-- transaction linked two rows to the same predecessor and failed with
-- duplicate key ... audit_log_scope_prev_uniq. The function is unchanged
-- except for drawing chain_seq after the lock. No stored hash changes.

CREATE OR REPLACE FUNCTION public.audit_log_chain_assign()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
DECLARE
  v_prev_hash varchar(64);
  v_scope     text;
BEGIN
  -- Identity and time are fixed here so both are hash inputs.
  IF NEW.id IS NULL THEN
    NEW.id := gen_random_uuid();
  END IF;
  IF NEW.created_at IS NULL THEN
    NEW.created_at := now();
  END IF;

  -- Scope is derived, never accepted from the caller. A row that lied
  -- about its scope would sit in another tenant's chain.
  v_scope := 'org:' || COALESCE(NEW.org_id::text, 'platform');
  NEW.previous_hash_scope := v_scope;

  -- S03-14: credentials never enter the immutable log.
  NEW.changes := audit_scrub_changes(NEW.entity_type, NEW.changes);

  -- S03-03: actor fields and payload are bound into one commitment.
  NEW.content_commitment := audit_content_commitment(
    NEW.changes, NEW.user_email, NEW.user_name, NEW.ip_address, NEW.entity_title
  );

  -- #0343 kept: per-scope transaction advisory lock. S03-09 additionally
  -- adds a DB-enforced UNIQUE (previous_hash_scope, previous_hash) in
  -- migration 0402, which is what actually makes a fork impossible under
  -- REPEATABLE READ, where the lock alone is not sufficient because the
  -- blocked transaction keeps its old snapshot.
  PERFORM audit_warn_non_read_committed();
  PERFORM pg_advisory_xact_lock(hashtext('audit_chain:' || v_scope));

  -- [OP-355] chain_seq is drawn HERE, after the lock, not by the column
  -- default. The default is evaluated before BEFORE triggers run, i.e.
  -- before the lock: a transaction that waited for it inserted its next
  -- row with a chain_seq LOWER than the rows committed meanwhile, the
  -- ORDER BY chain_seq DESC below then found the same predecessor twice,
  -- and the second insert failed on audit_log_scope_prev_uniq. chain_seq
  -- is an ordering key, not part of the hash.
  NEW.chain_seq := nextval('audit_log_chain_seq_seq');

  SELECT entry_hash INTO v_prev_hash
  FROM audit_log
  WHERE previous_hash_scope = v_scope
  ORDER BY chain_seq DESC
  LIMIT 1;

  NEW.previous_hash := v_prev_hash;
  NEW.hash_version  := 4;
  NEW.entry_hash    := compute_audit_hash_v4(
    v_prev_hash,
    NEW.id,
    NEW.org_id,
    NEW.user_id,
    NEW.entity_type,
    NEW.entity_id,
    NEW.action::text,
    NEW.content_commitment,
    NEW.action_detail,
    NEW.metadata,
    NEW.created_at,
    v_scope
  );

  RETURN NEW;
END;
$function$;
