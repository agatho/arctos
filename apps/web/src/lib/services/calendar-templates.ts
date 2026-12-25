// [OP-501] Compliance calendar templates: read the platform catalog
// c1040000-… (0519) and turn an entry into a calendar event.

import {
  db,
  catalogEntry,
  complianceCalendarEvent,
  moduleConfig,
} from "@grc/db";
import {
  CALENDAR_TEMPLATE_CATALOG_ID,
  calendarTemplateMetadataSchema,
  firstTemplateDueDate,
  type CalendarTemplate,
  type CalendarTemplateMetadata,
} from "@grc/shared";
import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";

import type { DbTransaction } from "@/lib/db-types";
import { log } from "@/lib/logger";

interface TemplateRow {
  id: string;
  code: string;
  name: string;
  nameDe: string | null;
  description: string | null;
  descriptionDe: string | null;
  meta: CalendarTemplateMetadata;
}

/** Active templates of the calendar catalog with a valid schedule. */
export async function loadCalendarTemplates(): Promise<TemplateRow[]> {
  const rows = await db
    .select({
      id: catalogEntry.id,
      code: catalogEntry.code,
      name: catalogEntry.name,
      nameDe: catalogEntry.nameDe,
      description: catalogEntry.description,
      descriptionDe: catalogEntry.descriptionDe,
      metadata: catalogEntry.metadata,
    })
    .from(catalogEntry)
    .where(
      and(
        eq(catalogEntry.catalogId, CALENDAR_TEMPLATE_CATALOG_ID),
        eq(catalogEntry.status, "active"),
      ),
    )
    .orderBy(asc(catalogEntry.sortOrder), asc(catalogEntry.code));

  const out: TemplateRow[] = [];
  for (const { metadata, ...row } of rows) {
    const meta = calendarTemplateMetadataSchema.safeParse(metadata);
    if (!meta.success) {
      // A template without a usable schedule cannot be applied; it is left
      // out instead of failing the whole list.
      log.warn("[calendar-templates] template metadata invalid", {
        code: row.code,
      });
      continue;
    }
    out.push({ ...row, meta: meta.data });
  }
  return out;
}

/** Module keys switched on for the organisation. */
export async function enabledModuleKeys(orgId: string): Promise<Set<string>> {
  const rows = await db
    .select({ key: moduleConfig.moduleKey })
    .from(moduleConfig)
    .where(
      and(eq(moduleConfig.orgId, orgId), eq(moduleConfig.uiStatus, "enabled")),
    );
  return new Set(rows.map((r) => r.key));
}

/** A template needs its module; one without module_scope is always usable. */
export function templateModuleEnabled(
  t: TemplateRow,
  enabled: Set<string>,
): boolean {
  return !t.meta.module_scope || enabled.has(t.meta.module_scope);
}

/** The template list as GET /api/v1/calendar/templates returns it. */
export async function listCalendarTemplates(
  orgId: string,
  today: string,
): Promise<CalendarTemplate[]> {
  const [templates, enabled, applied] = await Promise.all([
    loadCalendarTemplates(),
    enabledModuleKeys(orgId),
    db
      .select({
        templateEntryId: complianceCalendarEvent.templateEntryId,
        startAt: complianceCalendarEvent.startAt,
      })
      .from(complianceCalendarEvent)
      .where(
        and(
          eq(complianceCalendarEvent.orgId, orgId),
          isNotNull(complianceCalendarEvent.templateEntryId),
          isNull(complianceCalendarEvent.deletedAt),
        ),
      )
      .orderBy(asc(complianceCalendarEvent.startAt)),
  ]);

  const appliedBy = new Map<string, string[]>();
  for (const a of applied) {
    const list = appliedBy.get(a.templateEntryId!) ?? [];
    list.push(a.startAt.toISOString().slice(0, 10));
    appliedBy.set(a.templateEntryId!, list);
  }

  return templates.map((t) => ({
    id: t.id,
    code: t.code,
    name: t.name,
    nameDe: t.nameDe,
    description: t.description,
    descriptionDe: t.descriptionDe,
    eventType: t.meta.event_type,
    recurrence: t.meta.recurrence,
    defaultMonth: t.meta.default_month,
    defaultDay: t.meta.default_day,
    durationDays: t.meta.duration_days,
    responsibleRole: t.meta.responsible_role ?? null,
    frameworkRefs: t.meta.framework_refs,
    moduleScope: t.meta.module_scope ?? null,
    moduleEnabled: templateModuleEnabled(t, enabled),
    nextDueDate: firstTemplateDueDate(t.meta, today),
    appliedStartDates: appliedBy.get(t.id) ?? [],
  }));
}

