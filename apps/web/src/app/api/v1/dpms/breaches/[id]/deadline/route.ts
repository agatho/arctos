// GET /api/v1/dpms/breaches/[id]/deadline
//
// Sprint 3.4: Art. 33(1) 72h deadline countdown with an urgency level.

import { db, dataBreach } from "@grc/db";
import { requireModule } from "@grc/auth";
import { computeBreachDeadline } from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ id: string }> };

export const GET = withErrorHandler(async function GET(
  _req: Request,
  { params }: RouteParams,
) {
  const { id } = await params;
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("dpms", ctx.orgId, "GET");
  if (moduleCheck) return moduleCheck;

  const [row] = await db
    .select()
    .from(dataBreach)
    .where(and(eq(dataBreach.id, id), eq(dataBreach.orgId, ctx.orgId)));
  if (!row) {
    return Response.json({ error: "Breach not found" }, { status: 404 });
  }

  if (!row.detectedAt) {
    return Response.json({
      data: {
        breachId: id,
        deadline: null,
        hint: "detectedAt not set — the 72-hour timer does not start.",
      },
    });
  }

  const d = computeBreachDeadline(new Date(row.detectedAt));

  return Response.json({
    data: {
      breachId: row.id,
      status: row.status,
      severity: row.severity,
      detectedAt: row.detectedAt,
      deadlineAtIso: d.deadlineAt.toISOString(),
      hoursRemaining: d.hoursRemaining,
      overdue: d.overdue,
      urgency: d.urgency,
      dpaNotifiedAt: row.dpaNotifiedAt,
      individualsNotifiedAt: row.individualsNotifiedAt,
      hint:
        d.overdue && !row.dpaNotifiedAt
          ? "72-hour deadline exceeded. The DPA notification MUST state the reasons for the delay (Art. 33(1), second sentence)."
          : d.urgency === "red"
            ? "Critical. < 6h remaining."
            : d.urgency === "orange"
              ? "< 24h. Prepare the notification."
              : d.urgency === "yellow"
                ? "< 48h. Complete the assessment."
                : "Within the window.",
    },
  });
});
