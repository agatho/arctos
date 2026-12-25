-- =============================================================================
-- ARCTOS demo data seed 46 -- continuous audit rules, results and exceptions
-- (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   continuous_audit_rule        rule definitions (custom SQL, built-in)
--   continuous_audit_result      immutable execution log, one row per run
--   continuous_audit_exception   one row per record a run flagged
--
-- Rows as POST /api/v1/audit-mgmt/continuous-rules and the
-- continuous-audit-runner write them:
--
--   * Custom SQL rules pass validateCustomAuditSql (a single plain SELECT, no
--     ';', no comments) and return tenant rows under grc_app, which is how the
--     runner executes them. created_by is the auditor persona.
--   * Results: one per run, on the cadence of the rule's schedule (daily runs
--     on consecutive days, see OP-360). exception_count equals the number of
--     exception rows of that run, and last_executed_at is the end of the
--     latest run.
--   * Exceptions are derived from the rule's own query evaluated on the run
--     date, so they are exactly the records the runner would have flagged.
--     description and detail hold the returned row, entity_id its id and
--     entity_type the rule's data source, as the runner stores them. A record
--     gets one exception, from the first run that flagged it; later runs still
--     count it in exception_count but do not flag it again (OP-362).
--   * Two decisions an auditor made on the exception routes: the oldest
--     overdue finding is acknowledged, the oldest expired contract closed as a
--     false positive, both by the auditor persona with a justification.
--   * The built-in rule checks segregation of duties between risk management
--     and internal audit (OP-403). It has no results yet: its first run
--     happens in the product, on the data the tenant has then.
--
-- Depends on: seed_demo_00 (tenant, personas), seed_demo_data (findings,
-- contracts, risks).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e4600000-0000-4000-8000-00000000NNNN; exception ids are
-- md5(result id || flagged record id).
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'c9d0e1f2-a3b4-5678-2345-9abcdef01234', true);
SELECT set_config('app.current_user_email', 'demo.auditor@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Dr. Klaus Richter', true);

-- -- rules --------------------------------------------------------------------

INSERT INTO continuous_audit_rule (id, org_id, name, description, rule_type, data_source,
                                   condition, schedule, severity, risk_area, is_active,
                                   last_executed_at, created_by, created_at)
SELECT v.id::uuid, o.id, v.name, v.descr, v.rtype, v.ds::jsonb, v.cond::jsonb, v.sched,
       v.sev, v.area, v.active, v.last_run::timestamptz,
       'c9d0e1f2-a3b4-5678-2345-9abcdef01234'::uuid, v.created::timestamptz
FROM (VALUES
  ('e4600000-0000-4000-8000-000000000101',
   'Feststellungen mit überschrittener Behebungsfrist',
   'Offene Feststellungen, deren Behebungsfrist abgelaufen ist. Grundlage für die monatliche Eskalation an die Fachbereichsleitungen.',
   'custom_sql',
   '{"query": "SELECT id, title, severity, remediation_due_date FROM finding WHERE status <> ''closed'' AND remediation_due_date < current_date AND deleted_at IS NULL", "entityType": "finding"}',
   '{"expect": "no_rows"}', 'daily', 'high', 'Feststellungsmanagement', true,
   '2026-10-20 05:30:02+00', '2026-09-14 09:00:00+00'),
  ('e4600000-0000-4000-8000-000000000102',
   'Aktive Verträge nach Ablaufdatum',
   'Verträge im Status aktiv, deren Laufzeit bereits geendet hat: Verlängerung oder Kündigung ist nicht dokumentiert.',
   'custom_sql',
   '{"query": "SELECT id, title, expiration_date FROM contract WHERE status = ''active'' AND expiration_date < current_date AND deleted_at IS NULL", "entityType": "contract"}',
   '{"expect": "no_rows"}', 'weekly', 'medium', 'Vertragsmanagement', true,
   '2026-10-19 05:30:01+00', '2026-09-14 09:15:00+00'),
  ('e4600000-0000-4000-8000-000000000103',
   'Risiken ohne Risikoverantwortlichen',
   'Jedes Risiko im Register braucht einen benannten Verantwortlichen (ISO 31000, Kap. 5.4.3).',
   'custom_sql',
   '{"query": "SELECT id, title FROM risk WHERE owner_id IS NULL AND deleted_at IS NULL", "entityType": "risk"}',
   '{"expect": "no_rows"}', 'daily', 'medium', 'Risikomanagement', true,
   '2026-10-20 05:30:01+00', '2026-09-14 09:30:00+00'),
  ('e4600000-0000-4000-8000-000000000104',
   'Funktionstrennung zwischen Risikomanagement und Revision',
   'Eingebaute Prüfung (OP-403): niemand darf zugleich Risiken steuern und sie als Revision prüfen.',
   'builtin',
   '{"check_type": "segregation_of_duties"}',
   '{"conflicting_roles": ["risk_manager", "auditor"]}', 'weekly', 'critical',
   'Interne Kontrollen', true,
   NULL, '2026-09-14 09:45:00+00')
) AS v(id, name, descr, rtype, ds, cond, sched, sev, area, active, last_run, created)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

-- -- results ------------------------------------------------------------------
-- exception_count is computed with the rule's query on the run date, so it
-- always matches the exception rows inserted below.

INSERT INTO continuous_audit_result (id, rule_id, org_id, executed_at, result_status,
                                     exception_count, execution_time_ms)
