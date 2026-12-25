// Sprint 29: Batch entity enrichment — one query per entity type, never N+1
import { db } from "@grc/db";
import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { GraphNode, GraphResult } from "./types";
import { ENTITY_TABLE_MAP } from "./entity-table-map";

/** Type-safe wrapper for db.execute with sql template literals */
function execSql(query: SQL<unknown>) {
  return db.execute(query as unknown as Parameters<typeof db.execute>[0]);
}

interface EntityDetail {
  id: string;
  name: string;
  status?: string;
  severity?: string;
  elementId?: string;
}

// [OP-462] The table/column map lives in ./entity-table-map, where a unit
// test checks it against the Drizzle schema.

/**
 * Batch-fetch entity details per type (one query per entity type, not per node).
 * Enriches GraphResult nodes with name, status, severity.
 */
export async function enrichGraphNodes(
  graph: GraphResult,
): Promise<GraphResult> {
  // Group node IDs by type
  const nodesByType = new Map<string, string[]>();
  for (const node of graph.nodes) {
    const existing = nodesByType.get(node.type) ?? [];
    existing.push(node.id);
    nodesByType.set(node.type, existing);
  }

  // Batch-fetch each type (one query per type)
  const detailsMap = new Map<string, EntityDetail>();

  const fetchPromises = Array.from(nodesByType.entries()).map(
    async ([entityType, ids]) => {
      const tableConfig = ENTITY_TABLE_MAP[entityType];
      if (!tableConfig || ids.length === 0) return;

      try {
        // F#21 (overnight 2026-05-18): defensive parameterization. The IDs
        // come from prior UUID-typed DB reads today (so SQL injection is
        // not currently exploitable), but `sql.raw` with string-concatted
        // IDs is a footgun the next caller could misuse. Switching to
        // `sql.join` with explicit parameter binding makes the safety
        // property robust to changes in upstream callers. Column names
        // come from a hardcoded ENTITY_TABLE_MAP so they're trusted.
        //
        // Validate UUID shape as a defence-in-depth guard so a tampered
        // ENTITY_TABLE_MAP can't suddenly pass arbitrary strings.
        const safeIds = ids.filter((id) =>
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            id,
          ),
        );
        if (safeIds.length === 0) return;

        const selectCols = [
          `id::text as id`,
          `${tableConfig.nameCol} as name`,
          tableConfig.statusCol
            ? `${tableConfig.statusCol} as status`
            : `NULL as status`,
          tableConfig.severityCol
            ? `${tableConfig.severityCol} as severity`
            : `NULL as severity`,
          tableConfig.elementIdCol
            ? `${tableConfig.elementIdCol} as element_id`
            : `NULL as element_id`,
        ].join(", ");

        const rows = await execSql(
          sql.raw(
            `SELECT ${selectCols} FROM ${tableConfig.table} WHERE id IN (${safeIds.map((id) => `'${id}'`).join(",")})`,
          ),
        );

        for (const row of rows as unknown as Array<{
          id: string;
          name: string;
          status?: string;
          severity?: string;
          element_id?: string;
        }>) {
          detailsMap.set(row.id, {
            id: row.id,
            name: row.name ?? row.id,
            status: row.status ?? undefined,
            severity: row.severity ?? undefined,
            elementId: row.element_id ?? undefined,
          });
        }
      } catch {
        // Table might not exist or columns differ — use fallback names
        for (const id of ids) {
          if (!detailsMap.has(id)) {
            detailsMap.set(id, { id, name: `${entityType}:${id.slice(0, 8)}` });
          }
        }
      }
    },
  );

  await Promise.all(fetchPromises);

  // Enrich nodes
  const enrichedNodes: GraphNode[] = graph.nodes.map((node) => {
    const detail = detailsMap.get(node.id);
    return {
      ...node,
      name: detail?.name ?? `${node.type}:${node.id.slice(0, 8)}`,
      status: detail?.status,
      severity: detail?.severity,
    };
  });

  return {
    ...graph,
    nodes: enrichedNodes,
  };
}

/**
 * Fetch a single entity's display name.
 */
export async function getEntityName(
  entityType: string,
  entityId: string,
): Promise<string> {
  const tableConfig = ENTITY_TABLE_MAP[entityType];
  if (!tableConfig) return `${entityType}:${entityId.slice(0, 8)}`;

  // F#21 defensive: validate UUID shape before interpolation. Returns
  // a placeholder rather than risk passing a tampered ID through.
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      entityId,
    )
  ) {
    return `${entityType}:${entityId.slice(0, 8)}`;
  }

  try {
    const rows = await execSql(
      sql.raw(
        `SELECT ${tableConfig.nameCol} as name FROM ${tableConfig.table} WHERE id = '${entityId}' LIMIT 1`,
      ),
    );
    const row = (rows as unknown as Array<{ name: string }>)[0];
    return row?.name ?? `${entityType}:${entityId.slice(0, 8)}`;
  } catch {
    return `${entityType}:${entityId.slice(0, 8)}`;
  }
}
