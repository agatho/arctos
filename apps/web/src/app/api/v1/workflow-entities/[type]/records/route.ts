import { db, listWorkflowEntityRecords } from "@grc/db";
import { requireModule } from "@grc/auth";
import { WORKFLOW_ENTITIES, workflowEntityTypeSchema } from "@grc/shared";
import { z } from "zod";
import { withAuth, searchParamsToObject } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] GET /api/v1/workflow-entities/:type/records?q= — live records of
// one entity type for the pickers (id + name, at most 50). A type whose
// module is switched off for the organisation answers 404 like the module's
// own routes.

const querySchema = z.object({
  q: z.string().trim().min(1).max(200).optional(),
});

export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ type: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const type = workflowEntityTypeSchema.parse((await params).type);
  const moduleKey = WORKFLOW_ENTITIES[type].module;
  if (moduleKey) {
    const blocked = await requireModule(moduleKey, ctx.orgId, req.method);
    if (blocked) return blocked;
  }
  const { q } = querySchema.parse(
    searchParamsToObject(new URL(req.url).searchParams),
  );

  const records = await listWorkflowEntityRecords(
    db,
    ctx.orgId,
    type,
    q ?? null,
    50,
  );
  return Response.json({ data: records });
});
