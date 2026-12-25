// POST /api/v1/eam/applications/import — CSV import of the application
// portfolio.
//
// [OP-413] The EAM import page dropped its CSV card in OP-395 because no
// route existed. A row creates an architecture element (layer and type
// application) with its portfolio record, or updates both when the
// organisation already has an application of that name (case ignored).
// Columns and values: packages/shared/src/portfolio-csv.ts. With dryRun the
// file is only checked; otherwise it is imported in one transaction, and
// only when no row has an error.

import { applicationPortfolio, architectureElement, db } from "@grc/db";
import { mapPortfolioCsv, type PortfolioCsvRow } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq, sql } from "drizzle-orm";
import Papa from "papaparse";
import { z } from "zod";
import { withAuditContext, withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";

const MAX_ROWS = 2000;

const bodySchema = z.object({
  csv: z.string().min(1).max(2_000_000),
  dryRun: z.boolean().default(false),
});

const PORTFOLIO_FIELDS = [
  "vendorName",
  "version",
  "licenseType",
  "lifecycleStatus",
  "timeClassification",
  "businessValue",
  "technicalCondition",
  "annualCost",
  "userCount",
  "costCenter",
  "goLiveDate",
  "plannedEol",
] as const;

function portfolioValues(r: PortfolioCsvRow) {
  const out: Record<string, unknown> = {};
  for (const f of PORTFOLIO_FIELDS) {
    if (r[f] === undefined) continue;
    out[f] = f === "annualCost" ? String(r[f]) : r[f];
  }
  return out;
}

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("eam", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = bodySchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  // Delimiter is detected (comma or semicolon); a byte order mark is dropped.
  const BOM = String.fromCharCode(0xfeff);
  const csvText = body.data.csv.startsWith(BOM)
    ? body.data.csv.slice(1)
    : body.data.csv;
  const parsed = Papa.parse<string[]>(csvText, {
    skipEmptyLines: "greedy",
  });
  if (parsed.errors.length > 0 && parsed.data.length === 0) {
    return Response.json(
      { error: `CSV could not be read: ${parsed.errors[0]!.message}` },
      { status: 422 },
    );
  }
  const [header = [], ...rows] = parsed.data;
  if (rows.length > MAX_ROWS) {
    return Response.json(
      { error: `At most ${MAX_ROWS} rows per import` },
      { status: 422 },
    );
  }
  const mapped = mapPortfolioCsv(header, rows);

  const existing = await db
    .select({ id: architectureElement.id, name: architectureElement.name })
    .from(architectureElement)
    .where(
      and(
        eq(architectureElement.orgId, ctx.orgId),
        eq(architectureElement.type, "application"),
      ),
    );
  const byName = new Map(existing.map((e) => [e.name.toLowerCase(), e.id]));
  const toUpdate = mapped.rows.filter((r) => byName.has(r.name.toLowerCase()));
  const summary = {
    rows: mapped.rows.length + mapped.errors.length,
    create: mapped.rows.length - toUpdate.length,
    update: toUpdate.length,
    errors: mapped.errors,
    unknownColumns: mapped.unknownColumns,
  };

  if (body.data.dryRun) return Response.json({ data: summary });
  if (mapped.errors.length > 0) {
    return Response.json(
      { error: "The file has errors; nothing was imported", details: summary },
      { status: 422 },
    );
  }

  await withAuditContext(ctx, async (tx) => {
    for (const r of mapped.rows) {
      let elementId = byName.get(r.name.toLowerCase());
      const elementFields = {
        ...(r.description !== undefined && { description: r.description }),
        ...(r.department !== undefined && { department: r.department }),
        ...(r.criticality !== undefined && { criticality: r.criticality }),
      };
      if (elementId) {
        if (Object.keys(elementFields).length > 0) {
          await tx
            .update(architectureElement)
            .set({ ...elementFields, updatedAt: new Date() })
            .where(eq(architectureElement.id, elementId));
        }
      } else {
        const [created] = await tx
          .insert(architectureElement)
          .values({
            orgId: ctx.orgId,
            name: r.name,
            layer: "application",
            type: "application",
            createdBy: ctx.userId,
            ...elementFields,
          })
          .returning({ id: architectureElement.id });
        elementId = created!.id;
      }
      const values = portfolioValues(r);
      await tx
        .insert(applicationPortfolio)
        .values({ orgId: ctx.orgId, elementId, ...values })
        .onConflictDoUpdate({
          target: applicationPortfolio.elementId,
          set:
            Object.keys(values).length > 0
              ? values
              : {
                  lifecycleStatus: sql`${applicationPortfolio.lifecycleStatus}`,
                },
        });
    }
  });

  return Response.json({ data: { ...summary, errors: [] } }, { status: 201 });
});
