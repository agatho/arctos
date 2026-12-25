import { db, esefFiling } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { ESEF_FILING_STATUSES, createEsefFilingSchema } from "@grc/shared";
import { withAuth, withAuditContext, paginate } from "@/lib/api";
import { parseQueryParams } from "@/lib/query-schema";
import { presentEsefFiling } from "@/lib/esef-filing";
import {
  conflict,
  readJsonBody,
  validationFailed,
} from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-474] ESEF filings — the annual financial report in inline XBRL, per
// fiscal year and filing type, from draft through validation to filing.

const listQuerySchema = z.object({
  status: z.enum(ESEF_FILING_STATUSES).optional(),
  fiscalYear: z.coerce.number().int().min(2000).max(2100).optional(),
});

// GET /api/v1/financial-reporting/esef-filings
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset, searchParams } = paginate(req);
  const q = parseQueryParams(listQuerySchema, searchParams);
  if (!q.ok)
    return Response.json(
      { error: q.message, details: q.details },
      { status: 422 },
    );

  const conditions = [eq(esefFiling.orgId, ctx.orgId)];
  if (q.data.status) conditions.push(eq(esefFiling.status, q.data.status));
  if (q.data.fiscalYear)
    conditions.push(eq(esefFiling.fiscalYear, q.data.fiscalYear));

  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: esefFiling.id,
        orgId: esefFiling.orgId,
        fiscalYear: esefFiling.fiscalYear,
        leiCode: esefFiling.leiCode,
        filingType: esefFiling.filingType,
        taxonomyVersion: esefFiling.taxonomyVersion,
        documentId: esefFiling.documentId,
        validationStatus: esefFiling.validationStatus,
        validationErrors: esefFiling.validationErrors,
        filedAt: esefFiling.filedAt,
        filedTo: esefFiling.filedTo,
        status: esefFiling.status,
        createdAt: esefFiling.createdAt,
        createdBy: esefFiling.createdBy,
      })
      .from(esefFiling)
      .where(and(...conditions))
      .orderBy(desc(esefFiling.fiscalYear), desc(esefFiling.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(esefFiling)
      .where(and(...conditions)),
  ]);

  return Response.json({
    data: rows.map(presentEsefFiling),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

// POST /api/v1/financial-reporting/esef-filings
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createEsefFilingSchema.safeParse(await readJsonBody(req));
  if (!body.success) return validationFailed(body.error);
  const d = body.data;

  // One filing per fiscal year and type (constraint esef_org_year_uq).
  const [duplicate] = await db
    .select({ id: esefFiling.id })
    .from(esefFiling)
    .where(
      and(
        eq(esefFiling.orgId, ctx.orgId),
        eq(esefFiling.fiscalYear, d.fiscalYear),
        eq(esefFiling.filingType, d.filingType),
      ),
    );
  if (duplicate) {
    return conflict(
      `A ${d.filingType} filing for fiscal year ${d.fiscalYear} already exists`,
    );
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(esefFiling)
      .values({
        orgId: ctx.orgId,
        fiscalYear: d.fiscalYear,
        filingType: d.filingType,
        leiCode: d.leiCode ?? null,
        taxonomyVersion: d.taxonomyVersion ?? null,
        documentId: d.documentId ?? null,
        xhtmlContent: d.xhtmlContent ?? null,
        validationStatus: "not_validated",
        validationErrors: [],
        status: "draft",
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });

  const { xhtmlContent: _omit, ...rest } = created;
  return Response.json({ data: presentEsefFiling(rest) }, { status: 201 });
});
