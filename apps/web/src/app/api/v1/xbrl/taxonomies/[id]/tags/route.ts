import { db, xbrlTaxonomy, xbrlTag } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, inArray } from "drizzle-orm";
import { importXbrlTagsSchema } from "@grc/shared";
import { withAuth, requirePlatformAdmin } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
import {
  notFound,
  readJsonBody,
  validationFailed,
} from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-474] POST /api/v1/xbrl/taxonomies/:id/tags — imports up to 100 elements
// per call into a taxonomy (a full taxonomy is loaded in batches). Elements
// whose name already exists in the taxonomy are skipped, so a batch can be
// re-sent after a partial failure. Platform administrators only.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const platformCheck = await requirePlatformAdmin(ctx);
  if (platformCheck) return platformCheck;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const body = importXbrlTagsSchema.safeParse(await readJsonBody(req));
  if (!body.success) return validationFailed(body.error);

  const [taxonomy] = await db
    .select({ id: xbrlTaxonomy.id })
    .from(xbrlTaxonomy)
    .where(eq(xbrlTaxonomy.id, id));
  if (!taxonomy) return notFound("XBRL taxonomy");

  const names = [...new Set(body.data.tags.map((t) => t.elementName))];
  const existing = await db
    .select({ elementName: xbrlTag.elementName })
    .from(xbrlTag)
    .where(
      and(eq(xbrlTag.taxonomyId, id), inArray(xbrlTag.elementName, names)),
    );
  const known = new Set(existing.map((e) => e.elementName));

  const fresh = body.data.tags.filter((t) => {
    if (known.has(t.elementName)) return false;
    known.add(t.elementName);
    return true;
  });

  const inserted =
    fresh.length === 0
      ? []
      : await db
          .insert(xbrlTag)
          .values(fresh.map((t) => ({ ...t, taxonomyId: id })))
          .returning({ id: xbrlTag.id, elementName: xbrlTag.elementName });

  return Response.json(
    {
      data: {
        imported: inserted.length,
        skipped: body.data.tags.length - inserted.length,
        tags: inserted,
      },
    },
    { status: 201 },
  );
});
