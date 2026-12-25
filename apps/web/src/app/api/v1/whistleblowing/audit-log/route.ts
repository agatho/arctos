// GET /api/v1/whistleblowing/audit-log — access log of the reporting office
//
// ── ARCTOS-FULL-2026-08-31 · WP8 · S07-21 (Low), S07-09 (High) ───────
//
// `apps/web/src/app/api/v1/audit-log/route.ts:19-21` has always referred
// to this route:
//
//   // The whistleblowing_audit_log table is a separate relation and is
//   // NEVER returned by this endpoint — only the whistleblowing role can
//   // access it via /api/v1/whistleblowing/audit-log.
//
// The route did not exist. `whistleblowing_audit_log` was filled
// exclusively by the trigger and read by nothing: the reporting office
// had no access to its own access log, and the traceability provided for
// in ADR-011 rev.2 D3 ("who accessed this case") was in practice not
// available. At the same time, precisely this comment hid the actual gap
// (S07-01): the content was in the org-wide log anyway, via the generic
// trigger.
//
// Access: `whistleblowing_officer` and `ombudsperson` — and only those
// two, as ADR-011 rev.2 §82-83 prescribes. `admin` was in the RLS
// allowlist contrary to its own specification; Migration 0426 removed it
// there (S07-09), and this route repeats the cut at the application
// level.
//
// What the response does NOT contain: the real name of the acting person.
// Since Migration 0426 the `actor_hash` is an HMAC under a key outside
// the database (S07-08) — before that it was
// `sha256(user_id || '|' || case_id)` with the `case_id` as a neighbouring
// column, and could therefore be traced back to the person in seconds.
// Anyone who really needs to know who acted needs the key; that is a
// deliberate break with convenience in favour of HinSchG §8.

import { db } from "@grc/db";
import { requireModule } from "@grc/auth";
import { sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { assignedCases } from "@/lib/whistleblowing-access";
import { pgArray } from "../../_lib/pg-array";
import { withErrorHandler } from "@/lib/api-wrapper";

interface AuditRow {
  id: string;
  case_id: string;
  actor_role: string | null;
  actor_hash: string;
  actor_key_id: string | null;
  entity_type: string;
  entity_id: string | null;
  action: string;
  created_at: string;
  hash_version: number;
}

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("whistleblowing_officer", "ombudsperson");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("whistleblowing", ctx.orgId, "GET");
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const caseId = url.searchParams.get("caseId");
  const limitRaw = Number(url.searchParams.get("limit") ?? "100");
  const limit = Number.isFinite(limitRaw)
    ? Math.min(Math.max(Math.trunc(limitRaw), 1), 500)
    : 100;
  const offsetRaw = Number(url.searchParams.get("offset") ?? "0");
  const offset = Number.isFinite(offsetRaw)
    ? Math.max(Math.trunc(offsetRaw), 0)
    : 0;

  if (caseId && !/^[0-9a-f-]{36}$/i.test(caseId)) {
    return Response.json({ error: "Invalid caseId" }, { status: 422 });
  }

  // [OP-399] An ombudsperson reads the trail of assigned cases only.
  const scope = await assignedCases(ctx);
  if (scope !== null) {
    if (caseId && !scope.has(caseId)) {
      return Response.json({ error: "Case not found" }, { status: 404 });
    }
    if (scope.size === 0) return Response.json({ data: [] });
  }
  const scopeIds = scope === null ? null : [...scope.keys()];

  // The tenant and role boundary lives in the RLS policy
  // `wb_audit_log_officer_read` (Migration 0426); the filter here is the
  // second line of defence, not the first.
  const rows = (await db.execute(sql`
    SELECT id, case_id, actor_role, actor_hash, actor_key_id,
           entity_type, entity_id, action::text AS action,
           created_at, hash_version
      FROM whistleblowing_audit_log
     WHERE org_id = ${ctx.orgId}::uuid
       ${caseId ? sql`AND case_id = ${caseId}::uuid` : sql``}
       ${scopeIds ? sql`AND case_id = ANY(${pgArray(scopeIds, "uuid[]")})` : sql``}
     ORDER BY created_at DESC
     LIMIT ${limit} OFFSET ${offset}
  `)) as unknown as AuditRow[];

  const list = (
    Array.isArray(rows)
      ? rows
      : ((rows as unknown as { rows?: unknown[] }).rows ?? [])
  ) as AuditRow[];

  return Response.json({
    data: list.map((r) => ({
      id: r.id,
      caseId: r.case_id,
      actorRole: r.actor_role,
      // Deliberately shortened: the full hash is a stable recognition
      // value across all cases and therefore itself a pseudonym that
      // nobody needs for the traceability of a SINGLE case.
      actorRef: `${r.actor_hash.slice(0, 16)}…`,
      actorKeyId: r.actor_key_id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      action: r.action,
      createdAt: r.created_at,
      hashVersion: r.hash_version,
    })),
    meta: {
      limit,
      offset,
      note:
        "Actor identities are pseudonymised (HMAC under a key held outside the database, HinSchG §8). " +
        "Re-identification requires the key and a documented dual-control process.",
    },
  });
});
