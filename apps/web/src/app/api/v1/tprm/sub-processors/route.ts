import { db, vendor, vendorSubProcessor } from "@grc/db";
import {
  ADEQUACY_COUNTRIES,
  createSubProcessorSchema,
  EU_EEA_COUNTRIES,
} from "@grc/shared";
import { requireModule } from "@grc/auth";
import { eq, and, desc, count } from "drizzle-orm";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
} from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import {
  TPRM_WRITE_ROLES,
  vendorInOrg,
  vendorNotFound,
} from "@/lib/tprm-vendor";

// GET /api/v1/tprm/sub-processors?vendorId=...
export const GET = withErrorHandler(async function GET(req: Request) {
  // [OP-377] vendor_manager owns TPRM (role matrix) and was refused.
  const ctx = await withAuth(...TPRM_WRITE_ROLES, "dpo", "ciso", "auditor");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const vendorId = url.searchParams.get("vendorId");
  const { page, limit, offset } = paginate(url.searchParams);
  const conditions = [eq(vendorSubProcessor.orgId, ctx.orgId)];
  if (vendorId) conditions.push(eq(vendorSubProcessor.vendorId, vendorId));

  // [OP-377] With the vendor's name, so an overview across vendors can be
  // shown; the total was the page length.
  const where = and(...conditions);
  const [found, [{ total }]] = await Promise.all([
    db
      .select({ subProcessor: vendorSubProcessor, vendorName: vendor.name })
      .from(vendorSubProcessor)
      .innerJoin(vendor, eq(vendor.id, vendorSubProcessor.vendorId))
      .where(where)
      .orderBy(desc(vendorSubProcessor.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(vendorSubProcessor).where(where),
  ]);
  const rows = found.map((r) => ({
    ...r.subProcessor,
    vendorName: r.vendorName,
  }));
  return paginatedResponse(rows, total, page, limit);
});
// POST /api/v1/tprm/sub-processors?vendorId=...
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(...TPRM_WRITE_ROLES, "dpo");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const vendorId = url.searchParams.get("vendorId");
  if (!vendorId)
    return Response.json({ error: "vendorId required" }, { status: 400 });

  const body = createSubProcessorSchema.safeParse(await req.json());
  if (!body.success)
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );

  // [ARCTOS-FULL-2026-08-31 · Wave 8b/8c · OP-201] There used to be TWO
  // inline copies of the country lists here. The adequacy list was the
  // third version in the repository — and the only one missing the **USA**
  // (EU-US Data Privacy Framework, Art. 45 decision of July 2023).
  //
  // Effect: for a sub-processor with `hostingCountry: "US"` this route
  // reported `isAdequateCountry: false` and thereby demanded a transfer
  // impact assessment, while `packages/shared` treats the same case as
  // adequate. Two answers to the same legal question in the same product.
  //
  // Both lists now come from `@grc/shared` — the same place from which
  // this file already obtains its schema.
  if (!(await vendorInOrg(ctx.orgId, vendorId))) return vendorNotFound();

  const country = body.data.hostingCountry?.toUpperCase();
  const isEu = country ? EU_EEA_COUNTRIES.has(country) : false;
  const isAdequateCountry = country
    ? ADEQUACY_COUNTRIES.has(country) || isEu
    : false;
  const requiresTia = country ? !isEu && !isAdequateCountry : false;

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(vendorSubProcessor)
      .values({
        orgId: ctx.orgId,
        vendorId,
        name: body.data.name,
        serviceDescription: body.data.serviceDescription,
        dataCategories: body.data.dataCategories,
        hostingCountry: body.data.hostingCountry,
        isEu,
        isAdequateCountry,
        requiresTia,
        dateAdded: body.data.dateAdded,
      })
      .returning();
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