/**
 * Roles that write the compliance calendar — the list POST/PUT/DELETE
 * /api/v1/calendar/events check.
 */
export const CALENDAR_WRITE_ROLES = [
  "admin",
  "risk_manager",
  "control_owner",
  "process_owner",
  "dpo",
  "auditor",
  // [OP-512] the ISB keeps the ISMS calendar (management review, SoA review)
  "ciso",
] as const;

/**
 * Occurrence `n` of a compliance_calendar_event row aliased `e`: the SQL
 * function the calendar (calendar-aggregation.ts) and the digest cron use
 * too, so occurrence n means the same date everywhere. [OP-504] It counts
 * from the anchor day (recurrence_day), not from the possibly clamped first
 * date.
 */
const occ = (n: ReturnType<typeof sql>) =>
  sql`compliance_calendar_occurrence(e.start_at, e.recurrence::text, e.recurrence_day, ${n})`;

const ISO_UTC = `YYYY-MM-DD"T"HH24:MI:SS"Z"`;

/**
 * Date of occurrence `n` of an event (ISO, UTC), or null when the series has
 * no such occurrence: n > 0 for a one-off event, or past recurrence_end_at.
 */
export async function occurrenceAt(
  tx: DbTransaction,
  eventId: string,
  n: number,
): Promise<string | null> {
  const rows = (await tx.execute(sql`
    SELECT to_char(${occ(sql`${n}::int`)} AT TIME ZONE 'UTC', ${ISO_UTC}) AS occ
    FROM compliance_calendar_event e
    WHERE e.id = ${eventId}
      AND e.deleted_at IS NULL
      AND (e.recurrence <> 'none' OR ${n}::int = 0)
      AND (e.recurrence_end_at IS NULL
           OR ${occ(sql`${n}::int`)} <= e.recurrence_end_at)
  `)) as unknown as Array<{ occ: string }>;
  return rows[0]?.occ ?? null;
}

/** First occurrence after `n` that is not marked as done, if any. */
export async function nextOpenOccurrence(
  tx: DbTransaction,
  eventId: string,
  n: number,
): Promise<{ occurrenceIndex: number; occurrenceAt: string } | null> {
  const rows = (await tx.execute(sql`
    SELECT g.n AS occurrence_index,
           to_char(${occ(sql`g.n`)} AT TIME ZONE 'UTC', ${ISO_UTC}) AS occ
    FROM compliance_calendar_event e
    CROSS JOIN generate_series(${n}::int + 1, 520) AS g(n)
    WHERE e.id = ${eventId}
      AND e.recurrence <> 'none'
      AND (e.recurrence_end_at IS NULL
           OR ${occ(sql`g.n`)} <= e.recurrence_end_at)
      AND NOT EXISTS (
        SELECT 1 FROM compliance_calendar_completion c
        WHERE c.event_id = e.id AND c.occurrence_index = g.n)
    ORDER BY g.n
    LIMIT 1
  `)) as unknown as Array<{ occurrence_index: number; occ: string }>;
  const row = rows[0];
  return row
    ? { occurrenceIndex: Number(row.occurrence_index), occurrenceAt: row.occ }
    : null;
}
