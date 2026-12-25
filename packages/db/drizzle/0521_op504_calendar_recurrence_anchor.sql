-- 0521_op504_calendar_recurrence_anchor.sql
--
-- Migration: 0521_op504_calendar_recurrence_anchor
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op504-recurrence-anchor-flaky-test
--
-- [OP-504] Recurring compliance calendar events drifted at month ends.
--
-- Since OP-364 occurrence n of an event was start_at + n recurrence steps.
-- PostgreSQL clamps month arithmetic per result, but from start_at's day: a
-- template "31st" whose first due date OP-501 had to clamp to 30 June gave
-- 30 Sep, 30 Dec, 30 Mar … — the 31st never came back. The first date alone
-- cannot say which day the series is meant to fall on once it is clamped.
--
-- New model:
--   recurrence_day   the anchor day (1-31) of the series. Occurrence n is the
--                    first date's month plus n steps, on the anchor day
--                    clamped to that month's length, at start_at's time of
--                    day. Occurrence 0 is always start_at. Indexes do not
--                    change: occurrence n is still the n-th date of the
--                    series, so compliance_calendar_completion.occurrence_index
--                    keeps pointing at the same occurrence.
--   compliance_calendar_occurrence(start_at, recurrence, recurrence_day, n)
--                    the one definition of that date, used by the calendar,
--                    the completions route and the weekly digest. Arithmetic
--                    is in UTC (the server's time zone, so no date moves),
--                    which makes the function IMMUTABLE and identical to
--                    calendarOccurrenceAt() in @grc/shared.
--   trigger          keeps recurrence_day consistent with start_at: it stays
--                    above start_at's day only when start_at is that day
--                    clamped (31 on 30 June); otherwise, and when it is not
--                    given, it is start_at's day. Moving an event to another
--                    day therefore re-anchors it.
--   semiannually     a new recurrence, every six months (0104 had described
--                    a half-yearly event the enum could not express).
--
-- Existing rows: events created from a template take the template's
-- default_day (the trigger keeps it only where start_at is that day clamped,
-- so a first date the user overrode keeps its own day); all other events take
-- start_at's day, which for an event entered by hand is the day the user
-- chose. Completed occurrences keep their index and the date they had when
-- they were completed (occurrence_at).
--
-- ALTER TYPE … ADD VALUE makes this file self-managed: the enum value is
-- added in autocommit, everything else runs in one transaction below. The
-- new value is not used inside that transaction (the function compares the
-- recurrence as text).

ALTER TYPE calendar_recurrence ADD VALUE IF NOT EXISTS 'semiannually' BEFORE 'annually';

BEGIN;

ALTER TABLE compliance_calendar_event
  ADD COLUMN IF NOT EXISTS recurrence_day smallint;

COMMENT ON COLUMN compliance_calendar_event.recurrence_day IS
  'OP-504: anchor day (1-31) of a recurring event. Occurrence n falls on this '
  'day clamped to its month; it exceeds the day of start_at only when start_at '
  'is this day clamped (31 -> 30 June).';

-- ── the one definition of occurrence n ──────────────────────────────────
CREATE OR REPLACE FUNCTION compliance_calendar_occurrence(
  p_start timestamptz,
  p_recurrence text,
  p_day integer,
  p_n integer
) RETURNS timestamptz
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
  SELECT CASE
    WHEN p_n = 0 THEN p_start
    WHEN p_recurrence = 'weekly' THEN p_start + p_n * interval '1 week'
    WHEN s.step IS NULL THEN NULL
    ELSE (s.month_start
          + make_interval(days => LEAST(
              COALESCE(p_day, s.start_day),
              extract(day FROM s.month_start + interval '1 month - 1 day')::int
            ) - 1)
          + s.time_of_day) AT TIME ZONE 'UTC'
  END
  FROM (
    SELECT date_trunc('month', l.local_at)
             + make_interval(months => p_n * st.step) AS month_start,
           extract(day FROM l.local_at)::int AS start_day,
           l.local_at - date_trunc('day', l.local_at) AS time_of_day,
           st.step
    FROM (SELECT p_start AT TIME ZONE 'UTC' AS local_at) l,
         (SELECT CASE p_recurrence
                   WHEN 'monthly' THEN 1
                   WHEN 'quarterly' THEN 3
                   WHEN 'semiannually' THEN 6
                   WHEN 'annually' THEN 12
                 END AS step) st
  ) s
$$;

COMMENT ON FUNCTION compliance_calendar_occurrence(timestamptz, text, integer, integer) IS
  'OP-504: date of occurrence n of a compliance calendar event: n recurrence '
  'steps after the first date''s month, on the anchor day clamped to that '
  'month, in UTC. n = 0 is the first date; NULL for n > 0 of a one-off event.';

-- ── keep the anchor day consistent with start_at ─────────────────────────
CREATE OR REPLACE FUNCTION compliance_calendar_event_anchor_day()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_local timestamp := NEW.start_at AT TIME ZONE 'UTC';
  v_day integer := extract(day FROM v_local)::int;
  v_dim integer := extract(day FROM date_trunc('month', v_local)
                                    + interval '1 month - 1 day')::int;
BEGIN
  IF NEW.recurrence_day IS NULL
     OR NEW.recurrence_day NOT BETWEEN 1 AND 31
     OR LEAST(NEW.recurrence_day, v_dim) <> v_day THEN
    NEW.recurrence_day := v_day;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS compliance_calendar_event_anchor_day_trigger
  ON compliance_calendar_event;
CREATE TRIGGER compliance_calendar_event_anchor_day_trigger
  BEFORE INSERT OR UPDATE OF start_at, recurrence_day
  ON compliance_calendar_event
  FOR EACH ROW EXECUTE FUNCTION compliance_calendar_event_anchor_day();

-- ── existing rows ────────────────────────────────────────────────────────
-- Template events: the template's day; the trigger falls back to start_at's
-- day where the first date is not that day clamped. Everything else:
-- start_at's day.
UPDATE compliance_calendar_event e
SET recurrence_day = COALESCE(
      (SELECT CASE WHEN t.metadata->>'default_day' ~ '^[0-9]{1,2}$'
                   THEN (t.metadata->>'default_day')::int END
       FROM catalog_entry t
       WHERE t.id = e.template_entry_id),
      extract(day FROM e.start_at AT TIME ZONE 'UTC')::int)
WHERE e.recurrence_day IS NULL;

ALTER TABLE compliance_calendar_event
  ALTER COLUMN recurrence_day SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'compliance_calendar_event_recurrence_day_check'
  ) THEN
    ALTER TABLE compliance_calendar_event
      ADD CONSTRAINT compliance_calendar_event_recurrence_day_check
      CHECK (recurrence_day BETWEEN 1 AND 31);
  END IF;
END $$;

COMMIT;
