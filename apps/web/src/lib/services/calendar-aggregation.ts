// Sprint 17: Calendar Aggregation Service
// Aggregates events from 10+ source tables via UNION ALL
// NO denormalization — all queries run at request time

import { db } from "@grc/db";
import { sql } from "drizzle-orm";
import type {
  AggregatedCalendarEvent,
  CalendarFilters,
  CapacityHeatmapEntry,
} from "@grc/shared";
import { MODULE_COLORS } from "@grc/shared";
import { calendarDayIn, resolveTimeZone } from "@grc/shared/locales";

import { log } from "@/lib/logger";
interface EnabledModulesMap {
  [moduleKey: string]: boolean;
}

/** Get enabled modules for an org from module_config.
 *
 * #WAVE4-01: this query used to crash with "Failed query: SELECT md.key
 * FROM module_co[nfig]…" because it referenced columns that don't
 * exist: module_config.module_id (real: module_key, no join needed),
 * module_config.is_enabled (real: ui_status enum), module_definition.key
 * (real: module_key). The join wasn't even needed — module_config
 * already has module_key as the human-readable identifier. */
async function getEnabledModules(orgId: string): Promise<EnabledModulesMap> {
  const result = await db.execute(
    sql`SELECT module_key FROM module_config WHERE org_id = ${orgId} AND ui_status = 'enabled'`,
  );
  const map: EnabledModulesMap = {};
  for (const row of result as unknown as Array<{ module_key: string }>) {
    map[row.module_key] = true;
  }
  return map;
}

/** Check if a module is requested by filter AND enabled for the org */
function shouldIncludeModule(
  moduleKey: string,
  filterModules: string[] | undefined,
  enabledModules: EnabledModulesMap,
): boolean {
  // If module is not enabled for org, always exclude
  if (!enabledModules[moduleKey]) return false;
  // If no filter specified, include all enabled modules
  if (!filterModules || filterModules.length === 0) return true;
  // Otherwise, include only if in filter list
  return filterModules.includes(moduleKey);
}

/** [OP-508] The organisation's time zone (OP-506), for the day of an event. */
async function organisationZone(orgId: string): Promise<string> {
  const rows = (await db.execute(
    sql`SELECT time_zone FROM organization WHERE id = ${orgId}`,
  )) as unknown as Array<{ time_zone: string | null }>;
  return resolveTimeZone(rows[0]?.time_zone);
}

/** Main aggregation: UNION ALL across all calendar sources
 *
 * [OP-508] Every source answers `day` (the calendar day of the event) and
 * `all_day`. A SQL `date` is that day as stored; a timestamp is read in the
 * organisation's time zone. The page used to derive the day from `startAt`
 * in UTC and file it under a cell keyed in UTC as well, which put every
 * event one cell late for a viewer east of UTC. `title` is the source's
 * own title without a prefix; the prefix ("Kontrolltest: ", "Betroffenen-
 * anfrage: ") is added in the reader's language by calendarEventTitle().
 */
