import { db, developerApp } from "@grc/db";
import { createDeveloperAppSchema } from "@grc/shared";
import { eq, desc, sql } from "drizzle-orm";
import { withAuth, paginate, paginatedResponse } from "@/lib/api";
import { randomBytes, createHash } from "crypto";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/developer-apps
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const body = createDeveloperAppSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const clientId = randomBytes(32).toString("hex");
  const clientSecret = randomBytes(48).toString("hex");
  const clientSecretHash = createHash("sha256")
    .update(clientSecret)
    .digest("hex");
  const clientSecretLast4 = clientSecret.slice(-4);

  const [created] = await db
    .insert(developerApp)
    .values({
      orgId: ctx.orgId,
      name: body.data.name,
      description: body.data.description,
      clientId,
      clientSecretHash,
      clientSecretLast4,
      redirectUris: body.data.redirectUris,
      grantTypes: body.data.grantTypes,
      logoUrl: body.data.logoUrl,
      homepageUrl: body.data.homepageUrl,
      privacyUrl: body.data.privacyUrl,
      tosUrl: body.data.tosUrl,
      createdBy: ctx.userId,
    })
    .returning();

  return Response.json(
    {
      data: {
        ...created,
        clientSecretHash: undefined,
        clientSecret, // shown only once
      },
    },
    { status: 201 },
  );
});
// GET /api/v1/developer-apps
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset } = paginate(req);

  const rows = await db
    .select({
      id: developerApp.id,
      name: developerApp.name,
      description: developerApp.description,
      clientId: developerApp.clientId,
      clientSecretLast4: developerApp.clientSecretLast4,
      redirectUris: developerApp.redirectUris,
      grantTypes: developerApp.grantTypes,
      status: developerApp.status,
      createdAt: developerApp.createdAt,
    })
    .from(developerApp)
    .where(eq(developerApp.orgId, ctx.orgId))
    .orderBy(desc(developerApp.createdAt))
    .limit(limit)
    .offset(offset);

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(developerApp)
    .where(eq(developerApp.orgId, ctx.orgId));

  // [OP-520] paginatedResponse already builds the Response; wrapping it in
  // Response.json serialised the Response object itself, so the body was {}.
  return paginatedResponse(rows, Number(count), page, limit);
});
