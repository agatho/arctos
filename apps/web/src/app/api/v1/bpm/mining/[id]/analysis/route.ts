import { db, processEvent, processEventLog } from "@grc/db";
import { analyseEventLog } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, asc, eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/bpm/mining/:id/analysis
//
// [OP-388] The mining analysis of one imported event log, computed from its
// stored events (analyseEventLog in @grc/shared): case and event counts,
// activity frequencies, the most frequent variants with their share,
// throughput (average, median, maximum in hours), the direct-follows edges
// with their average waiting time, the edge with the longest wait, and the
// activities repeated within a case (rework). There was no analysis at all.
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "process_owner", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("bpm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const [log] = await db
    .select()
    .from(processEventLog)
    .where(
      and(eq(processEventLog.id, id), eq(processEventLog.orgId, ctx.orgId)),
    );
  if (!log) {
    return Response.json({ error: "Event log not found" }, { status: 404 });
  }

  const events = await db
    .select({
      caseId: processEvent.caseId,
      activity: processEvent.activity,
      timestamp: processEvent.timestamp,
    })
    .from(processEvent)
    .where(
      and(eq(processEvent.eventLogId, id), eq(processEvent.orgId, ctx.orgId)),
    )
    .orderBy(asc(processEvent.timestamp));

  return Response.json({
    data: { log, analysis: analyseEventLog(events) },
  });
});
