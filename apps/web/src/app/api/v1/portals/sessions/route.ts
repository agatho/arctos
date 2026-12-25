import { db, portalSession } from "@grc/db";
import { eq, and, sql, desc } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import {
  createPortalSessionSchema,
  listPortalSessionsQuerySchema,
} from "@grc/shared";
import { randomBytes } from "crypto";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/portals/sessions
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const url = new URL(req.url);
  const query = listPortalSessionsQuerySchema.parse(
    Object.fromEntries(url.searchParams),
  );
  const conditions: ReturnType<typeof eq>[] = [
    eq(portalSession.orgId, ctx.orgId),
  ];
  if (query.portalConfigId)
    conditions.push(eq(portalSession.portalConfigId, query.portalConfigId));
  if (query.status) conditions.push(eq(portalSession.status, query.status));
  // [OP-176] `email` was validated and dropped. It matches the external
  // participant's address, ignoring case.
  if (query.email)
    conditions.push(
      sql`lower(${portalSession.externalEmail}) = lower(${query.email})`,
    );

  const offset = (query.page - 1) * query.limit;
  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(portalSession)
      .where(and(...conditions))
      .orderBy(desc(portalSession.createdAt))
      .limit(query.limit)
      .offset(offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(portalSession)
      .where(and(...conditions)),
  ]);

  return Response.json({
    data: rows,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  });
});
// POST /api/v1/portals/sessions
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const body = createPortalSessionSchema.parse(await req.json());

  const accessToken = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + body.expiresInHours * 3600 * 1000);

  const result = await withAuditContext(ctx, async (tx) => {
    const [created] = await tx
      .insert(portalSession)
      .values({
        orgId: ctx.orgId,
        portalConfigId: body.portalConfigId,
        externalEmail: body.externalEmail,
        externalName: body.externalName,
        externalOrg: body.externalOrg,
        language: body.language,
        accessToken,
        expiresAt,
      })
      .returning();
    return created;
  });

  return Response.json({ data: result }, { status: 201 });
});
