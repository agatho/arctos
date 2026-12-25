import {
  db,
  architectureElement,
  businessCapability,
  eamDataObject,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, sql, inArray } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { pgArray } from "../../_lib/pg-array";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// [ARCTOS-FULL-2026-08-31 / Wave 4b-4 · OP-179 (and the `page` case of
// OP-176)]
//
// The catalogue could not be paged. `offset` was computed and never
// applied: the three sub-queries each fetched `LIMIT pageSize` WITHOUT
// `OFFSET`, the response cut `items.slice(0, pageSize)` and returned
// `page`. Every page was the first one.
//
// Removing the dead calculation would have hidden the finding, plugging it
// in would have moved it: applying `offset` to three separate sub-queries
// pages THREE lists independently of one another, not the one list the
// caller sees. On top of that came the two follow-on defects that the
// register explicitly required to be cleared up as well:
//   * `total` was `items.length`, i.e. the size of the already truncated
//     set — so the page count in the UI was always 1;
//   * the facets were counted over exactly the same truncated set: the
//     counts next to the filters described the displayed page and not the
//     full inventory.
//
// That is why the list is now built in TWO steps:
//   1. an index (`catalog`) as a `UNION ALL` over the three sources —
//      only identifier, source rank, object type, status, type and name.
//      `ORDER BY … LIMIT … OFFSET` (the page), `count(*)` (`total`) and the
//      facets run on it. All three see the same, complete set.
//   2. the full records for the identifiers of THIS page, per source with
//      the previous column selection — so the shape of the entries stays
//      unchanged.
//
// New is a fixed order (`source_rank, name, id`). Without it, paging is
// not defined; `source_rank` keeps the previous grouping (architecture
// elements, then capabilities, then data objects).
//
// Carried over unchanged — and explicitly NOT silently repaired along the
// way, because it is a different finding: `search` still only applies to
// `architecture_element` and `eam_data_object`, `keyword` only to
// `architecture_element` (although `business_capability.keywords` exists
// and has a GIN index). See docs/UMSETZUNG-WELLE-4B-4.md §7.

/** Row shape of the index — named from the SELECT list below. */
type CatalogIndexRow = {
  id: string;
  source_rank: number;
  object_type: string;
};

/** Row shape of the facet/count query. */
type FacetRow = {
  field: string;
  value: string | null;
  count: number;
};

const IT_COMPONENT_TYPES = [
  "server",
  "network",
  "cloud_service",
  "database",
  "infrastructure_service",
];

/** Integer from a query parameter, with lower bound and default. */
function positiveInt(raw: string | null, fallback: number, max?: number) {
  const parsed = Number.parseInt(raw ?? "", 10);
  const value = Number.isFinite(parsed) && parsed >= 1 ? parsed : fallback;
  return max ? Math.min(value, max) : value;
}

