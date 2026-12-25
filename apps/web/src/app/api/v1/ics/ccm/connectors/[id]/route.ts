import { db, ccmConnector } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import { sealSecret, updateCcmConnectorSchema } from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import {
  CCM_MANAGE_ROLES,
  ccmUrlRefusal,
  toCcmConnectorView,
  unknownCcmTargets,
} from "@/lib/ccm-connectors";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see the collection route).
import { withErrorHandler } from "@/lib/api-wrapper";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// GET /api/v1/ics/ccm/connectors/:id
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const [row] = await db
    .select()
    .from(ccmConnector)
    .where(and(eq(ccmConnector.id, id), eq(ccmConnector.orgId, ctx.orgId)));
  if (!row) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ data: toCcmConnectorView(row) });
});

// PATCH /api/v1/ics/ccm/connectors/:id
//
// [OP-483] Edit, pause (isActive false) or resume a connector. There is no
// DELETE: its evidence is immutable and references it, so a connector that
// is no longer wanted is paused. A credential of "" removes the stored one.
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth(...CCM_MANAGE_ROLES);
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = updateCcmConnectorSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const { id } = await params;

  if (body.data.config) {
    const refusal = ccmUrlRefusal(body.data.config.url);
    if (refusal) return Response.json({ error: refusal }, { status: 422 });
  }
  if (body.data.targetControlIds) {
    const unknown = await unknownCcmTargets(
      ctx.orgId,
      body.data.targetControlIds,
    );
    if (unknown.length > 0) {
      return Response.json(
        { error: "Unknown target controls", details: { unknown } },
        { status: 422 },
      );
    }
  }

  const { credential, ...fields } = body.data;
  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(ccmConnector)
      .set({
        ...fields,
        ...(credential === undefined
          ? {}
          : {
              credentialRef: credential === "" ? null : sealSecret(credential),
            }),
      })
      .where(and(eq(ccmConnector.id, id), eq(ccmConnector.orgId, ctx.orgId)))
      .returning();
    return row;
  });
  if (!updated) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ data: toCcmConnectorView(updated) });
});
