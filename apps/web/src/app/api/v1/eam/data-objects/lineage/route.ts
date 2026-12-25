import {
  db,
  eamDataObject,
  eamDataObjectCrud,
  architectureElement,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { isUuidParam, invalidUuidParam } from "@/lib/query-schema";

// GET /api/v1/eam/data-objects/:id/lineage — Data lineage graph
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "ciso",
    "process_owner",
    "auditor",
    "viewer",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("eam", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const dataObjectId = url.searchParams.get("dataObjectId");
  if (!dataObjectId)
    return Response.json({ error: "dataObjectId required" }, { status: 400 });
  // [Wave 4b-7 · OP-116] Check the UUID form before the query — otherwise
  // Postgres decides (22P02) and the response does not name the parameter.
  if (!isUuidParam(dataObjectId)) return invalidUuidParam(req, "dataObjectId");

  const dataObject = await db
    .select()
    .from(eamDataObject)
    .where(
      and(
        eq(eamDataObject.id, dataObjectId),
        eq(eamDataObject.orgId, ctx.orgId),
      ),
    )
    .limit(1);

  if (!dataObject.length)
    return Response.json({ error: "Data object not found" }, { status: 404 });

  const cruds = await db
    .select({
      crud: eamDataObjectCrud,
      appName: architectureElement.name,
    })
    .from(eamDataObjectCrud)
    .leftJoin(
      architectureElement,
      eq(eamDataObjectCrud.applicationId, architectureElement.id),
    )
    .where(eq(eamDataObjectCrud.dataObjectId, dataObjectId));

  return Response.json({
    data: {
      dataObject: dataObject[0],
      creators: cruds
        .filter((c) => c.crud.canCreate)
        .map((c) => ({ id: c.crud.applicationId, name: c.appName })),
      readers: cruds
        .filter((c) => c.crud.canRead)
        .map((c) => ({ id: c.crud.applicationId, name: c.appName })),
      updaters: cruds
        .filter((c) => c.crud.canUpdate)
        .map((c) => ({ id: c.crud.applicationId, name: c.appName })),
      deleters: cruds
        .filter((c) => c.crud.canDelete)
        .map((c) => ({ id: c.crud.applicationId, name: c.appName })),
    },
  });
});
