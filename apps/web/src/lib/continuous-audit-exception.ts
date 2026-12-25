// [OP-362] Shared status change of a continuous-audit exception.
//
// The update only applies while the exception is in a status from which the
// target status is allowed (CONTINUOUS_AUDIT_EXCEPTION_TRANSITIONS), so two
// concurrent decisions cannot both win and a final status is never left.

import { continuousAuditException } from "@grc/db";
import { CONTINUOUS_AUDIT_EXCEPTION_TRANSITIONS } from "@grc/shared";
import { and, eq, inArray } from "drizzle-orm";
import type { DbTransaction } from "@/lib/db-types";

export class ExceptionTransitionRefused extends Error {}

export async function transitionException(
  tx: DbTransaction,
  orgId: string,
  id: string,
  to: "acknowledged" | "escalated" | "false_positive",
  set: Partial<typeof continuousAuditException.$inferInsert>,
) {
  const from = Object.entries(CONTINUOUS_AUDIT_EXCEPTION_TRANSITIONS)
    .filter(([, targets]) => targets.includes(to))
    .map(([status]) => status);
  const [row] = await tx
    .update(continuousAuditException)
    .set({ ...set, status: to, updatedAt: new Date() })
    .where(
      and(
        eq(continuousAuditException.id, id),
        eq(continuousAuditException.orgId, orgId),
        inArray(continuousAuditException.status, from),
      ),
    )
    .returning();
  if (!row) throw new ExceptionTransitionRefused();
  return row;
}

// 404 when the exception is not in the tenant, 409 when it exists but its
// status does not allow the change.
export function refusal(exists: boolean, status?: string) {
  return exists
    ? Response.json(
        { error: `Exception is ${status}; this change is not allowed` },
        { status: 409 },
      )
    : Response.json({ error: "Exception not found" }, { status: 404 });
}
