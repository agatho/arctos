import { db, soxWalkthrough } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/ics/sox/walkthroughs/:id/review
//
// [OP-354] Signs off a SOX walkthrough as reviewed. `reviewed_by` and
// `reviewed_at` existed on the table, but no route wrote them (left open by
// OP-407): every walkthrough stayed unreviewed.
//
// The walkthrough has two states, performed and reviewed; the only
// transition is performed -> reviewed, and it happens once:
//   * the reviewer is the caller, never taken from a body;
//   * the person who performed the walkthrough cannot review it (403,
//     segregation of duties, as for working papers);
//   * a reviewed walkthrough cannot be reviewed again (409). The update is
//     conditional on `reviewed_at IS NULL`, so two concurrent reviews cannot
//     both apply.
// Same roles as recording a walkthrough.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "control_owner", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const [walkthrough] = await db
    .select({
      performedBy: soxWalkthrough.performedBy,
      reviewedAt: soxWalkthrough.reviewedAt,
    })
    .from(soxWalkthrough)
    .where(and(eq(soxWalkthrough.id, id), eq(soxWalkthrough.orgId, ctx.orgId)));
  if (!walkthrough) {
    return Response.json({ error: "Walkthrough not found" }, { status: 404 });
  }
  if (walkthrough.reviewedAt !== null) {
    return Response.json(
      {
        error: "The walkthrough has already been reviewed",
        detailCode: "already_processed",
      },
      { status: 409 },
    );
  }
  if (walkthrough.performedBy === ctx.userId) {
    return Response.json(
      {
        error: "The performer cannot review their own walkthrough",
        detailCode: "segregation_of_duties",
        code: "segregation_of_duties",
      },
      { status: 403 },
    );
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(soxWalkthrough)
      .set({ reviewedBy: ctx.userId, reviewedAt: new Date() })
      .where(
        and(
          eq(soxWalkthrough.id, id),
          eq(soxWalkthrough.orgId, ctx.orgId),
          isNull(soxWalkthrough.reviewedAt),
        ),
      )
      .returning();
    return row;
  });
  if (!updated) {
    return Response.json(
      {
        error: "The walkthrough has already been reviewed",
        detailCode: "already_processed",
      },
      { status: 409 },
    );
  }
  return Response.json({ data: updated });
});
