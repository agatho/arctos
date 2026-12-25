// [OP-501] Completion of a single occurrence of a compliance calendar event.
//
//   POST   /api/v1/calendar/events/:id/completions   { occurrenceIndex }
//   DELETE /api/v1/calendar/events/:id/completions?occurrenceIndex=n
//
// Occurrence n is start_at + n recurrence steps (OP-364; n = 0 is the first
// date, the only one of a one-off event). The series is never materialised,
// so the next occurrence already exists; completing one records it as done
// and returns the next open occurrence. Completing twice is a no-op (200).

import { complianceCalendarCompletion, complianceCalendarEvent } from "@grc/db";
import { calendarOccurrenceSchema } from "@grc/shared";
import { and, eq, isNull } from "drizzle-orm";

import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import type { DbTransaction } from "@/lib/db-types";
import {
  CALENDAR_WRITE_ROLES,
  nextOpenOccurrence,
  occurrenceAt,
} from "@/lib/services/calendar-templates";

interface RouteParams {
  params: Promise<{ id: string }>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function liveEvent(tx: DbTransaction, id: string, orgId: string) {
  const [event] = await tx
    .select({ id: complianceCalendarEvent.id })
    .from(complianceCalendarEvent)
    .where(
      and(
        eq(complianceCalendarEvent.id, id),
        eq(complianceCalendarEvent.orgId, orgId),
        isNull(complianceCalendarEvent.deletedAt),
      ),
    );
  return event ?? null;
}

const notFound = () =>
  Response.json({ error: "Event not found" }, { status: 404 });
const noOccurrence = (occurrenceIndex: number) =>
  Response.json(
    { error: "The event has no such occurrence", details: { occurrenceIndex } },
    { status: 422 },
  );

export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth(...CALENDAR_WRITE_ROLES);
  if (ctx instanceof Response) return ctx;

  const { id } = await params;
  if (!UUID.test(id)) return notFound();

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    raw = null;
  }
  const body = calendarOccurrenceSchema.safeParse(raw);
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const n = body.data.occurrenceIndex;

  const outcome = await withAuditContext(ctx, async (tx) => {
    if (!(await liveEvent(tx, id, ctx.orgId))) return "not_found" as const;
    const at = await occurrenceAt(tx, id, n);
    if (!at) return "no_occurrence" as const;

    const [inserted] = await tx
      .insert(complianceCalendarCompletion)
      .values({
        orgId: ctx.orgId,
        eventId: id,
        occurrenceIndex: n,
        occurrenceAt: new Date(at),
        completedBy: ctx.userId,
      })
      .onConflictDoNothing()
      .returning();
    const [completion] = inserted
      ? [inserted]
      : await tx
          .select()
          .from(complianceCalendarCompletion)
          .where(
            and(
              eq(complianceCalendarCompletion.eventId, id),
              eq(complianceCalendarCompletion.occurrenceIndex, n),
            ),
          );
    return {
      created: Boolean(inserted),
      completion,
      next: await nextOpenOccurrence(tx, id, n),
    };
  });

  if (outcome === "not_found") return notFound();
  if (outcome === "no_occurrence") return noOccurrence(n);
  return Response.json(
    { data: { completion: outcome.completion, next: outcome.next } },
    { status: outcome.created ? 201 : 200 },
  );
});

export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth(...CALENDAR_WRITE_ROLES);
  if (ctx instanceof Response) return ctx;

  const { id } = await params;
  if (!UUID.test(id)) return notFound();

  const param = new URL(req.url).searchParams.get("occurrenceIndex");
  const body = calendarOccurrenceSchema.safeParse({
    occurrenceIndex:
      param !== null && /^\d+$/.test(param) ? Number(param) : param,
  });
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const n = body.data.occurrenceIndex;

  const removed = await withAuditContext(ctx, async (tx) => {
    if (!(await liveEvent(tx, id, ctx.orgId))) return null;
    return tx
      .delete(complianceCalendarCompletion)
      .where(
        and(
          eq(complianceCalendarCompletion.eventId, id),
          eq(complianceCalendarCompletion.orgId, ctx.orgId),
          eq(complianceCalendarCompletion.occurrenceIndex, n),
        ),
      )
      .returning({ id: complianceCalendarCompletion.id });
  });

  if (removed === null) return notFound();
  if (removed.length === 0) {
    return Response.json(
      { error: "Occurrence is not completed" },
      { status: 404 },
    );
  }
  return Response.json({ data: { reopened: true, occurrenceIndex: n } });
});
