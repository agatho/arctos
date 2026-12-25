// GET /api/v1/isms/assessments/[id]/soa-gate-check
//
// Sprint 1.2 gate check endpoint. Loads the current SoA stats for
// the assessment's org and returns gate G2 blockers + progress.
//
// Usage: the UI shows the user, BEFORE the transition 'planning -> in_progress',
// what is still missing. No state change.

import {
  db,
  assessmentRun,
  catalogEntry,
  orgActiveCatalog,
  soaEntry,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { validateGate2SoaCoverage, type SoaStats } from "@grc/shared";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ id: string }> };

export const GET = withErrorHandler(async function GET(
  _req: Request,
  { params }: RouteParams,
) {
  const { id } = await params;

  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, "GET");
  if (moduleCheck) return moduleCheck;

  // Assessment run exists + belongs to the org
  const [run] = await db
    .select()
    .from(assessmentRun)
    .where(and(eq(assessmentRun.id, id), eq(assessmentRun.orgId, ctx.orgId)));
  if (!run) {
    return Response.json(
      { error: "Assessment run not found" },
      { status: 404 },
    );
  }

  // Compute SoA stats: number of catalog_entries in active catalogues
  // + number with soa_entry + number of not_applicable without justification
  const activeCatalogs = await db
    .select({ catalogId: orgActiveCatalog.catalogId })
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

  const catalogIds = activeCatalogs.map((c) => c.catalogId);

  if (catalogIds.length === 0) {
    const stats: SoaStats = {
      totalCatalogEntries: 0,
      entriesWithSoa: 0,
      notApplicableWithoutJustification: 0,
    };
    return Response.json({
      data: {
        assessmentRunId: run.id,
        stats,
        blockers: validateGate2SoaCoverage(stats),
        hint: "Activate at least one framework under /catalogs first.",
      },
    });
  }

  // Total entries
  const [{ count: totalCount }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(catalogEntry)
    .where(
      and(
        inArray(catalogEntry.catalogId, catalogIds),
        eq(catalogEntry.status, "active"),
      ),
    );

  // Entries with SoA
  const [{ count: soaCount }] = await db
    .select({
      count: sql<number>`count(DISTINCT ${soaEntry.catalogEntryId})::int`,
    })
    .from(soaEntry)
    .innerJoin(catalogEntry, eq(catalogEntry.id, soaEntry.catalogEntryId))
    .where(
      and(
        eq(soaEntry.orgId, ctx.orgId),
        inArray(catalogEntry.catalogId, catalogIds),
        eq(catalogEntry.status, "active"),
      ),
    );

  // not_applicable without justification
  const [{ count: notApplicableBadCount }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(soaEntry)
    .innerJoin(catalogEntry, eq(catalogEntry.id, soaEntry.catalogEntryId))
    .where(
      and(
        eq(soaEntry.orgId, ctx.orgId),
        eq(soaEntry.applicability, "not_applicable"),
        inArray(catalogEntry.catalogId, catalogIds),
        sql`(${soaEntry.applicabilityJustification} IS NULL OR length(${soaEntry.applicabilityJustification}) < 50)`,
      ),
    );

  const stats: SoaStats = {
    totalCatalogEntries: totalCount ?? 0,
    entriesWithSoa: soaCount ?? 0,
    notApplicableWithoutJustification: notApplicableBadCount ?? 0,
  };

  const blockers = validateGate2SoaCoverage(stats);

  return Response.json({
    data: {
      assessmentRunId: run.id,
      stats,
      coverage:
        stats.totalCatalogEntries > 0
          ? Math.round((stats.entriesWithSoa / stats.totalCatalogEntries) * 100)
          : 0,
      blockers,
      passed: blockers.filter((b) => b.severity === "error").length === 0,
    },
  });
});
