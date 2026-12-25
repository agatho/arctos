import { db, evidenceRequest, control, audit } from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  normalizeEvidenceRequestStatus,
  updateEvidenceRequestSchema,
} from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import { checkOrgMember, checkOrgRefs } from "@/lib/org-refs";
import {
  hasOrgRole,
  isoToday,
  selectEvidenceRequests,
  toEvidenceRequestDto,
} from "@/lib/evidence-requests";

// [OP-472] /api/v1/evidence-requests/:id — detail, edit, delete.
// Status changes go through /:id/transition, never through PATCH.

type IdCtx = { params: Promise<{ id: string }> };

async function loadRow(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(evidenceRequest)
    .where(and(eq(evidenceRequest.id, id), eq(evidenceRequest.orgId, orgId)));
  return row;
}

// GET /api/v1/evidence-requests/:id
export const GET = withErrorHandler<IdCtx>(async function GET(req, { params }) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const id = requireUuidParam((await params).id);

  const [row] = await selectEvidenceRequests(
    and(eq(evidenceRequest.id, id), eq(evidenceRequest.orgId, ctx.orgId)),
  );
  if (!row) {
    return Response.json(
      { error: "Evidence request not found" },
      { status: 404 },
    );
  }
  return Response.json({ data: toEvidenceRequestDto(row, isoToday()) });
});

// PATCH /api/v1/evidence-requests/:id — edit while the request is unanswered
export const PATCH = withErrorHandler<IdCtx>(async function PATCH(
  req,
  { params },
) {
  const ctx = await withAuth(
    "admin",
    "auditor",
    "risk_manager",
    "control_owner",
    "compliance_officer",
    "ciso",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const id = requireUuidParam((await params).id);

  const existing = await loadRow(ctx.orgId, id);
  if (!existing) {
    return Response.json(
      { error: "Evidence request not found" },
      { status: 404 },
    );
  }
  if (existing.requestedBy !== ctx.userId && !hasOrgRole(ctx, "admin")) {
    return Response.json(
      {
        error: "Only the requester or an admin can edit this request",
        detailCode: "not_record_owner",
      },
      { status: 403 },
    );
  }
  const status = normalizeEvidenceRequestStatus(existing.status);
  if (status !== "open" && status !== "rejected") {
    return Response.json(
      {
        error: `A request in status '${status}' can no longer be edited`,
        detailCode: "status_precondition",
      },
      { status: 422 },
    );
  }

  const body = updateEvidenceRequestSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const d = body.data;

  const memberError = await checkOrgMember(
    ctx.orgId,
    "requestedFrom",
    d.requestedFrom,
  );
  if (memberError) return memberError;
  const refError = await checkOrgRefs(ctx.orgId, [
    { field: "controlId", id: d.controlId, table: control },
    { field: "auditId", id: d.auditId, table: audit },
  ]);
  if (refError) return refError;

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(evidenceRequest)
      .set({
        ...(d.title !== undefined ? { title: d.title } : {}),
        ...(d.description !== undefined ? { description: d.description } : {}),
        ...(d.requestedFrom !== undefined
          ? { requestedFrom: d.requestedFrom }
          : {}),
        ...(d.controlId !== undefined ? { controlId: d.controlId } : {}),
        ...(d.auditId !== undefined ? { auditId: d.auditId } : {}),
        ...(d.dueDate !== undefined ? { dueDate: d.dueDate } : {}),
        ...(d.priority !== undefined ? { priority: d.priority } : {}),
      })
      .where(
        and(eq(evidenceRequest.id, id), eq(evidenceRequest.orgId, ctx.orgId)),
      )
      .returning();
    return row;
  });

  return Response.json({ data: updated });
});

// DELETE /api/v1/evidence-requests/:id — withdraw a request raised in error.
// An accepted request is part of the audit evidence and stays.
export const DELETE = withErrorHandler<IdCtx>(async function DELETE(
  req,
  { params },
) {
  const ctx = await withAuth(
    "admin",
    "auditor",
    "risk_manager",
    "control_owner",
    "compliance_officer",
    "ciso",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const id = requireUuidParam((await params).id);

  const existing = await loadRow(ctx.orgId, id);
  if (!existing) {
    return Response.json(
      { error: "Evidence request not found" },
      { status: 404 },
    );
  }
  if (existing.requestedBy !== ctx.userId && !hasOrgRole(ctx, "admin")) {
    return Response.json(
      {
        error: "Only the requester or an admin can delete this request",
        detailCode: "not_record_owner",
      },
      { status: 403 },
    );
  }
  if (normalizeEvidenceRequestStatus(existing.status) === "accepted") {
    return Response.json(
      {
        error: "An accepted evidence request cannot be deleted",
        detailCode: "record_locked",
      },
      { status: 422 },
    );
  }

  await withAuditContext(ctx, async (tx) => {
    await tx
      .delete(evidenceRequest)
      .where(
        and(eq(evidenceRequest.id, id), eq(evidenceRequest.orgId, ctx.orgId)),
      );
  });

  return Response.json({ data: { id, deleted: true } });
});
