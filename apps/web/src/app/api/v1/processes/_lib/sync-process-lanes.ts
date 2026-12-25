// sync-process-lanes.ts — writes the lanes and pools read from the BPMN XML
// to `process_lane` and sets `process_step.lane_step_id`.
//
// [ARCTOS-FULL-2026-08-31 · OP-002] The write path that did not exist before.
// The reasoning for why the assignment comes from the model and not from the
// geometry is in `bpmn-lanes.ts`.
//
// ── The one non-obvious decision ───────────────────────────────────────────
//
// **The import does not overwrite a lane's carrier.** Role, organisational
// unit, service provider, `is_external` and `third_country` are exactly the
// details that are **not** in the XML — they are set in the maintenance form
// (OP-001) and are the reason F5 can draw a trust boundary at all. An
// `INSERT … ON CONFLICT DO UPDATE` that also wrote them would, on every save
// of a version, delete the statement "this lane is operated by service
// provider X in a third country" — a compliance finding that nobody has
// revoked. Only `name`, `kind` and `sequence_order` are therefore updated:
// the three details that actually come from the XML.
//
// **For the same reason, a lane that has disappeared is only deleted if it
// carries no carrier.** `process_lane` has no `deleted_at` (0444), and a hard
// DELETE on a row with a service provider would be the same silent loss. Rows
// with a carrier stay and are reported back as `orphaned`; the maintenance
// form shows them as "no longer in the diagram" so that someone can decide.
// If the lane comes back under the same BPMN ID — the normal case after a
// round trip through a third-party tool — its carrier is still there.

import { sql, type SQL } from "drizzle-orm";
import { assignLaneMembership, parseBpmnLanes } from "./bpmn-lanes";

interface SqlExecutor {
  execute(query: SQL): Promise<unknown>;
}

export interface LaneSyncStats {
  /** Newly created `process_lane` rows. */
  lanesInserted: number;
  /** Existing rows whose name/kind/order was brought up to date. */
  lanesUpdated: number;
  /** Deleted rows (carrier-less only). */
  lanesDeleted: number;
  /** Rows no longer in the XML but which carry a carrier. */
  orphaned: number;
  /** Steps whose `lane_step_id` was set or changed. */
  stepsAssigned: number;
  /** Steps whose `lane_step_id` fell back to NULL. */
  stepsCleared: number;
  /**
   * BPMN IDs claimed by several lanes of the same depth.
   * A contradiction in the model; reported rather than swallowed.
   */
  ambiguous: string[];
}

function rowsOf<T>(result: unknown): T[] {
  const r = result as { rows?: T[] } | T[];
  return Array.isArray(r) ? r : (r.rows ?? []);
}

/**
 * Brings `process_lane` and `process_step.lane_step_id` into line with the
 * BPMN XML.
 *
 * Does not throw for a diagram without lanes — that is the normal case for a
 * simple process. Throws on unreadable XML; the callers treat that as
 * non-blocking (the version state has already been saved).
 */
