import {
  db,
  architectureRuleViolation,
  architectureRule,
  architectureElement,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, desc } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/eam/violations — Current violations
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
  const status = url.searchParams.get("status");
  const severity = url.searchParams.get("severity");

  const violations = await db
    .select({
      violation: architectureRuleViolation,
      ruleName: architectureRule.name,
      ruleSeverity: architectureRule.severity,
      elementName: architectureElement.name,
    })
    .from(architectureRuleViolation)
    .innerJoin(
      architectureRule,
      eq(architectureRuleViolation.ruleId, architectureRule.id),
    )
    .innerJoin(
      architectureElement,
      eq(architectureRuleViolation.elementId, architectureElement.id),
    )
    .where(eq(architectureRuleViolation.orgId, ctx.orgId))
    .orderBy(desc(architectureRuleViolation.detectedAt));

  let filtered = violations;
  if (status) filtered = filtered.filter((v) => v.violation.status === status);
  if (severity) filtered = filtered.filter((v) => v.ruleSeverity === severity);

  return Response.json({ data: filtered });
});
