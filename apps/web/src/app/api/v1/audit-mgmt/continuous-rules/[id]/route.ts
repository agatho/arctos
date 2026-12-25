import { db, continuousAuditRule } from "@grc/db";
import {
  updateContinuousAuditRuleSchema,
  validateApiCheckRule,
  validateBuiltinAuditRule,
  validateCustomAuditSql,
} from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// PATCH /api/v1/audit-mgmt/continuous-rules/:id
//
// [OP-362] Rules could be created and never changed or switched off. Same
// roles as creation. A changed custom SQL query passes the same validator the
// runner applies before executing it, so a rule cannot be edited into one
// that only ever records an error.
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = updateContinuousAuditRuleSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [existing] = await db
    .select()
    .from(continuousAuditRule)
    .where(
      and(
        eq(continuousAuditRule.id, id),
        eq(continuousAuditRule.orgId, ctx.orgId),
      ),
    );
  if (!existing) {
    return Response.json({ error: "Rule not found" }, { status: 404 });
  }

  const ruleType = body.data.ruleType ?? existing.ruleType;
  const dataSource = (body.data.dataSource ?? existing.dataSource) as Record<
    string,
    unknown
  >;
  if (
    ruleType === "custom_sql" &&
    (body.data.ruleType !== undefined || body.data.dataSource !== undefined)
  ) {
    const check = validateCustomAuditSql(dataSource?.query);
    if (!check.ok) {
      return Response.json(
        { error: check.reason ?? "Custom SQL rejected" },
        { status: 400 },
      );
    }
  }

  // [OP-403] Same rules as on creation.
  if (
    ruleType === "api_check" &&
    (body.data.ruleType !== undefined ||
      body.data.dataSource !== undefined ||
      body.data.condition !== undefined)
  ) {
    const reason = validateApiCheckRule(
      dataSource,
      (body.data.condition ?? existing.condition) as Record<string, unknown>,
    );
    if (reason) return Response.json({ error: reason }, { status: 422 });
  }
  if (
    ruleType === "builtin" &&
    (body.data.ruleType !== undefined ||
      body.data.dataSource !== undefined ||
      body.data.condition !== undefined)
  ) {
    const reason = validateBuiltinAuditRule(
      dataSource,
      (body.data.condition ?? existing.condition) as Record<string, unknown>,
    );
    if (reason) return Response.json({ error: reason }, { status: 422 });
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(continuousAuditRule)
      .set(body.data)
      .where(
        and(
          eq(continuousAuditRule.id, id),
          eq(continuousAuditRule.orgId, ctx.orgId),
        ),
      )
      .returning();
    return row;
  });

  return Response.json({ data: updated });
});
