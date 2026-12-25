// [OP-381] Shared access rules of the whistleblowing investigation and
// protection routes.
//
// The auditor stays on the read side for third-line oversight, as
// #WAVE19-W7 decided: assurance that the channel exists and works, without
// case content. Until now the auditor received full rows, the reporter's
// user id among them (HinSchG section 8: the identity of the reporting
// person is confidential), and could open investigations, move them through
// their phases and create protection cases. Writing is for the
// whistleblowing officer and the ombudsperson; the auditor's rows carry
// metadata only.

import {
  db,
  wbCase,
  wbOmbudspersonActivity,
  wbOmbudspersonAssignment,
} from "@grc/db";
import { and, eq, gt, isNull } from "drizzle-orm";

import type { ApiContext } from "@/lib/api";

export const WB_HANDLER_ROLES = [
  "whistleblowing_officer",
  "ombudsperson",
] as const;
export const WB_READ_ROLES = [...WB_HANDLER_ROLES, "auditor"] as const;

/** True when the caller handles cases, false for read-only oversight. */
export function handlesCases(roles: readonly string[] | undefined): boolean {
  return (roles ?? []).some((r) =>
    (WB_HANDLER_ROLES as readonly string[]).includes(r),
  );
}

/** Drops the given fields for read-only oversight. */
export function redactFor<T extends Record<string, unknown>>(
  row: T,
  handler: boolean,
  fields: ReadonlyArray<keyof T>,
): T {
  if (handler) return row;
  const copy = { ...row };
  for (const f of fields) copy[f] = null as T[keyof T];
  return copy;
}

/**
 * The case must belong to the caller's organisation. A foreign-key check
 * does not go through row-level security, so without this any existing
 * case id, also another organisation's, was accepted.
 */
export async function caseInOrg(orgId: string, caseId: string) {
  const [row] = await db
    .select({ id: wbCase.id, caseNumber: wbCase.caseNumber })
    .from(wbCase)
    .where(and(eq(wbCase.id, caseId), eq(wbCase.orgId, orgId)));
  return row ?? null;
}

// ── [OP-399] Ombudsperson access by assignment ───────────────────────────
//
// The ombudsperson role saw and handled every case of the organisation.
// wb_ombudsperson_assignment (case, scope read or handle, expiry) and
// wb_ombudsperson_activity existed without a route and were never read.
// The whistleblowing officer assigns cases; an ombudsperson reaches only
// the cases of an active, unexpired assignment, and every case access is
// recorded as ombudsperson activity.

type CaseScope = "read" | "handle";

/**
 * The cases the caller is limited to, or null for no limit: the
 * whistleblowing officer and the (redacted, read-only) auditor are not
 * limited by assignments. Anyone else is limited to their assignments,
 * which is none for a caller without the ombudsperson role (fail closed).
 */
export async function assignedCases(
  ctx: Pick<ApiContext, "orgId" | "userId" | "roles">,
): Promise<Map<string, CaseScope> | null> {
  const roles = ctx.roles ?? [];
  if (roles.includes("whistleblowing_officer")) return null;
  if (!roles.includes("ombudsperson")) {
    return roles.includes("auditor") ? null : new Map();
  }
  const rows = await db
    .select({
      caseId: wbOmbudspersonAssignment.caseId,
      scope: wbOmbudspersonAssignment.scope,
    })
    .from(wbOmbudspersonAssignment)
    .where(
      and(
        eq(wbOmbudspersonAssignment.orgId, ctx.orgId),
        eq(wbOmbudspersonAssignment.ombudspersonUserId, ctx.userId),
        eq(wbOmbudspersonAssignment.isActive, true),
        isNull(wbOmbudspersonAssignment.revokedAt),
        gt(wbOmbudspersonAssignment.expiresAt, new Date()),
      ),
    );
  const out = new Map<string, CaseScope>();
  for (const r of rows) {
    // handle includes read; the widest active assignment wins.
    if (r.scope === "handle" || !out.has(r.caseId)) {
      out.set(r.caseId, r.scope === "handle" ? "handle" : "read");
    }
  }
  return out;
}

/**
 * 404 when the caller may not see the case (the case is not named to an
 * ombudsperson who is not assigned), 403 when it may see but not handle it.
 * Records the access for an ombudsperson.
 */
export async function denyCaseAccess(
  ctx: Pick<ApiContext, "orgId" | "userId" | "roles">,
  caseId: string,
  need: CaseScope,
  action: string,
): Promise<Response | null> {
  const scope = await assignedCases(ctx);
  if (scope === null) return null;
  const has = scope.get(caseId);
  if (!has) {
    return Response.json({ error: "Case not found" }, { status: 404 });
  }
  if (need === "handle" && has !== "handle") {
    return Response.json(
      { error: "The assignment for this case is read-only" },
      { status: 403 },
    );
  }
  await recordOmbudspersonActivity(ctx, action, caseId);
  return null;
}

/** One row of ombudsperson activity; a no-op for other callers. */
export async function recordOmbudspersonActivity(
  ctx: Pick<ApiContext, "orgId" | "userId" | "roles">,
  action: string,
  caseId: string | null,
  detail: Record<string, unknown> = {},
): Promise<void> {
  const roles = ctx.roles ?? [];
  if (
    !roles.includes("ombudsperson") ||
    roles.includes("whistleblowing_officer")
  ) {
    return;
  }
  await db.insert(wbOmbudspersonActivity).values({
    orgId: ctx.orgId,
    ombudspersonUserId: ctx.userId,
    action: action.slice(0, 30),
    caseId,
    detail,
  });
}