export async function getCalendarEvents(
  orgId: string,
  from: Date,
  to: Date,
  filters: CalendarFilters,
): Promise<AggregatedCalendarEvent[]> {
  const enabledModules = await getEnabledModules(orgId);
  const zone = await organisationZone(orgId);
  const queries: ReturnType<typeof sql>[] = [];

  const fromStr = from.toISOString();
  const toStr = to.toISOString();

  // 1. Audit planned dates
  if (shouldIncludeModule("audit", filters.modules, enabledModules)) {
    queries.push(sql`
      SELECT id, 'audit' as module, title,
        planned_start::text as day, true as all_day,
        planned_start::timestamptz as start_at, planned_end::timestamptz as end_at,
        'audit_plan' as event_type, lead_auditor_id as responsible_id,
        'audit' as entity_type, id as entity_id
      FROM audit
      WHERE org_id = ${orgId}
        AND planned_start IS NOT NULL
        AND planned_start::timestamptz >= ${fromStr}::timestamptz
        AND planned_start::timestamptz <= ${toStr}::timestamptz
        AND deleted_at IS NULL
    `);
  }

  // 2. Control test dates
  if (shouldIncludeModule("ics", filters.modules, enabledModules)) {
    queries.push(sql`
      SELECT ct.id, 'ics' as module, c.title as title,
        ct.test_date::text as day, true as all_day, ct.test_type::text as detail,
        ct.test_date::timestamptz as start_at, ct.test_date::timestamptz as end_at,
        'control_test' as event_type, ct.tester_id as responsible_id,
        'control_test' as entity_type, ct.id as entity_id
      FROM control_test ct
      JOIN control c ON ct.control_id = c.id
      WHERE ct.org_id = ${orgId}
        AND ct.test_date IS NOT NULL
        AND ct.test_date::timestamptz >= ${fromStr}::timestamptz
        AND ct.test_date::timestamptz <= ${toStr}::timestamptz
        AND ct.deleted_at IS NULL
    `);
  }

  // 3. DSR deadlines
  if (shouldIncludeModule("dpms", filters.modules, enabledModules)) {
    queries.push(sql`
      SELECT id, 'dpms' as module, request_type::text as title,
        (deadline AT TIME ZONE ${zone})::date::text as day, false as all_day,
        deadline as start_at, deadline as end_at,
        'dsr_deadline' as event_type, handler_id as responsible_id,
        'dsr' as entity_type, id as entity_id
      FROM dsr
      WHERE org_id = ${orgId}
        AND deadline >= ${fromStr}::timestamptz
        AND deadline <= ${toStr}::timestamptz
    `);
  }

  // 4. Data breach 72h notification deadlines
  if (shouldIncludeModule("dpms", filters.modules, enabledModules)) {
    queries.push(sql`
      SELECT id, 'dpms' as module, title,
        ((detected_at + interval '72 hours') AT TIME ZONE ${zone})::date::text as day,
        false as all_day,
        (detected_at + interval '72 hours') as start_at,
        (detected_at + interval '72 hours') as end_at,
        'breach_deadline' as event_type, assignee_id as responsible_id,
        'data_breach' as entity_type, id as entity_id
      FROM data_breach
      WHERE org_id = ${orgId}
        AND (detected_at + interval '72 hours') >= ${fromStr}::timestamptz
        AND (detected_at + interval '72 hours') <= ${toStr}::timestamptz
        AND deleted_at IS NULL
    `);
  }

  // 5. Contract expiry dates
  if (shouldIncludeModule("tprm", filters.modules, enabledModules)) {
    queries.push(sql`
      SELECT id, 'tprm' as module, title,
        expiration_date::text as day, true as all_day,
        expiration_date::timestamptz as start_at, expiration_date::timestamptz as end_at,
        'contract_expiry' as event_type, owner_id as responsible_id,
        'contract' as entity_type, id as entity_id
      FROM contract
      WHERE org_id = ${orgId}
        AND expiration_date IS NOT NULL
        AND expiration_date::timestamptz >= ${fromStr}::timestamptz
        AND expiration_date::timestamptz <= ${toStr}::timestamptz
        AND deleted_at IS NULL
    `);
  }

  // 6. RoPA next review dates
  if (shouldIncludeModule("dpms", filters.modules, enabledModules)) {
    queries.push(sql`
      SELECT id, 'dpms' as module, title,
        next_review_date::text as day, true as all_day,
        next_review_date::timestamptz as start_at, next_review_date::timestamptz as end_at,
        'ropa_review' as event_type, responsible_id as responsible_id,
        'ropa_entry' as entity_type, id as entity_id
      FROM ropa_entry
      WHERE org_id = ${orgId}
        AND next_review_date IS NOT NULL
        AND next_review_date::timestamptz >= ${fromStr}::timestamptz
        AND next_review_date::timestamptz <= ${toStr}::timestamptz
        AND deleted_at IS NULL
    `);
  }

  // 7. BCMS exercise dates
  if (shouldIncludeModule("bcms", filters.modules, enabledModules)) {
    queries.push(sql`
      SELECT id, 'bcms' as module, title,
        planned_date::text as day, true as all_day,
        planned_date::timestamptz as start_at, planned_date::timestamptz as end_at,
        'bcp_exercise' as event_type, exercise_lead_id as responsible_id,
        'bc_exercise' as entity_type, id as entity_id
      FROM bc_exercise
      WHERE org_id = ${orgId}
        AND planned_date::timestamptz >= ${fromStr}::timestamptz
        AND planned_date::timestamptz <= ${toStr}::timestamptz
    `);
  }

  // 8. ESG reporting deadlines (April 30 of year following reporting_year)
  if (shouldIncludeModule("esg", filters.modules, enabledModules)) {
    queries.push(sql`
      SELECT id, 'esg' as module, reporting_year::text as title,
        make_date(reporting_year + 1, 4, 30)::text as day, true as all_day,
        make_date(reporting_year + 1, 4, 30)::timestamptz as start_at,
        make_date(reporting_year + 1, 4, 30)::timestamptz as end_at,
        'esg_deadline' as event_type, NULL::uuid as responsible_id,
        'esg_annual_report' as entity_type, id as entity_id
      FROM esg_annual_report
      WHERE org_id = ${orgId}
        AND make_date(reporting_year + 1, 4, 30)::timestamptz >= ${fromStr}::timestamptz
        AND make_date(reporting_year + 1, 4, 30)::timestamptz <= ${toStr}::timestamptz
    `);
  }

  // 9. RCSA campaign deadlines
  if (shouldIncludeModule("erm", filters.modules, enabledModules)) {
    queries.push(sql`
      SELECT id, 'rcsa' as module, name as title,
        period_end::date::text as day, true as all_day,
        period_end::timestamptz as start_at, period_end::timestamptz as end_at,
        'rcsa_deadline' as event_type, created_by as responsible_id,
        'rcsa_campaign' as entity_type, id as entity_id
      FROM rcsa_campaign
      WHERE org_id = ${orgId}
        AND period_end::timestamptz >= ${fromStr}::timestamptz
        AND period_end::timestamptz <= ${toStr}::timestamptz
        AND status = 'active'
    `);
  }

  // 10. Finding remediation due dates
  if (shouldIncludeModule("ics", filters.modules, enabledModules)) {
    queries.push(sql`
      SELECT id, 'ics' as module, title,
        remediation_due_date::text as day, true as all_day,
        remediation_due_date::timestamptz as start_at, remediation_due_date::timestamptz as end_at,
        'finding_due' as event_type, owner_id as responsible_id, -- [OP-468] finding has no assignee_id
        'finding' as entity_type, id as entity_id
      FROM finding
      WHERE org_id = ${orgId}
        AND remediation_due_date IS NOT NULL
        AND remediation_due_date::timestamptz >= ${fromStr}::timestamptz
        AND remediation_due_date::timestamptz <= ${toStr}::timestamptz
        AND deleted_at IS NULL
    `);
  }

  // 11. Manual events (always included, no module gate)
  // [OP-364] recurrence was stored and never expanded: a quarterly review
  // appeared on its first date only. Each occurrence is n steps after the
  // first date, up to recurrence_end_at.
  // [OP-504] ... on the event's anchor day (recurrence_day) clamped to the
  // occurrence's month: compliance_calendar_occurrence() (0521). Counting
  // from start_at's day instead let a "31st" whose first date was clamped to
  // the 30th stay on the 30th for good. Occurrences after the first get "<id>:<n>" as id so
  // list keys stay unique; entity_id remains the stored event.
  // [OP-501] occurrence_index is that n; a completed occurrence is not
  // overdue, and the next one stays open.
  queries.push(sql`
    SELECT CASE WHEN o.n = 0 THEN e.id::text ELSE e.id::text || ':' || o.n END as id,
      COALESCE(e.module, 'manual') as module, e.title,
      (o.occ AT TIME ZONE ${zone})::date::text as day, e.is_all_day as all_day,
      o.occ as start_at, o.occ + (e.end_at - e.start_at) as end_at,
      e.event_type::text as event_type,
      -- [OP-501] the owner, where one is set, is the person responsible
      COALESCE(e.owner_id, e.created_by) as responsible_id,
      'calendar_event' as entity_type, e.id as entity_id,
      o.n as occurrence_index, e.recurrence::text as recurrence,
      e.is_all_day, (c.id IS NOT NULL) as is_completed,
      t.code as template_code, t.name as template_name,
      t.name_de as template_name_de
    FROM compliance_calendar_event e
    CROSS JOIN LATERAL (
      SELECT g.n, compliance_calendar_occurrence(
          e.start_at, e.recurrence::text, e.recurrence_day, g.n) as occ
      FROM generate_series(0, CASE WHEN e.recurrence = 'none' THEN 0 ELSE 520 END) as g(n)
    ) o
    -- [OP-501] completed occurrences and the template the event came from
    LEFT JOIN compliance_calendar_completion c
      ON c.event_id = e.id AND c.occurrence_index = o.n
    LEFT JOIN catalog_entry t ON t.id = e.template_entry_id
    WHERE e.org_id = ${orgId}
      AND o.occ >= ${fromStr}::timestamptz
      AND o.occ <= ${toStr}::timestamptz
      AND (e.recurrence_end_at IS NULL OR o.occ <= e.recurrence_end_at)
      AND e.deleted_at IS NULL
  `);

  if (queries.length === 0) {
    return [];
  }

  // #NIGHT-034: previously a single UNION ALL across all 11 sources.
  // If ANY one source query failed (missing table, schema drift, bad
  // FK) the whole calendar 500'd. Run each source in its own query
  // with try/catch — a broken source returns no events for that
  // source instead of killing the whole aggregation.
  const allRows: Array<Record<string, unknown>> = [];
  await Promise.all(
    queries.map(async (q) => {
      try {
        const rows = (await db.execute(q)) as unknown as Array<
          Record<string, unknown>
        >;
        allRows.push(...rows);
      } catch (err) {
        const e = err as { code?: string; message?: string };
        // Log but keep going; the missing rows just won't appear in
        // the user's calendar this run.
        log.warn("[calendar] source query failed", {
          code: e.code,
          err: e.message,
        });
      }
    }),
  );

  let result = allRows;
  if (filters.responsible) {
    result = allRows.filter((r) => r.responsible_id === filters.responsible);
  }
  result.sort((a, b) => String(a.start_at).localeCompare(String(b.start_at)));

  const now = new Date();
  const today = calendarDayIn(now, zone);

  return (result as unknown as Array<Record<string, unknown>>).map((row) => {
    const startAt = String(row.start_at);
    const isManual = row.entity_type === "calendar_event";
    const isCompleted = isManual && row.is_completed === true;
    const day = String(row.day);
    const allDay = row.all_day === true;
    // An all-day event is due for the whole of its day, not from midnight UTC.
    const isOverdue =
      !isCompleted && (allDay ? day < today : new Date(startAt) < now);
    // [WP12 · S12-21] renamed from `module`, which shadows the CommonJS global
    const moduleKey = String(row.module);

    return {
      id: String(row.id),
      module: moduleKey,
      title: String(row.title),
      startAt,
      endAt: row.end_at ? String(row.end_at) : null,
      day,
      allDay,
      detail: row.detail ? String(row.detail) : null,
      eventType: String(row.event_type),
      responsibleId: row.responsible_id ? String(row.responsible_id) : null,
      entityType: String(row.entity_type),
      entityId: String(row.entity_id),
      isOverdue,
      color: MODULE_COLORS[moduleKey] ?? MODULE_COLORS.manual,
      ...(isManual
        ? {
            occurrenceIndex: Number(row.occurrence_index ?? 0),
            recurrence: String(
              row.recurrence ?? "none",
            ) as AggregatedCalendarEvent["recurrence"],
            isAllDay: allDay,
            isCompleted,
            template: row.template_code
              ? {
                  code: String(row.template_code),
                  name: String(row.template_name),
                  nameDe: row.template_name_de
                    ? String(row.template_name_de)
                    : null,
                }
              : null,
          }
        : {}),
    };
  });
}

