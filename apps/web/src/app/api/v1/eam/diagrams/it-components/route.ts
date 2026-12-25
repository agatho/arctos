import { db, architectureElement, architectureRelationship } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, asc } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/eam/diagrams/it-components — IT component hierarchy data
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

  const components = await db
    .select()
    .from(architectureElement)
    .where(
      and(
        eq(architectureElement.orgId, ctx.orgId),
        eq(architectureElement.layer, "technology"),
      ),
    )
    .orderBy(asc(architectureElement.name));

  const relationships = await db
    .select()
    .from(architectureRelationship)
    .where(
      and(
        eq(architectureRelationship.orgId, ctx.orgId),
        eq(architectureRelationship.relationshipType, "composes"),
      ),
    );

  // [OP-392] "composes" relationships are created freely through the
  // relationships API. A cycle (A composes B composes A) recursed until the
  // stack overflowed (500), and its members were nobody's root, so they
  // vanished from the diagram. A relationship to an element outside the
  // technology layer showed up as a child named "Unknown". Only technology
  // elements are nodes now; a node already on the current path is shown once
  // more, marked as a cycle, without children; whatever is left unvisited
  // after the roots (members of a cycle) becomes a root of its own.
  const byId = new Map(components.map((c) => [c.id, c]));
  const childMap = new Map<string, string[]>();
  const childIds = new Set<string>();
  for (const rel of relationships) {
    if (!byId.has(rel.sourceId) || !byId.has(rel.targetId)) continue;
    const children = childMap.get(rel.targetId) ?? [];
    children.push(rel.sourceId);
    childMap.set(rel.targetId, children);
    childIds.add(rel.sourceId);
  }

  const visited = new Set<string>();
  function buildTree(id: string, path: Set<string>): Record<string, unknown> {
    const node = byId.get(id)!;
    if (path.has(id)) {
      return {
        id,
        name: node.name,
        type: node.type,
        cycle: true,
        children: [],
      };
    }
    visited.add(id);
    const next = new Set(path).add(id);
    return {
      id,
      name: node.name,
      type: node.type,
      children: (childMap.get(id) ?? []).map((cid) => buildTree(cid, next)),
    };
  }

  const trees = components
    .filter((c) => !childIds.has(c.id))
    .map((c) => buildTree(c.id, new Set()));
  for (const c of components) {
    if (!visited.has(c.id)) trees.push(buildTree(c.id, new Set()));
  }

  return Response.json({ data: trees });
});
