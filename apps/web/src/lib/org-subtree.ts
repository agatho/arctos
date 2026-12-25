// [OP-474] The entities of a consolidation group: an organisation and every
// organisation below it in the corporate hierarchy (`parent_org_id`). The
// read is breadth first over the Drizzle query builder; RLS on
// `organization` (0440) already limits it to the active org and its
// descendants, which is exactly the scope a group may consolidate.

import { db, organization } from "@grc/db";
import { and, eq, inArray, isNull } from "drizzle-orm";

interface OrgNode {
  id: string;
  name: string;
  parentOrgId: string | null;
}

/** Hierarchy depth after which the walk stops — guards against cycles. */
const MAX_DEPTH = 12;

export async function orgSubtree(rootId: string): Promise<OrgNode[]> {
  const [root] = await db
    .select({
      id: organization.id,
      name: organization.name,
      parentOrgId: organization.parentOrgId,
    })
    .from(organization)
    .where(and(eq(organization.id, rootId), isNull(organization.deletedAt)));
  if (!root) return [];

  const nodes: OrgNode[] = [root];
  const seen = new Set([root.id]);
  let frontier = [root.id];
  for (let depth = 0; depth < MAX_DEPTH && frontier.length > 0; depth++) {
    const children = await db
      .select({
        id: organization.id,
        name: organization.name,
        parentOrgId: organization.parentOrgId,
      })
      .from(organization)
      .where(
        and(
          inArray(organization.parentOrgId, frontier),
          isNull(organization.deletedAt),
        ),
      );
    frontier = [];
    for (const child of children) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      nodes.push(child);
      frontier.push(child.id);
    }
  }
  return nodes;
}
