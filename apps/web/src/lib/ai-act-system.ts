// [OP-540] Shared check of the AI Act write routes that attach a record to an
// AI system (QMS, Art. 5 screening, incident, corrective action, authority
// communication, penalty, FRIA, conformity assessment, oversight log,
// transparency entry).
//
// They took the system id from the request and inserted it. Row-level
// security filters what a tenant reads, but a foreign-key check does not go
// through it: any existing system id was accepted, including one of another
// organisation, and an id that does not exist at all ended in a foreign-key
// violation. The system must be a live AI system of the caller's
// organisation; anything else is answered with 404 before the insert.

import { db, aiSystem } from "@grc/db";
import { and, eq, isNull } from "drizzle-orm";

async function aiSystemInOrg(
  orgId: string,
  aiSystemId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: aiSystem.id })
    .from(aiSystem)
    .where(
      and(
        eq(aiSystem.id, aiSystemId),
        eq(aiSystem.orgId, orgId),
        isNull(aiSystem.deletedAt),
      ),
    );
  return Boolean(row);
}

const aiSystemNotFound = () =>
  Response.json(
    {
      error: "AI system not found",
      detail:
        "The AI system does not exist or does not belong to this organization.",
    },
    { status: 404 },
  );

/**
 * The 404 response when `aiSystemId` is set and is not a live AI system of
 * the organisation, otherwise null. An absent id (optional link) passes.
 */
export async function rejectForeignAiSystem(
  orgId: string,
  aiSystemId: string | null | undefined,
): Promise<Response | null> {
  if (!aiSystemId) return null;
  return (await aiSystemInOrg(orgId, aiSystemId)) ? null : aiSystemNotFound();
}
