// [OP-404] What a template pack contains.
//
// template_pack carried an item_count per pack (ISO 27001: 93, NIS2: 45, …)
// but template_pack_item held no row at all, so applying a pack created an
// import job that the worker could only fail. The counts match the seeded
// framework catalogs: a pack's content is the requirement level of its
// catalog. Packs without a catalog (MaRisk, IDW PS 340) have no content.

import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

/** template_pack.framework_key -> catalog id (fixed ids of the catalog seeds). */
const PACK_CATALOG: Record<string, string> = {
  iso27001: "c0000000-0000-0000-0000-270010000006",
  nis2: "c0000000-0000-0000-0000-415200000002",
  dora: "c0000000-0000-0000-0000-d02a00000004",
  gdpr: "c0000000-0000-0000-0000-9d9200000001",
  bsi: "c0000000-0000-0000-0000-b51900000005",
  tisax: "c0000000-0000-0000-0000-715a00000008",
  soc2: "c0000000-0000-0000-0000-50c200000000",
  csrd: "c0000000-0000-0000-0000-e525c52d0000",
};

function templatePackCatalogId(
  frameworkKey: string | null | undefined,
): string | null {
  return (frameworkKey && PACK_CATALOG[frameworkKey]) || null;
}

interface PackEntry {
  id: string;
  code: string | null;
  name: string;
  description: string | null;
}

/**
 * The requirement-level entries of the pack's catalog (the leaves of its
 * outline). Empty when the pack has no catalog or the catalog is not seeded.
 */
export async function templatePackEntries(
  database: Pick<PostgresJsDatabase, "execute">,
  frameworkKey: string | null | undefined,
): Promise<PackEntry[]> {
  const catalogId = templatePackCatalogId(frameworkKey);
  if (!catalogId) return [];
  // The catalogs carry no parent links; their entries form an outline in
  // sort order (A.5, A.5.1, A.5.2, A.6, ...). An entry has children exactly
  // when the next entry lies deeper, so a requirement is an entry whose
  // successor is not deeper. (ISO 27001 Annex A: 93, DORA: 38, as the packs
  // announced.)
  return (await database.execute(sql`
    SELECT id, code, name, description
      FROM (
        SELECT id, code, name, description, level, sort_order,
               lead(level) OVER (ORDER BY sort_order, code) AS next_level
          FROM catalog_entry
         WHERE catalog_id = ${catalogId} AND coalesce(status, 'active') = 'active'
      ) e
     WHERE e.next_level IS NULL OR e.next_level <= e.level
     ORDER BY e.sort_order, e.code
  `)) as unknown as PackEntry[];
}
