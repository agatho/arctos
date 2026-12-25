import { toRows, firstRow } from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  withAuth,
  withAuditContext,
  withReadContext,
  paginate,
} from "@/lib/api";
import { sql } from "drizzle-orm";
import { createAiProviderQmsSchema } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { rejectForeignAiSystem } from "@/lib/ai-act-system";

/**
 * `COUNT(*)` is `bigint` in Postgres; the driver returns it as a
 * string. [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-076]
 */
type CountRow = { count: string | number };

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "dpo",
    "auditor",
    "viewer",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { limit, offset, searchParams } = paginate(req);
  const aiSystemId = searchParams.get("ai_system_id");

  // [OP-538] The column is accuracy_robustness_procedure (Art. 15).
  // [OP-540] The list names the system (code and name) instead of its id.
  let query = sql`SELECT q.*, q.accuracy_robustness_procedure AS accuracy_procedure,
    sys.system_code AS ai_system_code, sys.name AS ai_system_name
    FROM ai_provider_qms q
    LEFT JOIN ai_system sys ON sys.id = q.ai_system_id AND sys.org_id = q.org_id
    WHERE q.org_id = ${ctx.orgId}`;
  let countQuery = sql`SELECT count(*)::int AS count FROM ai_provider_qms WHERE org_id = ${ctx.orgId}`;

  if (aiSystemId) {
    query = sql`${query} AND q.ai_system_id = ${aiSystemId}`;
    countQuery = sql`${countQuery} AND ai_system_id = ${aiSystemId}`;
  }

  query = sql`${query} ORDER BY q.created_at DESC LIMIT ${limit} OFFSET ${offset}`;

  const result = await withReadContext(ctx, async (tx) => {
    const [r, c] = await Promise.all([
      tx.execute(query),
      tx.execute(countQuery),
    ]);
    // postgres-js tx.execute returns the row array directly; normalise either shape.
    const rows = toRows(r);
    const countArr = toRows(c) as unknown as CountRow[];
    const count = Number(countArr[0]?.count ?? 0);
    return { rows, count };
  });
  return Response.json({
    data: result.rows,
    pagination: {
      page: Math.floor(offset / limit) + 1,
      limit,
      total: result.count,
    },
  });
});
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager", "dpo");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const parsed = createAiProviderQmsSchema.safeParse(await req.json());
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 },
    );
  }
  const {
    ai_system_id,
    risk_management_procedure,
    data_governance_procedure,
    technical_documentation_procedure,
    record_keeping_procedure,
    transparency_procedure,
    human_oversight_procedure,
    accuracy_procedure,
    cybersecurity_procedure,
    conformity_procedure,
    post_market_procedure,
    overall_maturity,
    next_audit_date,
  } = parsed.data;

  // [OP-538] The INSERT named columns the table does not have
  // (accuracy_procedure, conformity_procedure, post_market_procedure,
  // assessed_by, created_by), so every call failed with 42703. Accuracy is
  // accuracy_robustness_procedure (Art. 15); the conformity assessment
  // (Art. 43) and post-market monitoring (Art. 72) procedures get their own
  // columns in migration 0541. Who recorded it is in the audit log.
  // [OP-540] The system must be one of this organisation's (404 otherwise).
  const foreignSystem = await rejectForeignAiSystem(ctx.orgId, ai_system_id);
  if (foreignSystem) return foreignSystem;

  const result = await withAuditContext(ctx, async (tx) => {
    const res = await tx.execute(sql`
      INSERT INTO ai_provider_qms (org_id, ai_system_id, risk_management_procedure, data_governance_procedure, technical_documentation_procedure, record_keeping_procedure, transparency_procedure, human_oversight_procedure, accuracy_robustness_procedure, cybersecurity_procedure, conformity_procedure, post_market_procedure, overall_maturity, next_audit_date)
      VALUES (${ctx.orgId}, ${ai_system_id}, ${risk_management_procedure ?? false}, ${data_governance_procedure ?? false}, ${technical_documentation_procedure ?? false}, ${record_keeping_procedure ?? false}, ${transparency_procedure ?? false}, ${human_oversight_procedure ?? false}, ${accuracy_procedure ?? false}, ${cybersecurity_procedure ?? false}, ${conformity_procedure ?? false}, ${post_market_procedure ?? false}, ${overall_maturity ?? 0}, ${next_audit_date ?? null})
      RETURNING *, accuracy_robustness_procedure AS accuracy_procedure
    `);
    return firstRow(res);
  });
  return Response.json({ data: result }, { status: 201 });
});
