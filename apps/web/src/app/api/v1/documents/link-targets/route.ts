import { requireModule } from "@grc/auth";
import {
  documentLinkScope,
  documentLinkTargetQuerySchema,
  isAuditorDocumentLinkType,
} from "@grc/shared";
import { withAuth } from "@/lib/api";
import { searchLinkTargets } from "@/lib/document-link-targets";
import { apiError } from "@/lib/route-responses";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/documents/link-targets?entityType=risk&search=… — the records
// of one type a document can be linked to, searched by title or id.
//
// [OP-530] The document link dialog asked for the target record's UUID. It
// now picks the record from this list. The roles are those of POST
// /documents/:id/entity-links; an auditor without another linking role
// searches audit records only, and among findings only those raised in an
// audit (the limit documentLinkRefusal applies to the link itself).
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "control_owner",
    "dpo",
    "process_owner",
    "auditor",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("dms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const params = new URL(req.url).searchParams;
  const query = documentLinkTargetQuerySchema.safeParse({
    entityType: params.get("entityType") ?? undefined,
    search: params.get("search") ?? undefined,
  });
  if (!query.success) {
    return Response.json(
      { error: "Validation failed", details: query.error.flatten() },
      { status: 422 },
    );
  }

  const scope = documentLinkScope(ctx.roles ?? []);
  if (
    scope === "none" ||
    (scope === "audit" && !isAuditorDocumentLinkType(query.data.entityType))
  ) {
    return apiError(
      403,
      "auditor_link_audit_records_only",
      "An auditor may link documents only to audit records",
    );
  }

  const data = await searchLinkTargets(
    ctx.orgId,
    query.data.entityType,
    query.data.search,
    scope === "audit",
  );
  return Response.json({ data });
});
