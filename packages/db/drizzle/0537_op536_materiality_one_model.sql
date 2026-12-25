-- 0537_op536_materiality_one_model.sql
--
-- Migration: 0537_op536_materiality_one_model
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: fix/op536-esg-materiality-emission-factors
--
-- [OP-536] The double materiality assessment lives in one table.
--
-- Two models existed side by side. esg_materiality_assessment (0020) with
-- esg_materiality_topic and esg_materiality_vote is the complete one: the
-- detail page /esg/materiality/[year], its topics, votes, matrix and
-- finalize routes, the ESG dashboard, the report export and the ESRS
-- completeness check all read it. materiality_assessment (0057) was written
-- only by GET/POST /api/v1/esg/materiality, the list and its create dialog,
-- so a year created in the UI showed in the list and answered 404 on its own
-- detail page. Its child tables materiality_iro and
-- materiality_stakeholder_engagement have no writer in the application.
--
-- From this change on the list and the create dialog use
-- esg_materiality_assessment too. This migration carries every reporting
-- year that so far exists only in materiality_assessment over, so it stays
-- reachable from the list and opens on the detail page:
--
--   * one row per (org_id, reporting year); ema_org_year_idx makes that the
--     unique key, and a year that already exists in
--     esg_materiality_assessment is left exactly as it is (ON CONFLICT DO
--     NOTHING), so a second run changes nothing;
--   * where materiality_assessment holds several rows for one year, the most
--     advanced one wins (finalised before in progress before draft), then
--     the oldest;
--   * status: a finalised row (finalized_at set, or a status of completed /
--     finalized / approved) becomes `completed` with completed_at =
--     finalized_at; `in_progress` stays; everything else becomes `draft`.
--
-- Nothing is deleted. materiality_assessment and its IRO rows stay where
-- they are: GET /esg/materiality/[year]/iro and the ERM sync read the IROs
-- by organisation and reporting year, which both tables share.
--
-- Migrations run as grc, the superuser, which bypasses RLS. The context is
-- still set per organisation (transaction-local), as in 0496, so the insert
-- policy and the audit trigger see each row's own organisation.

DO $op536$
DECLARE
  o        RECORD;
  v_rows   int;
  v_total  int := 0;
BEGIN
  IF to_regclass('public.materiality_assessment') IS NULL
     OR to_regclass('public.esg_materiality_assessment') IS NULL THEN
    RETURN;
  END IF;

  FOR o IN
    SELECT DISTINCT ma.org_id
      FROM materiality_assessment ma
      JOIN organization org ON org.id = ma.org_id
  LOOP
    PERFORM set_config('app.current_org_id', o.org_id::text, true);

    INSERT INTO esg_materiality_assessment
      (org_id, reporting_year, status, completed_at, created_by,
       created_at, updated_at)
    SELECT DISTINCT ON (src.reporting_period_year)
           src.org_id,
           src.reporting_period_year,
           src.target_status::materiality_status,
           CASE WHEN src.target_status = 'completed'
                THEN COALESCE(src.finalized_at, src.updated_at) END,
           src.created_by,
           src.created_at,
           src.updated_at
      FROM (
        SELECT ma.*,
               CASE
                 WHEN ma.finalized_at IS NOT NULL
                   OR ma.status IN ('completed', 'finalized', 'approved')
                   THEN 'completed'
                 WHEN ma.status = 'in_progress' THEN 'in_progress'
                 ELSE 'draft'
               END AS target_status
          FROM materiality_assessment ma
         WHERE ma.org_id = o.org_id
      ) src
     ORDER BY src.reporting_period_year,
              CASE src.target_status
                WHEN 'completed' THEN 0
                WHEN 'in_progress' THEN 1
                ELSE 2
              END,
              src.created_at
    ON CONFLICT (org_id, reporting_year) DO NOTHING;

    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_total := v_total + v_rows;
  END LOOP;

  PERFORM set_config('app.current_org_id', '', true);
  RAISE NOTICE 'OP-536: % reporting year(s) carried over to esg_materiality_assessment', v_total;
END
$op536$;
