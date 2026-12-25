import { WORKFLOW_ENTITIES, WORKFLOW_ENTITY_TYPES } from "@grc/shared";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] GET /api/v1/workflow-entities — the entity types and fields the
// administration workflows can point at (approvals, review cycles, content
// requests, data links, data-quality and reminder rules). The pickers of
// those pages are built from this list, so they offer exactly what the
// routes accept.
export const GET = withErrorHandler(async function GET() {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  return Response.json({
    data: WORKFLOW_ENTITY_TYPES.map((type) => {
      const def = WORKFLOW_ENTITIES[type];
      return {
        type,
        module: def.module,
        hasOwner: def.ownerColumn !== null,
        fields: Object.entries(def.fields).map(([name, kind]) => ({
          name,
          kind,
        })),
      };
    }),
  });
});