export async function syncProcessLanes(args: {
  tx: SqlExecutor;
  processId: string;
  orgId: string;
  userId: string;
  bpmnXml: string;
  /** BPMN element ID → `process_step.id`, already loaded. */
  stepIdByBpmnElement: Map<string, string>;
}): Promise<LaneSyncStats> {
  const stats: LaneSyncStats = {
    lanesInserted: 0,
    lanesUpdated: 0,
    lanesDeleted: 0,
    orphaned: 0,
    stepsAssigned: 0,
    stepsCleared: 0,
    ambiguous: [],
  };

  const parsed = parseBpmnLanes(args.bpmnXml);
  const { laneByFlowNode, ambiguous } = assignLaneMembership(parsed);
  stats.ambiguous = ambiguous;

  // ── 1. Read existing rows ───────────────────────────────────────────────
  const existing = rowsOf<{
    id: string;
    bpmnElementId: string;
    hasCarrier: boolean;
  }>(
    await args.tx.execute(sql`
      SELECT id,
             bpmn_element_id AS "bpmnElementId",
             (org_unit_id IS NOT NULL
              OR custom_role_id IS NOT NULL
              OR vendor_id IS NOT NULL
              OR is_external
              OR third_country IS NOT NULL) AS "hasCarrier"
        FROM process_lane
       WHERE org_id = ${args.orgId} AND process_id = ${args.processId}`),
  );
  const idByElement = new Map(existing.map((r) => [r.bpmnElementId, r.id]));

  // ── 2. Insert, or bring name/kind/order up to date ──────────────────────
  for (const lane of parsed.lanes) {
    if (idByElement.has(lane.bpmnElementId)) {
      await args.tx.execute(sql`
        UPDATE process_lane
           SET name           = ${lane.name},
               kind           = ${lane.kind},
               sequence_order = ${lane.sequenceOrder},
               updated_at     = now(),
               updated_by     = ${args.userId}::uuid
         WHERE id = ${idByElement.get(lane.bpmnElementId)}::uuid`);
      stats.lanesUpdated++;
      continue;
    }
    const inserted = rowsOf<{ id: string }>(
      await args.tx.execute(sql`
        INSERT INTO process_lane
              (org_id, process_id, bpmn_element_id, name, kind,
               sequence_order, created_by, updated_by)
        VALUES (${args.orgId}::uuid, ${args.processId}::uuid,
                ${lane.bpmnElementId}, ${lane.name}, ${lane.kind},
                ${lane.sequenceOrder}, ${args.userId}::uuid, ${args.userId}::uuid)
        RETURNING id`),
    );
    if (inserted[0]) {
      idByElement.set(lane.bpmnElementId, inserted[0].id);
      stats.lanesInserted++;
    }
  }

  // ── 3. Nesting (parent_lane_id) in a second pass ────────────────────────
  //
  // Two passes, because a child lane may appear before its parent lane in the
  // document and the foreign key would otherwise point nowhere.
  for (const lane of parsed.lanes) {
    const selfId = idByElement.get(lane.bpmnElementId);
    if (!selfId) continue;
    const parentId = lane.parentBpmnElementId
      ? (idByElement.get(lane.parentBpmnElementId) ?? null)
      : null;
    await args.tx.execute(sql`
      UPDATE process_lane
         SET parent_lane_id = ${parentId}::uuid
       WHERE id = ${selfId}::uuid
         AND parent_lane_id IS DISTINCT FROM ${parentId}::uuid`);
  }

  // ── 4. Lanes that have disappeared ──────────────────────────────────────
  const stillPresent = new Set(parsed.lanes.map((l) => l.bpmnElementId));
  for (const row of existing) {
    if (stillPresent.has(row.bpmnElementId)) continue;
    if (row.hasCarrier) {
      stats.orphaned++;
      continue;
    }
    await args.tx.execute(sql`
      DELETE FROM process_lane
       WHERE id = ${row.id}::uuid AND org_id = ${args.orgId}::uuid`);
    stats.lanesDeleted++;
  }

  // ── 5. Assignment of the steps ──────────────────────────────────────────
  //
  // A step without a lane explicitly gets NULL back. Leaving the old
  // assignment in place would be worse than none: it looks like a statement
  // even though the model no longer supports it.
  for (const [elementId, stepId] of args.stepIdByBpmnElement) {
    const laneElement = laneByFlowNode.get(elementId);
    const laneId = laneElement ? (idByElement.get(laneElement) ?? null) : null;
    const result = await args.tx.execute(sql`
      UPDATE process_step
         SET lane_step_id = ${laneId}::uuid,
             updated_at   = now()
       WHERE id = ${stepId}::uuid
         AND org_id = ${args.orgId}::uuid
         AND lane_step_id IS DISTINCT FROM ${laneId}::uuid
      RETURNING id`);
    if (rowsOf<{ id: string }>(result).length === 0) continue;
    if (laneId) stats.stepsAssigned++;
    else stats.stepsCleared++;
  }

  return stats;
}

/**
 * The same synchronisation, but starting from the process's **currently
 * valid** version state.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-002] Needed for the third write path:
 * `promoteWorkingVersion()` (`@/lib/process-working-version`) promotes the
 * working copy to the approved version on approval or publication and
 * synchronises `process_step` in the process — but not the lanes, and that
 * file is owned by someone else. Instead of touching it, the two calling
 * routes (`status`, `approval-steps/[stepId]/decide`) call this function
 * immediately after the promotion. Without it, the lane table would show the
 * state *before* the working copy after every approval.
 *
 * Returns `null` if the process has no version state with XML.
 */
export async function syncLanesFromCurrentVersion(args: {
  tx: SqlExecutor;
  processId: string;
  orgId: string;
  userId: string;
}): Promise<LaneSyncStats | null> {
  const versions = rowsOf<{ bpmnXml: string | null }>(
    await args.tx.execute(sql`
      SELECT bpmn_xml AS "bpmnXml"
        FROM process_version
       WHERE process_id = ${args.processId}::uuid
         AND org_id = ${args.orgId}::uuid
         AND is_current
       ORDER BY version_number DESC
       LIMIT 1`),
  );
  const bpmnXml = versions[0]?.bpmnXml;
  if (!bpmnXml) return null;

  const steps = rowsOf<{ id: string; bpmnElementId: string }>(
    await args.tx.execute(sql`
      SELECT id, bpmn_element_id AS "bpmnElementId"
        FROM process_step
       WHERE process_id = ${args.processId}::uuid
         AND org_id = ${args.orgId}::uuid
         AND deleted_at IS NULL`),
  );

  return syncProcessLanes({
    tx: args.tx,
    processId: args.processId,
    orgId: args.orgId,
    userId: args.userId,
    bpmnXml,
    stepIdByBpmnElement: new Map(steps.map((s) => [s.bpmnElementId, s.id])),
  });
}