SELECT v.id::uuid, v.rule_id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'::uuid,
       v.executed::timestamptz,
       CASE WHEN n.cnt > 0 THEN 'exceptions_found' ELSE 'pass' END, n.cnt, v.ms
FROM (VALUES
  ('e4600000-0000-4000-8000-000000000201', 'e4600000-0000-4000-8000-000000000101', '2026-10-19 05:30:00+00', 41),
  ('e4600000-0000-4000-8000-000000000202', 'e4600000-0000-4000-8000-000000000101', '2026-10-20 05:30:00+00', 38),
  ('e4600000-0000-4000-8000-000000000203', 'e4600000-0000-4000-8000-000000000102', '2026-10-12 05:30:00+00', 22),
  ('e4600000-0000-4000-8000-000000000204', 'e4600000-0000-4000-8000-000000000102', '2026-10-19 05:30:00+00', 19),
  ('e4600000-0000-4000-8000-000000000205', 'e4600000-0000-4000-8000-000000000103', '2026-10-19 05:30:00+00', 17),
  ('e4600000-0000-4000-8000-000000000206', 'e4600000-0000-4000-8000-000000000103', '2026-10-20 05:30:00+00', 15)
) AS v(id, rule_id, executed, ms)
CROSS JOIN LATERAL (
  SELECT CASE v.rule_id
    WHEN 'e4600000-0000-4000-8000-000000000101' THEN
      (SELECT count(*)::int FROM finding f
        WHERE f.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
          AND f.status <> 'closed' AND f.remediation_due_date < v.executed::timestamptz::date
          AND f.deleted_at IS NULL)
    WHEN 'e4600000-0000-4000-8000-000000000102' THEN
      (SELECT count(*)::int FROM contract c
        WHERE c.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
          AND c.status = 'active' AND c.expiration_date < v.executed::timestamptz::date
          AND c.deleted_at IS NULL)
    ELSE
      (SELECT count(*)::int FROM risk r
        WHERE r.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
          AND r.owner_id IS NULL AND r.deleted_at IS NULL)
  END AS cnt
) n
WHERE EXISTS (SELECT 1 FROM continuous_audit_rule r WHERE r.id = v.rule_id::uuid)
ON CONFLICT (id) DO NOTHING;

-- -- exceptions ---------------------------------------------------------------

INSERT INTO continuous_audit_exception (id, result_id, rule_id, org_id, description,
                                        entity_type, entity_id, detail, status,
                                        created_at, updated_at)
SELECT DISTINCT ON (res.rule_id, x.rec_id)
       md5(res.id::text || x.rec_id::text)::uuid, res.id, res.rule_id, res.org_id,
       x.row_json::text, x.etype, x.rec_id, x.row_json, 'new', res.executed_at, res.executed_at
FROM continuous_audit_result res
CROSS JOIN LATERAL (
  SELECT f.id AS rec_id, 'finding' AS etype,
         jsonb_build_object('id', f.id, 'title', f.title, 'severity', f.severity,
                            'remediation_due_date', f.remediation_due_date) AS row_json
    FROM finding f
   WHERE res.rule_id = 'e4600000-0000-4000-8000-000000000101'
     AND f.org_id = res.org_id AND f.status <> 'closed'
     AND f.remediation_due_date < res.executed_at::date AND f.deleted_at IS NULL
  UNION ALL
  SELECT c.id, 'contract',
         jsonb_build_object('id', c.id, 'title', c.title, 'expiration_date', c.expiration_date)
    FROM contract c
   WHERE res.rule_id = 'e4600000-0000-4000-8000-000000000102'
     AND c.org_id = res.org_id AND c.status = 'active'
     AND c.expiration_date < res.executed_at::date AND c.deleted_at IS NULL
) x
WHERE res.id IN ('e4600000-0000-4000-8000-000000000201', 'e4600000-0000-4000-8000-000000000202',
                 'e4600000-0000-4000-8000-000000000203', 'e4600000-0000-4000-8000-000000000204')
ORDER BY res.rule_id, x.rec_id, res.executed_at
ON CONFLICT (id) DO NOTHING;

-- -- decisions ----------------------------------------------------------------
-- The oldest flagged record of each rule, picked without regard to status so
-- a second seed run updates the same row (and then changes nothing).

UPDATE continuous_audit_exception e
   SET status = 'acknowledged',
       acknowledged_by = 'c9d0e1f2-a3b4-5678-2345-9abcdef01234',
       acknowledgment_justification = 'Fachbereich hat Fristverlängerung beantragt; Entscheidung der Revisionsleitung bis Monatsende.',
       updated_at = e.created_at + interval '1 day 3 hours'
 WHERE e.status = 'new'
   AND e.id = (SELECT x.id FROM continuous_audit_exception x
                WHERE x.rule_id = 'e4600000-0000-4000-8000-000000000101'
                ORDER BY x.created_at, x.entity_id LIMIT 1);

UPDATE continuous_audit_exception e
   SET status = 'false_positive',
       false_positive_approved_by = 'c9d0e1f2-a3b4-5678-2345-9abcdef01234',
       acknowledgment_justification = 'Rahmenvertrag mit automatischer Verlängerung; das Ablaufdatum bezeichnet nur die erste Laufzeit.',
       updated_at = e.created_at + interval '2 days'
 WHERE e.status = 'new'
   AND e.id = (SELECT x.id FROM continuous_audit_exception x
                WHERE x.rule_id = 'e4600000-0000-4000-8000-000000000102'
                ORDER BY x.created_at, x.entity_id LIMIT 1);
