import { db, catalog } from "@grc/db";
import { eq, count, desc, ilike, or, and, arrayContains } from "drizzle-orm";
import { withAuth, paginate, paginatedResponse } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/catalogs — List ALL catalogs (not filtered by type)
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset, searchParams } = paginate(req);

  const conditions = [eq(catalog.isActive, true)];

  const search = searchParams.get("search");
  if (search) {
    const pattern = `%${search}%`;
    conditions.push(
      // [OP-527] the German name is searchable too
      or(
        ilike(catalog.name, pattern),
        ilike(catalog.nameDe, pattern),
        ilike(catalog.source, pattern),
      )!,
    );
  }

  const catalogType = searchParams.get("type");
  if (catalogType) {
    conditions.push(eq(catalog.catalogType, catalogType));
  }

  const source = searchParams.get("source");
  if (source) {
    conditions.push(eq(catalog.source, source));
  }

  const moduleKey = searchParams.get("module");
  if (moduleKey) {
    conditions.push(arrayContains(catalog.targetModules, [moduleKey]));
  }

  const where = and(...conditions);

  const [items, [{ value: total }]] = await Promise.all([
    db
      .select()
      .from(catalog)
      .where(where)
      .orderBy(desc(catalog.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(catalog).where(where),
  ]);

  return paginatedResponse(items, total, page, limit);
});
