// GET /api/v1/isms/soa/diff
//
// Sprint 1.2 SoA diff view. Compares the current SoA (= tenant level)
// against a snapshot at a specific point in time OR against a
// second assessment run.
//
// Mode A (time-based): ?since=<ISO date>
//   Returns all soa_entry that were created/updated SINCE <since>.
//
// Mode B (run-based): ?fromRunId=<uuid>&toRunId=<uuid>
//   [OP-396] Answered 501. Compares the control evaluations of two
//   assessment runs of the organisation (lib/soa-run-diff.ts).

import {
  db,
  soaEntry,
  catalogEntry,
  catalog,
  assessmentRun,
  assessmentControlEval,
  control,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, inArray, sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { z } from "zod";
import { parseQueryParams, uuidQueryParam } from "@/lib/query-schema";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { compareRunEvaluations } from "@/lib/soa-run-diff";
import { localizedText } from "@/lib/catalog-entry-text";

// #S04-09 (ARCTOS-FULL-2026-08-31): query parameters are now validated
// against a schema instead of being read as `string | null` and cast
// with `as <enum>`. An unknown filter value used to reach Postgres and
// surface as a 500 (`invalid input value for enum …`); it is a 422 now,
// and free-text search terms are length-bounded.
const soaDiffQuerySchema = z.object({
  // Previously handed to `new Date(...)` unvalidated.
  since: z.string().datetime({ offset: true }).optional(),
  fromRunId: uuidQueryParam,
  toRunId: uuidQueryParam,
  // [OP-492] Language of the catalog entry titles (German falls back to
  // English and vice versa). Both texts are returned as well.
  lang: z.enum(["de", "en"]).default("de"),
});

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, "GET");
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const q = parseQueryParams(soaDiffQuerySchema, url.searchParams);
  if (!q.ok)
    return Response.json(
      { error: q.message, details: q.details },
      { status: 422 },
    );
  const since = q.data.since ?? null;
  const fromRunId = q.data.fromRunId ?? null;
  const lang = q.data.lang;
  const toRunId = q.data.toRunId ?? null;

  if (fromRunId || toRunId) {
    if (!fromRunId || !toRunId) {
      return Response.json(
        { error: "Both fromRunId and toRunId are required" },
        { status: 422 },
      );
    }
    const runs = await db
      .select({
        id: assessmentRun.id,
        name: assessmentRun.name,
        status: assessmentRun.status,
        completedAt: assessmentRun.completedAt,
      })
      .from(assessmentRun)
      .where(
        and(
          eq(assessmentRun.orgId, ctx.orgId),
          inArray(assessmentRun.id, [fromRunId, toRunId]),
        ),
      );
    const fromRun = runs.find((r) => r.id === fromRunId);
    const toRun = runs.find((r) => r.id === toRunId);
    if (!fromRun || !toRun) {
      return Response.json(
        { error: "Assessment run not found" },
        { status: 404 },
      );
    }

    const evals = await db
      .select({
        runId: assessmentControlEval.assessmentRunId,
        controlId: assessmentControlEval.controlId,
        assetId: assessmentControlEval.assetId,
        result: assessmentControlEval.result,
        currentMaturity: assessmentControlEval.currentMaturity,
        assessedAt: assessmentControlEval.assessedAt,
      })
      .from(assessmentControlEval)
      .where(
        and(
          eq(assessmentControlEval.orgId, ctx.orgId),
          inArray(assessmentControlEval.assessmentRunId, [fromRunId, toRunId]),
        ),
      );
    const { summary, entries } = compareRunEvaluations(
      evals.filter((e) => e.runId === fromRunId),
      evals.filter((e) => e.runId === toRunId),
    );

    const controlIds = [...new Set(entries.map((e) => e.controlId))];
    const titles = new Map<string, string>();
    if (controlIds.length > 0) {
      const rows = await db
        .select({ id: control.id, title: control.title })
        .from(control)
        .where(
          and(eq(control.orgId, ctx.orgId), inArray(control.id, controlIds)),
        );
      for (const r of rows) titles.set(r.id, r.title);
    }

    return Response.json({
      data: {
        mode: "runs",
        fromRun,
        toRun,
        summary,
        entries: entries
          .map((e) => ({
            ...e,
            controlTitle: titles.get(e.controlId) ?? null,
          }))
          .sort(
            (a, b) =>
              (a.controlTitle ?? "").localeCompare(b.controlTitle ?? "") ||
              (a.assetId ?? "").localeCompare(b.assetId ?? ""),
          ),
      },
    });
  }

  if (!since) {
    return Response.json(
      {
        error: "Missing 'since' parameter",
        hint: "Format: ISO-8601 (z. B. 2026-01-01T00:00:00Z)",
      },
      { status: 400 },
    );
  }

  const sinceDate = new Date(since);
  if (isNaN(sinceDate.getTime())) {
    return Response.json({ error: "Invalid 'since' date" }, { status: 400 });
  }

  // All soa_entry with created_at OR updated_at >= since
  const changedSoaEntries = await db
    .select({
      id: soaEntry.id,
      catalogEntryId: soaEntry.catalogEntryId,
      catalogEntryCode: catalogEntry.code,
      catalogEntryName: catalogEntry.name,
      catalogEntryNameDe: catalogEntry.nameDe,
      catalogId: catalogEntry.catalogId,
      catalogName: catalog.name,
      catalogNameDe: catalog.nameDe,
      applicability: soaEntry.applicability,
      applicabilityJustification: soaEntry.applicabilityJustification,
      implementation: soaEntry.implementation,
      implementationNotes: soaEntry.implementationNotes,
      responsibleId: soaEntry.responsibleId,
      createdAt: soaEntry.createdAt,
      updatedAt: soaEntry.updatedAt,
      wasCreated: sql<boolean>`${soaEntry.createdAt} >= ${sinceDate.toISOString()}`,
    })
    .from(soaEntry)
    .innerJoin(catalogEntry, eq(catalogEntry.id, soaEntry.catalogEntryId))
    .innerJoin(catalog, eq(catalog.id, catalogEntry.catalogId))
    .where(
      and(
        eq(soaEntry.orgId, ctx.orgId),
        sql`(${soaEntry.createdAt} >= ${sinceDate.toISOString()} OR ${soaEntry.updatedAt} >= ${sinceDate.toISOString()})`,
      ),
    )
    .orderBy(catalog.name, catalogEntry.code);

  // Split into created vs modified
  const created = changedSoaEntries.filter((e) => e.wasCreated);
  const modified = changedSoaEntries.filter((e) => !e.wasCreated);

  // Aggregate by applicability
  const applicabilityDistribution = changedSoaEntries.reduce(
    (acc, e) => {
      acc[e.applicability] = (acc[e.applicability] ?? 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );

  const implementationDistribution = changedSoaEntries.reduce(
    (acc, e) => {
      acc[e.implementation] = (acc[e.implementation] ?? 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );

  return Response.json({
    data: {
      since: sinceDate.toISOString(),
      totalChanged: changedSoaEntries.length,
      created: created.length,
      modified: modified.length,
      applicabilityDistribution,
      implementationDistribution,
      entries: {
        created: created.map((e) => ({
          id: e.id,
          // [OP-527] the framework name in the requested language
          catalog: localizedText(lang, e.catalogNameDe, e.catalogName),
          code: e.catalogEntryCode,
          name: localizedText(lang, e.catalogEntryNameDe, e.catalogEntryName),
          nameDe: e.catalogEntryNameDe,
          nameEn: e.catalogEntryName,
          applicability: e.applicability,
          implementation: e.implementation,
          createdAt: e.createdAt,
        })),
        modified: modified.map((e) => ({
          id: e.id,
          // [OP-527] the framework name in the requested language
          catalog: localizedText(lang, e.catalogNameDe, e.catalogName),
          code: e.catalogEntryCode,
          name: localizedText(lang, e.catalogEntryNameDe, e.catalogEntryName),
          nameDe: e.catalogEntryNameDe,
          nameEn: e.catalogEntryName,
          applicability: e.applicability,
          implementation: e.implementation,
          updatedAt: e.updatedAt,
        })),
      },
    },
  });
});
