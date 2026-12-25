// POST /api/v1/isms/assessments/[id]/initialize-soa
//
// Sprint 1.2: Populates the SoA from selected frameworks. Extends
// /api/v1/isms/soa/populate (which only serves ISO 27001 Annex A) with
// multi-framework support + assessment-run linkage.
//
// Request:
//   - assessment_run_id from the URL path
//   - Optional body: { catalogIds?: uuid[], frameworkCodes?: string[] }
//     If empty: all active control/risk/reference catalogues of the org
//   - If frameworkCodes: filter via catalog.source match
//
// Behaviour:
//   - Iterates over all matching catalogues
//   - Per catalog_entry (status='active'): UPSERT into soa_entry
//   - Existing soa_entry values are NOT overwritten (only new ones created)
//   - For new ones: default applicability='applicable', implementation='not_implemented'
//
// Gate context:
//   - After execution, gate G2 should be checkable: all Annex A items
//     have a soa_entry.
//
// Return: { created, skipped, catalogs: [...], framework_coverage: {...} }

import {
  db,
  catalog,
  catalogEntry,
  orgActiveCatalog,
  soaEntry,
  assessmentRun,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, inArray, or } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { z } from "zod";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  catalogIds: z.array(z.string().guid()).optional(),
  frameworkCodes: z.array(z.string().max(100)).optional(),
  defaultApplicability: z
    .enum(["applicable", "not_applicable", "partially_applicable"])
    .default("applicable"),
});

export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const { id: assessmentRunId } = await params;

  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  // Tolerate an optional / empty body
  let bodyData: z.infer<typeof bodySchema>;
  try {
    const raw = await req.text();
    if (raw && raw.trim().length > 0) {
      const parsed = bodySchema.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        return Response.json(
          { error: "Validation failed", details: parsed.error.flatten() },
          { status: 422 },
        );
      }
      bodyData = parsed.data;
    } else {
      const parsed = bodySchema.safeParse({});
      if (!parsed.success) {
        return Response.json(
          { error: "Internal schema error" },
          { status: 500 },
        );
      }
      bodyData = parsed.data;
    }
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // Validate the assessment run (exists + belongs to the org)
  const [run] = await db
    .select()
    .from(assessmentRun)
    .where(
      and(
        eq(assessmentRun.id, assessmentRunId),
        eq(assessmentRun.orgId, ctx.orgId),
      ),
    );
  if (!run) {
    return Response.json(
      { error: "Assessment run not found" },
      { status: 404 },
    );
  }

  // Determine the catalogues
  const { catalogIds, frameworkCodes, defaultApplicability } = bodyData;

  // Start: all active catalogues of the org (catalogType IN control,reference)
  const activeCatalogQuery = db
    .select({
      catalogId: orgActiveCatalog.catalogId,
      catalogType: orgActiveCatalog.catalogType,
    })
    .from(orgActiveCatalog)
    .where(
      and(
        eq(orgActiveCatalog.orgId, ctx.orgId),
        or(
          eq(orgActiveCatalog.catalogType, "control"),
          eq(orgActiveCatalog.catalogType, "reference"),
        ),
      ),
    );
  const activeCatalogs = await activeCatalogQuery;

  if (activeCatalogs.length === 0) {
    return Response.json(
      {
        error: "No active control or reference catalogs for this organization",
        detailCode: "catalog_not_active",
        hint: "Activate a framework first via /api/v1/catalogs/activate",
      },
      { status: 400 },
    );
  }

  // Apply further filters
  let targetCatalogIds = activeCatalogs.map((c) => c.catalogId);

  if (catalogIds && catalogIds.length > 0) {
    const activeSet = new Set(targetCatalogIds);
    targetCatalogIds = catalogIds.filter((id) => activeSet.has(id));
    if (targetCatalogIds.length === 0) {
      return Response.json(
        {
          error: "None of the requested catalogs are active on this org",
          detailCode: "catalog_not_active",
        },
        { status: 400 },
      );
    }
  }

  if (frameworkCodes && frameworkCodes.length > 0) {
    // Fetch catalogue sources for matching
    const catalogMeta = await db
      .select({ id: catalog.id, source: catalog.source })
      .from(catalog)
      .where(inArray(catalog.id, targetCatalogIds));
    const matchedIds = catalogMeta
      .filter((c) => {
        if (!c.source) return false;
        return frameworkCodes.some((code) =>
          c
            .source!.toLowerCase()
            .includes(code.toLowerCase().replace(/[_-]/g, "")),
        );
      })
      .map((c) => c.id);
    targetCatalogIds = matchedIds;
  }

  if (targetCatalogIds.length === 0) {
    return Response.json(
      {
        error: "No catalogs matched the filter criteria",
        detailCode: "catalog_not_active",
        hint: "Pruefe frameworkCodes (z. B. 'iso27001', 'nist_csf')",
      },
      { status: 400 },
    );
  }

  // For the response: load catalogue metadata
  const catalogMeta = await db
    .select({
      id: catalog.id,
      name: catalog.name,
      // [OP-527] German name for the German UI
      nameDe: catalog.nameDe,
      source: catalog.source,

      version: catalog.version,
    })
    .from(catalog)
    .where(inArray(catalog.id, targetCatalogIds));

  // Load all active catalog_entries
  const entries = await db
    .select({
      id: catalogEntry.id,
      catalogId: catalogEntry.catalogId,
      code: catalogEntry.code,
    })
    .from(catalogEntry)
    .where(
      and(
        inArray(catalogEntry.catalogId, targetCatalogIds),
        eq(catalogEntry.status, "active"),
      ),
    );

  // Load existing SoA entries (dedup)
  const existingSoa = await db
    .select({ catalogEntryId: soaEntry.catalogEntryId })
    .from(soaEntry)
    .where(
      and(
        eq(soaEntry.orgId, ctx.orgId),
        inArray(
          soaEntry.catalogEntryId,
          entries.map((e) => e.id),
        ),
      ),
    );
  const existingIds = new Set(existingSoa.map((s) => s.catalogEntryId));

  // Bulk insert for the missing ones
  const toInsert = entries.filter((e) => !existingIds.has(e.id));

  let created = 0;
  if (toInsert.length > 0) {
    await withAuditContext(ctx, async (tx) => {
      // Batching: avoid the pg parameter limit on large inserts.
      // We split into chunks of 100.
      const CHUNK = 100;
      for (let i = 0; i < toInsert.length; i += CHUNK) {
        const chunk = toInsert.slice(i, i + CHUNK);
        await tx.insert(soaEntry).values(
          chunk.map((e) => ({
            orgId: ctx.orgId,
            catalogEntryId: e.id,
            applicability: defaultApplicability,
            implementation: "not_implemented" as const,
          })),
        );
        created += chunk.length;
      }
    });
  }

  // Compute coverage statistics per framework
  const coverageByFramework: Record<
    string,
    { total: number; withSoa: number }
  > = {};
  for (const meta of catalogMeta) {
    const key = meta.source ?? meta.name;
    const entriesInCat = entries.filter((e) => e.catalogId === meta.id);
    coverageByFramework[key] = {
      total: entriesInCat.length,
      withSoa: entriesInCat.length, // all now have an SoA entry
    };
  }

  return Response.json({
    data: {
      assessmentRunId: run.id,
      totalEntries: entries.length,
      created,
      skipped: entries.length - toInsert.length,
      catalogs: catalogMeta,
      frameworkCoverage: coverageByFramework,
    },
  });
});
