import { db, ccmConnector } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, count, desc } from "drizzle-orm";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
} from "@/lib/api";
import { createCcmConnectorSchema, sealSecret } from "@grc/shared";
import {
  CCM_MANAGE_ROLES,
  ccmUrlRefusal,
  toCcmConnectorView,
  unknownCcmTargets,
} from "@/lib/ccm-connectors";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/ics/ccm/connectors — List CCM connectors
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset } = paginate(req);
  const where = eq(ccmConnector.orgId, ctx.orgId);

  const [items, [{ value: total }]] = await Promise.all([
    db
      .select()
      .from(ccmConnector)
      .where(where)
      .orderBy(desc(ccmConnector.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(ccmConnector).where(where),
  ]);

  return paginatedResponse(items.map(toCcmConnectorView), total, page, limit);
});

// POST /api/v1/ics/ccm/connectors — Create CCM connector
//
// [OP-483] The credential is sealed on write (it was stored as sent and
// returned in the answer); the URL passes the same literal SSRF check the
// collector applies (the hand-written one let 127.0.0.1, ::1 and
// 169.254.169.254 through); every target must be a live control of the
// organisation.
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(...CCM_MANAGE_ROLES);
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createCcmConnectorSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const refusal = ccmUrlRefusal(body.data.config.url);
  if (refusal) {
    return Response.json({ error: refusal }, { status: 422 });
  }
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

  const { credential, ...fields } = body.data;
  const created = await withAuditContext(ctx, async (tx) => {
    const [item] = await tx
      .insert(ccmConnector)
      .values({
        ...fields,
        orgId: ctx.orgId,
        createdBy: ctx.userId,
        credentialRef: sealSecret(credential),
      })
      .returning();
    return item;
  });

  return Response.json({ data: toCcmConnectorView(created) }, { status: 201 });
});
