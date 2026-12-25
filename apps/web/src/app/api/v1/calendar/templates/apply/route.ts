// [OP-501] POST /api/v1/calendar/templates/apply — "create from template".
//
// Creates one recurring compliance_calendar_event per selected template. The
// event starts on the template's first due date on or after `startDate` (or
// on the item's `firstDueDate`), spans the template's duration as an all-day
// event and recurs with the template's cadence; its occurrences are derived
// at query time (OP-364), completion is tracked per occurrence
// (.../events/:id/completions).
//
// [OP-504] The template's day is the event's anchor day (recurrence_day):
// a "31st" whose first due date is clamped to 30 June still falls on
// 31 December. A first date the user chose on another day anchors the series
// on that day instead (calendarAnchorDay; the table's trigger applies the
// same rule).
//
// Title and description are written in `language` (the creator's UI
// language); the event keeps template_entry_id, so the calendar can show the
// template in the viewer's language.
//
// Idempotent per org + template + first date: a template already applied with
// the same first date is reported under `skipped` and not created again
// (partial unique index compliance_calendar_event_template_start_uidx).
//
// No route-level requireModule — the calendar has no module key; instead
// every template's own module (module_scope) must be switched on.

import { complianceCalendarEvent, userOrganizationRole } from "@grc/db";
import {
  applyCalendarTemplatesSchema,
  calendarAnchorDay,
  firstTemplateDueDate,
  templateEventLastDay,
} from "@grc/shared";
import { and, eq, isNull } from "drizzle-orm";

import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import {
  CALENDAR_WRITE_ROLES,
  enabledModuleKeys,
  loadCalendarTemplates,
  templateModuleEnabled,
} from "@/lib/services/calendar-templates";

function invalid(error: string, details: unknown, detailCode?: string) {
  // [OP-506] `detailCode` lets the client say this in the reader's language.
  return Response.json(
    { error, details, ...(detailCode ? { detailCode } : {}) },
    { status: 422 },
  );
}

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(...CALENDAR_WRITE_ROLES);
  if (ctx instanceof Response) return ctx;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return invalid("Validation failed", { formErrors: ["invalid JSON"] });
  }
  const body = applyCalendarTemplatesSchema.safeParse(raw);
  if (!body.success) {
    return invalid("Validation failed", body.error.flatten());
  }
  const { items, startDate, ownerId, language } = body.data;

  const templates = new Map(
    (await loadCalendarTemplates()).map((t) => [t.id, t]),
  );
  const unknownIds = items
    .map((i) => i.templateId)
    .filter((id) => !templates.has(id));
  if (unknownIds.length > 0) {
    return invalid("Unknown template", { templateIds: unknownIds });
  }

  const enabled = await enabledModuleKeys(ctx.orgId);
  const blocked = items
    .map((i) => templates.get(i.templateId)!)
    .filter((t) => !templateModuleEnabled(t, enabled));
  if (blocked.length > 0) {
    return invalid("Module not enabled", {
      templates: blocked.map((t) => t.code),
      modules: [...new Set(blocked.map((t) => t.meta.module_scope))],
    });
  }

  const planned = items.map((item) => {
    const t = templates.get(item.templateId)!;
    const first = item.firstDueDate ?? firstTemplateDueDate(t.meta, startDate);
    const last = templateEventLastDay(first, t.meta.duration_days);
    const de = language === "de";
    const startAt = new Date(`${first}T00:00:00.000Z`);
    return {
      template: t,
      first,
      values: {
        orgId: ctx.orgId,
        title: (de ? t.nameDe : null) ?? t.name,
        description: (de ? t.descriptionDe : null) ?? t.description,
        startAt,
        recurrenceDay: calendarAnchorDay(startAt, t.meta.default_day),
        endAt: new Date(`${last}T00:00:00.000Z`),
        isAllDay: true,
        eventType: t.meta.event_type,
        module: t.meta.module_scope ?? null,
        recurrence: t.meta.recurrence,
        templateEntryId: t.id,
        ownerId: ownerId ?? null,
        createdBy: ctx.userId,
      },
    };
  });

  const result = await withAuditContext(ctx, async (tx) => {
    if (ownerId) {
      const [member] = await tx
        .select({ id: userOrganizationRole.id })
        .from(userOrganizationRole)
        .where(
          and(
            eq(userOrganizationRole.userId, ownerId),
            eq(userOrganizationRole.orgId, ctx.orgId),
            isNull(userOrganizationRole.deletedAt),
          ),
        )
        .limit(1);
      if (!member) return null;
    }
    return tx
      .insert(complianceCalendarEvent)
      .values(planned.map((p) => p.values))
      .onConflictDoNothing()
      .returning({
        id: complianceCalendarEvent.id,
        templateEntryId: complianceCalendarEvent.templateEntryId,
      });
  });
  if (result === null) {
    return invalid(
      "Owner is not a member of this organization",
      { ownerId },
      "related_not_in_org",
    );
  }

  const createdBy = new Map(result.map((r) => [r.templateEntryId, r.id]));
  const created = [];
  const skipped = [];
  for (const p of planned) {
    const entry = {
      templateId: p.template.id,
      code: p.template.code,
      firstDueDate: p.first,
    };
    const eventId = createdBy.get(p.template.id);
    if (eventId) created.push({ ...entry, eventId });
    else skipped.push({ ...entry, reason: "already_applied" as const });
  }

  return Response.json(
    { data: { created, skipped } },
    { status: created.length > 0 ? 201 : 200 },
  );
});
