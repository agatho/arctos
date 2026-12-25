import { db, process, processEvent, processEventLog } from "@grc/db";
import {
  createEventLogImportSchema,
  parseEventLogCsv,
  type MinedEvent,
} from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq, desc, count, isNull } from "drizzle-orm";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
} from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/bpm/mining — List imported event logs
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "process_owner", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("bpm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset } = paginate(new URL(req.url).searchParams);
  const rows = await db
    .select()
    .from(processEventLog)
    .where(eq(processEventLog.orgId, ctx.orgId))
    .orderBy(desc(processEventLog.importedAt))
    .limit(limit)
    .offset(offset);
  // [OP-369] The total was the length of this page.
  const [{ total }] = await db
    .select({ total: count() })
    .from(processEventLog)
    .where(eq(processEventLog.orgId, ctx.orgId));
  return paginatedResponse(rows, total, page, limit);
});
// POST /api/v1/bpm/mining — Import an event log
//
// [OP-388] Stored the import as "importing" and queued nothing ("In
// production: queue BullMQ job"); the request did not even carry the
// events, so every import stayed "importing" with no data. The log now comes
// with the request, as CSV text with a column mapping or as rows, is parsed
// and stored in the same request, and the import is "completed" with its
// event, case and activity counts and date range. A log that cannot be read
// is refused (422) and nothing is stored. Event logs are capped at 50,000
// events per import.
const MAX_EVENTS = 50_000;
const BATCH = 1_000;

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "process_owner");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("bpm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createEventLogImportSchema.safeParse(await req.json());
  if (!body.success)
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  const v = body.data;

  if (v.processId) {
    const [p] = await db
      .select({ id: process.id })
      .from(process)
      .where(
        and(
          eq(process.id, v.processId),
          eq(process.orgId, ctx.orgId),
          isNull(process.deletedAt),
        ),
      );
    if (!p)
      return Response.json({ error: "Process not found" }, { status: 404 });
  }

  let events: MinedEvent[];
  if (v.events && v.events.length > 0) {
    events = v.events.map((e) => ({
      caseId: e.caseId,
      activity: e.activity,
      timestamp: new Date(e.timestamp),
      resource: e.resource ?? null,
    }));
  } else if (v.csv) {
    if (v.formatSource !== "csv") {
      return Response.json(
        { error: "Only CSV event logs can be read; XES is not supported" },
        { status: 422 },
      );
    }
    if (!v.columnMapping) {
      return Response.json(
        { error: "columnMapping is required for a CSV log" },
        { status: 422 },
      );
    }
    const parsed = parseEventLogCsv(v.csv, v.columnMapping, MAX_EVENTS);
    if (!parsed.ok) {
      return Response.json({ error: parsed.error }, { status: 422 });
    }
    events = parsed.events;
  } else {
    return Response.json(
      { error: "The import carries no events (csv or events)" },
      { status: 422 },
    );
  }

  const times = events.map((e) => e.timestamp.getTime());
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(processEventLog)
      .values({
        orgId: ctx.orgId,
        processId: v.processId,
        importName: v.importName,
        formatSource: v.formatSource,
        importedBy: ctx.userId,
        status: "completed",
        eventCount: events.length,
        caseCount: new Set(events.map((e) => e.caseId)).size,
        activityCount: new Set(events.map((e) => e.activity)).size,
        dateRangeStart: day(Math.min(...times)),
        dateRangeEnd: day(Math.max(...times)),
      })
      .returning();
    for (let i = 0; i < events.length; i += BATCH) {
      await tx.insert(processEvent).values(
        events.slice(i, i + BATCH).map((e) => ({
          eventLogId: row.id,
          orgId: ctx.orgId,
          caseId: e.caseId,
          activity: e.activity,
          timestamp: e.timestamp,
          resource: e.resource,
        })),
      );
    }
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