// GET /api/v1/eam/catalog — Unified catalog with faceted filters
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "ciso",
    "process_owner",
    "auditor",
    "viewer",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("eam", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const search = url.searchParams.get("search");
  const objectTypes = url.searchParams.getAll("objectType");
  const keywords = url.searchParams.getAll("keyword");
  // Previously `parseInt(…)` without a check: `?page=abc` gave `NaN`, which
  // had no effect without `OFFSET`. With `OFFSET` it would have become a
  // database error — the lower bound is part of the repair.
  const page = positiveInt(url.searchParams.get("page"), 1);
  const pageSize = positiveInt(url.searchParams.get("pageSize"), 50, 200);
  const offset = (page - 1) * pageSize;

  const searchPattern = search ? `%${search}%` : null;

  // ── Step 1: the index ─────────────────────────────────────────────────
  const catalogCte = sql`
    WITH catalog AS (
      SELECT
        ae.id AS id,
        0 AS source_rank,
        CASE
          WHEN ae.type = 'application' THEN 'application'
          WHEN ae.type::text = ANY(${pgArray(IT_COMPONENT_TYPES, "text[]")}) THEN 'it_component'
          ELSE ae.type::text
        END AS object_type,
        ae.status::text AS status,
        ae.type::text AS type,
        ae.name AS name
      FROM architecture_element ae
      WHERE ae.org_id = ${ctx.orgId}
        -- [OP-393] A capability is listed once, as its business_capability
        -- row below; its element was listed a second time here.
        AND NOT EXISTS (
          SELECT 1 FROM business_capability bc0 WHERE bc0.element_id = ae.id
        )
        ${searchPattern ? sql`AND ae.name ILIKE ${searchPattern}` : sql``}
        ${keywords.length > 0 ? sql`AND ae.keywords @> ${pgArray(keywords, "text[]")}` : sql``}
      UNION ALL
      SELECT
        bc.id,
        1,
        'business_capability',
        NULL::text,
        NULL::text,
        ae2.name
      FROM business_capability bc
      LEFT JOIN architecture_element ae2 ON ae2.id = bc.element_id
      WHERE bc.org_id = ${ctx.orgId}
        -- [OP-393] Search and keywords did not apply to capabilities: every
        -- capability matched every search.
        ${searchPattern ? sql`AND ae2.name ILIKE ${searchPattern}` : sql``}
        ${keywords.length > 0 ? sql`AND bc.keywords @> ${pgArray(keywords, "text[]")}` : sql``}
      UNION ALL
      SELECT
        d.id,
        2,
        'data_object',
        NULL::text,
        NULL::text,
        d.name
      FROM eam_data_object d
      WHERE d.org_id = ${ctx.orgId}
        ${searchPattern ? sql`AND d.name ILIKE ${searchPattern}` : sql``}
        -- [OP-393] Data objects carry no keywords, so a keyword filter
        -- matches none of them (it matched all of them).
        ${keywords.length > 0 ? sql`AND false` : sql``}
    ),
    filtered AS (
      SELECT * FROM catalog
      ${
        objectTypes.length > 0
          ? sql`WHERE object_type = ANY(${pgArray(objectTypes, "text[]")})`
          : sql``
      }
    )
  `;

  const [indexResult, facetResult] = await Promise.all([
    db.execute(sql`
      ${catalogCte}
      SELECT id, source_rank, object_type
      FROM filtered
      ORDER BY source_rank, name NULLS LAST, id
      LIMIT ${pageSize} OFFSET ${offset}
    `),
    db.execute(sql`
      ${catalogCte}
      SELECT '_total' AS field, NULL::text AS value, count(*)::int AS count FROM filtered
      UNION ALL
      SELECT 'objectType', object_type, count(*)::int FROM filtered
        WHERE object_type IS NOT NULL AND object_type <> '' GROUP BY object_type
      UNION ALL
      SELECT 'status', status, count(*)::int FROM filtered
        WHERE status IS NOT NULL AND status <> '' GROUP BY status
      UNION ALL
      SELECT 'type', type, count(*)::int FROM filtered
        WHERE type IS NOT NULL AND type <> '' GROUP BY type
    `),
  ]);
  // The row shape is named from the SELECT list (the rule from
  // Wave 4b-3 §4): a verifiable assertion, not an inference.
  const indexRows = indexResult as unknown as CatalogIndexRow[];
  const facetRows = facetResult as unknown as FacetRow[];

  // ── Step 2: the full records of this page ─────────────────────────────
  const idsOfRank = (rank: number) =>
    indexRows.filter((r) => r.source_rank === rank).map((r) => r.id);
  const aeIds = idsOfRank(0);
  const bcIds = idsOfRank(1);
  const doIds = idsOfRank(2);

  const [aeRows, bcRows, doRows] = await Promise.all([
    aeIds.length === 0
      ? Promise.resolve([])
      : db
          .select({
            id: architectureElement.id,
            name: architectureElement.name,
            description: architectureElement.description,
            type: architectureElement.type,
            keywords: architectureElement.keywords,
            status: architectureElement.status,
            updatedAt: architectureElement.updatedAt,
            governanceStatus: architectureElement.governanceStatus,
          })
          .from(architectureElement)
          .where(
            and(
              eq(architectureElement.orgId, ctx.orgId),
              inArray(architectureElement.id, aeIds),
            ),
          ),
    bcIds.length === 0
      ? Promise.resolve([])
      : db
          .select({
            id: businessCapability.id,
            name: sql`(SELECT name FROM architecture_element WHERE id = ${businessCapability.elementId})`,
            keywords: businessCapability.keywords,
          })
          .from(businessCapability)
          .where(
            and(
              eq(businessCapability.orgId, ctx.orgId),
              inArray(businessCapability.id, bcIds),
            ),
          ),
    doIds.length === 0
      ? Promise.resolve([])
      : db
          .select()
          .from(eamDataObject)
          .where(
            and(
              eq(eamDataObject.orgId, ctx.orgId),
              inArray(eamDataObject.id, doIds),
            ),
          ),
  ]);

  // architecture_type has no "it_component" value of its own; only
  // "application" maps 1:1, the infrastructure variants are merged. The
  // same mapping is the CASE in the index above — it MUST match this
  // one, otherwise the index filters by a different object type than the
  // response reports.
  const objectTypeOf = (type: string) =>
    type === "application"
      ? "application"
      : IT_COMPONENT_TYPES.includes(type)
        ? "it_component"
        : type;

  const byId = new Map<string, Record<string, unknown>>();
  for (const el of aeRows) {
    byId.set(el.id, { ...el, objectType: objectTypeOf(el.type) });
  }
  for (const bc of bcRows) {
    byId.set(bc.id, { ...bc, objectType: "business_capability" });
  }
  for (const dobj of doRows) {
    byId.set(dobj.id, { ...dobj, objectType: "data_object" });
  }

  // The order of the response is that of the index, not that of the three
  // follow-up load queries.
  const items = indexRows
    .map((r) => byId.get(r.id))
    .filter((item): item is Record<string, unknown> => item !== undefined);

  // ── Facets and total, both over the full inventory ────────────────────
  const total = Number(facetRows.find((r) => r.field === "_total")?.count ?? 0);
  const facets = ["objectType", "status", "type"].map((field) => ({
    field,
    values: facetRows
      .filter((r) => r.field === field && r.value)
      .map((r) => ({ value: String(r.value), count: Number(r.count) }))
      // On a tie the value decides, so that the order is the same
      // between two calls.
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)),
  }));

  return Response.json({
    data: {
      items,
      total,
      page,
      pageSize,
      facets,
    },
  });
});
