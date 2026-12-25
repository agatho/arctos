import { db, auditChecklistItem, auditChecklist, evidence } from "@grc/db";
import { evaluateChecklistItemSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { eq, and, sql, inArray, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = {
  params: Promise<{ id: string; checklistId: string; itemId: string }>;
};

// PUT /api/v1/audit-mgmt/audits/[id]/checklists/[checklistId]/items/[itemId]
// Evaluate a checklist item (result + notes + evidence)
export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: RouteParams,
) {
  const { id, checklistId, itemId } = await params;
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = evaluateChecklistItemSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  // Verify checklist belongs to audit and org
  const [checklist] = await db
    .select()
    .from(auditChecklist)
    .where(
      and(
        eq(auditChecklist.id, checklistId),
        eq(auditChecklist.auditId, id),
        eq(auditChecklist.orgId, ctx.orgId),
      ),
    );

  if (!checklist) {
    return Response.json({ error: "Checklist not found" }, { status: 404 });
  }

  // [OP-498] evidence_ids is a plain uuid[] without a foreign key, so an id
  // that names no evidence of this organisation (a typo, a deleted record,
  // another tenant's id) was stored and later shown as a dangling badge.
  const evidenceIds = [...new Set(body.data.evidenceIds ?? [])];
  if (evidenceIds.length > 0) {
    const known = await db
      .select({ id: evidence.id })
      .from(evidence)
      .where(
        and(
          inArray(evidence.id, evidenceIds),
          eq(evidence.orgId, ctx.orgId),
          isNull(evidence.deletedAt),
        ),
      );
    const knownIds = new Set(known.map((r) => r.id));
    const unknown = evidenceIds.filter((x) => !knownIds.has(x));
    if (unknown.length > 0) {
      return Response.json(
        { error: "Unknown evidence", unknownEvidenceIds: unknown },
        { status: 422 },
      );
    }
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(auditChecklistItem)
      .set({
        result: body.data.result,
        notes: body.data.notes,
        evidenceIds: body.data.evidenceIds ? evidenceIds : undefined,
        // ISO 19011 / ISO 17021-1 Arbeitspapier-Felder
        criterionReference: body.data.criterionReference,
        // jsonb — Drizzle expects the array directly. Undefined → leave
        // untouched (no overwrite), empty array → explicitly reset.
        methodEntries: body.data.methodEntries ?? [],
        riskRating: body.data.riskRating,
        correctiveActionSuggestion: body.data.correctiveActionSuggestion,
        remediationDeadline: body.data.remediationDeadline,
        completedAt: new Date(),
        completedBy: ctx.userId,
      })
      .where(
        and(
          eq(auditChecklistItem.id, itemId),
          eq(auditChecklistItem.checklistId, checklistId),
          eq(auditChecklistItem.orgId, ctx.orgId),
        ),
      )
      .returning();

    if (!row) return null;

    // Update completed count on checklist
    const [countResult] = await tx
      .select({
        completed: sql<number>`COUNT(*) FILTER (WHERE ${auditChecklistItem.result} IS NOT NULL)`,
      })
      .from(auditChecklistItem)
      .where(eq(auditChecklistItem.checklistId, checklistId));

    await tx
      .update(auditChecklist)
      .set({ completedItems: countResult.completed })
      .where(eq(auditChecklist.id, checklistId));

    return row;
  });

  if (!updated) {
    return Response.json(
      { error: "Checklist item not found" },
      { status: 404 },
    );
  }

  return Response.json({ data: updated });
});
