import {
  db,
  auditAnalyticsResult,
  auditAnalyticsImport,
  finding,
  workItem,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { createFindingFromAnalysisSchema } from "@grc/shared";
import { eq, and, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

class FindingAlreadyLinked extends Error {}

// POST /api/v1/audit-mgmt/analytics/results/:id/create-finding — Create finding from flagged items
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  // [OP-365] Same roles as creating a finding from a checklist item.
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = await req.json();
  const parsed = createFindingFromAnalysisSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.flatten() }, { status: 422 });
  }

  // Verify result exists
  const [result] = await db
    .select({
      id: auditAnalyticsResult.id,
      analysisType: auditAnalyticsResult.analysisType,
      summaryJson: auditAnalyticsResult.summaryJson,
      findingId: auditAnalyticsResult.findingId,
      auditId: auditAnalyticsImport.auditId,
    })
    .from(auditAnalyticsResult)
    .innerJoin(
      auditAnalyticsImport,
      eq(auditAnalyticsImport.id, auditAnalyticsResult.importId),
    )
    .where(
      and(
        eq(auditAnalyticsResult.id, id),
        eq(auditAnalyticsResult.orgId, ctx.orgId),
      ),
    );

  if (!result) {
    return Response.json(
      { error: "Analysis result not found" },
      { status: 404 },
    );
  }

  if (result.findingId) {
    return Response.json(
      { error: "Finding already created for this analysis result" },
      { status: 409 },
    );
  }

  const summary = result.summaryJson as {
    flaggedCount: number;
    totalAnalyzed: number;
  };
  const title =
    parsed.data.title ??
    `Analytics Finding: ${result.analysisType} — ${summary.flaggedCount} flagged items`;
  const description =
    parsed.data.description ??
    `Automated finding from ${result.analysisType} analysis. ${summary.flaggedCount} of ${summary.totalAnalyzed} items flagged for review.`;

  // [OP-365] This used to store a crypto.randomUUID() as finding_id and
  // create nothing: the result showed a linked finding that did not exist.
  // It now creates the shared finding (with its work item, as every other
  // finding route does), tied to the import's audit when it has one, and
  // links it in the same transaction. The update only applies while no
  // finding is linked, so two concurrent requests cannot both create one.
  const created = await withAuditContext(ctx, async (tx) => {
    const [wi] = await tx
      .insert(workItem)
      .values({
        orgId: ctx.orgId,
        typeKey: "finding",
        name: title,
        status: "draft",
        responsibleId: parsed.data.ownerId,
        grcPerspective: ["audit"],
        createdBy: ctx.userId,
        updatedBy: ctx.userId,
      })
      .returning();

    const [row] = await tx
      .insert(finding)
      .values({
        orgId: ctx.orgId,
        workItemId: wi.id,
        title,
        description,
        severity: parsed.data.severity,
        source: "audit",
        auditId: result.auditId,
        ownerId: parsed.data.ownerId,
        createdBy: ctx.userId,
        updatedBy: ctx.userId,
      })
      .returning();

    const linked = await tx
      .update(auditAnalyticsResult)
      .set({ findingId: row.id })
      .where(
        and(
          eq(auditAnalyticsResult.id, id),
          isNull(auditAnalyticsResult.findingId),
        ),
      )
      .returning({ id: auditAnalyticsResult.id });
    if (linked.length === 0) {
      throw new FindingAlreadyLinked();
    }
    return row;
  }).catch((err: unknown) => {
    if (err instanceof FindingAlreadyLinked) return null;
    throw err;
  });

  if (!created) {
    return Response.json(
      { error: "Finding already created for this analysis result" },
      { status: 409 },
    );
  }

  return Response.json(
    {
      data: {
        findingId: created.id,
        title,
        description,
        linkedAnalysisResultId: id,
      },
    },
    { status: 201 },
  );
});