/** Get capacity heatmap data: event count per day for a date range */
export async function getCapacityHeatmap(
  orgId: string,
  from: Date,
  to: Date,
  filterModules?: string[],
): Promise<CapacityHeatmapEntry[]> {
  const events = await getCalendarEvents(orgId, from, to, {
    modules: filterModules,
  });

  // Count events per day ([OP-508] the event's own day, not startAt in UTC)
  const dayCounts: Record<string, number> = {};
  for (const event of events) {
    dayCounts[event.day] = (dayCounts[event.day] ?? 0) + 1;
  }

  // Generate entries for every day in range
  const entries: CapacityHeatmapEntry[] = [];
  const current = new Date(from);
  while (current <= to) {
    const dateStr = current.toISOString().substring(0, 10);
    const count = dayCounts[dateStr] ?? 0;
    let level: CapacityHeatmapEntry["level"] = "none";
    if (count >= 6) level = "high";
    else if (count >= 3) level = "medium";
    else if (count >= 1) level = "low";

    entries.push({ date: dateStr, count, level });
    current.setDate(current.getDate() + 1);
  }

  return entries;
}

/** Get upcoming events (next 7 days) for dashboard widget */
export async function getUpcomingEvents(
  orgId: string,
  limit = 10,
): Promise<AggregatedCalendarEvent[]> {
  const now = new Date();
  const sevenDaysFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  // [OP-508] An all-day event of today starts at midnight and was dropped as
  // past. Look back a day and keep what has not ended yet.
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const today = calendarDayIn(now, await organisationZone(orgId));

  const events = await getCalendarEvents(orgId, dayAgo, sevenDaysFromNow, {});
  return events
    .filter((e) => (e.allDay ? e.day >= today : new Date(e.startAt) >= now))
    .slice(0, limit);
}
