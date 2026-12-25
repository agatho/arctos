import { db, xbrlTaxonomy, xbrlTag, xbrlTaggingInstance } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, asc, count, eq } from "drizzle-orm";
import { createXbrlTaxonomySchema } from "@grc/shared";
import { withAuth, requirePlatformAdmin } from "@/lib/api";
import {
  conflict,
  readJsonBody,
  validationFailed,
} from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-474] XBRL taxonomies. `xbrl_taxonomy` and `xbrl_tag` are reference data
// shared by every tenant (no org_id); writes therefore need a platform
// administrator — `withAuth` enforces that for the /xbrl/taxonomies prefix
// (PLATFORM_SCOPED_WRITE_PREFIXES in lib/module-guard.ts). The KPIs are the
// calling organisation's tagging progress against the active taxonomies.

// GET /api/v1/xbrl/taxonomies
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const [taxonomies, taggable, instances] = await Promise.all([
    db
      .select({
        id: xbrlTaxonomy.id,
        name: xbrlTaxonomy.name,
        version: xbrlTaxonomy.version,
        taxonomyType: xbrlTaxonomy.taxonomyType,
        namespaceUri: xbrlTaxonomy.namespaceUri,
        entryPointUrl: xbrlTaxonomy.entryPointUrl,
        isActive: xbrlTaxonomy.isActive,
        createdAt: xbrlTaxonomy.createdAt,
        elementCount: count(xbrlTag.id),
      })
      .from(xbrlTaxonomy)
      .leftJoin(xbrlTag, eq(xbrlTag.taxonomyId, xbrlTaxonomy.id))
      .groupBy(xbrlTaxonomy.id)
      .orderBy(asc(xbrlTaxonomy.name), asc(xbrlTaxonomy.version)),
    db
      .select({ value: count() })
      .from(xbrlTag)
      .innerJoin(xbrlTaxonomy, eq(xbrlTag.taxonomyId, xbrlTaxonomy.id))
      .where(
        and(eq(xbrlTaxonomy.isActive, true), eq(xbrlTag.isAbstract, false)),
      ),
    db
      .select({
        tagId: xbrlTaggingInstance.tagId,
        taxonomyId: xbrlTaggingInstance.taxonomyId,
        status: xbrlTaggingInstance.status,
      })
      .from(xbrlTaggingInstance)
      .where(eq(xbrlTaggingInstance.orgId, ctx.orgId)),
  ]);

  const active = new Set(taxonomies.filter((t) => t.isActive).map((t) => t.id));
  const assigned = new Set(
    instances.filter((i) => active.has(i.taxonomyId)).map((i) => i.tagId),
  );
  const statuses = instances.map((i) => i.status);
  const validationStatus = statuses.includes("rejected")
    ? "failed"
    : statuses.length > 0 &&
        statuses.every((s) => s === "validated" || s === "final")
      ? "passed"
      : "pending";

  return Response.json({
    data: taxonomies.map((t) => ({ ...t, standard: t.taxonomyType })),
    kpis: {
      taxonomiesLoaded: active.size,
      tagsAssigned: assigned.size,
      openTags: Math.max(0, (taggable[0]?.value ?? 0) - assigned.size),
      validationStatus,
    },
  });
});

// POST /api/v1/xbrl/taxonomies — platform administrators only (see above).
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const platformCheck = await requirePlatformAdmin(ctx);
  if (platformCheck) return platformCheck;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createXbrlTaxonomySchema.safeParse(await readJsonBody(req));
  if (!body.success) return validationFailed(body.error);

  const [duplicate] = await db
    .select({ id: xbrlTaxonomy.id })
    .from(xbrlTaxonomy)
    .where(
      and(
        eq(xbrlTaxonomy.name, body.data.name),
        eq(xbrlTaxonomy.version, body.data.version),
      ),
    );
  if (duplicate) {
    return conflict(
      `Taxonomy ${body.data.name} ${body.data.version} already exists`,
    );
  }

  // Reference data without org_id: no tenant audit context to attach to;
  // the platform-admin gate in withAuth is the control.
  const [created] = await db
    .insert(xbrlTaxonomy)
    .values({
      name: body.data.name,
      version: body.data.version,
      taxonomyType: body.data.taxonomyType,
      namespaceUri: body.data.namespaceUri ?? null,
      entryPointUrl: body.data.entryPointUrl ?? null,
      isActive: body.data.isActive,
    })
    .returning();

  return Response.json(
    { data: { ...created, standard: created.taxonomyType, elementCount: 0 } },
    { status: 201 },
  );
});
