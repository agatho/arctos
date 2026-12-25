import { toRows, firstRow } from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  withAuth,
  withAuditContext,
  withReadContext,
  paginate,
} from "@/lib/api";
import { sql } from "drizzle-orm";
import { createAiPenaltySchema } from "@grc/shared";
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
  const penaltyType = searchParams.get("penalty_type");
  const status = searchParams.get("status");

  // [OP-538] The column is authority_name; the API and the page call it
  // `authority`.
  let query = sql`SELECT *, authority_name AS authority FROM ai_penalty WHERE org_id = ${ctx.orgId}`;
  let countQuery = sql`SELECT count(*)::int AS count FROM ai_penalty WHERE org_id = ${ctx.orgId}`;

  if (penaltyType) {
    query = sql`${query} AND penalty_type = ${penaltyType}`;
    countQuery = sql`${countQuery} AND penalty_type = ${penaltyType}`;
  }
  if (status) {
    query = sql`${query} AND status = ${status}`;
    countQuery = sql`${countQuery} AND status = ${status}`;
  }

  query = sql`${query} ORDER BY created_at DESC LIMIT ${limit} OFFSET ${offset}`;

  const result = await withReadContext(ctx, async (tx) => {
    const [r, c] = await Promise.all([
      tx.execute(query),
      tx.execute(countQuery),
    ]);
    const rows = toRows(r);
    const countArr = toRows(c) as unknown as CountRow[];
    return { rows, count: Number(countArr[0]?.count ?? 0) };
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

  const parsed = createAiPenaltySchema.safeParse(await req.json());
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 },
    );
  }
  const {
    authority,
    penalty_type,
    fine_amount,
    fine_currency,
    article_reference,
    description,
    ai_system_id,
    appeal_status,
  } = parsed.data;

  // [OP-538] The INSERT below named columns the table does not have, so every
  // call failed with 42703 (found by the INSERT/UPDATE check of
  // scripts/audit-sql-columns.mjs). The authority is
  // authority_name; the creator is in the audit log, the table has no
  // created_by. imposed_at defaults to the current date.
  // [OP-540] The system must be one of this organisation's (404 otherwise).
  const foreignSystem = await rejectForeignAiSystem(ctx.orgId, ai_system_id);
  if (foreignSystem) return foreignSystem;

  const result = await withAuditContext(ctx, async (tx) => {
    const res = await tx.execute(sql`
      INSERT INTO ai_penalty (org_id, authority_name, penalty_type, fine_amount, fine_currency, article_reference, description, ai_system_id, status, appeal_status)
      VALUES (${ctx.orgId}, ${authority}, ${penalty_type}, ${fine_amount ?? 0}, ${fine_currency ?? "EUR"}, ${article_reference ?? null}, ${description ?? null}, ${ai_system_id ?? null}, 'pending', ${appeal_status ?? "none"})
      RETURNING *, authority_name AS authority
    `);
    return firstRow(res);
  });
  return Response.json({ data: result }, { status: 201 });
});
