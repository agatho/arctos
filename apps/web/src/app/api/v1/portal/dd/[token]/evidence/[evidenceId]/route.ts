import { db, ddEvidence, runWithRequestContext } from "@grc/db";
import { and, eq } from "drizzle-orm";
import { validateDdToken } from "@/lib/portal-auth";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import { log } from "@/lib/logger";
import { ddEvidenceStorage } from "@/lib/tprm/dd-evidence-storage";

interface RouteParams {
  params: Promise<{ token: string; evidenceId: string }>;
}

// DELETE /api/v1/portal/dd/:token/evidence/:evidenceId — Remove an uploaded file
//
// [OP-475] The supplier can remove a file they uploaded while the session is
// still open. validateDdToken refuses submitted, revoked and expired sessions,
// so a submitted questionnaire's evidence can no longer change. The row is
// matched on the evidence id AND the token's session, so a token can only
// ever reach its own session's files. The row goes first, then the object:
// a failed object delete leaves an unreferenced object (logged), never a row
// that points at nothing.
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: RouteParams,
) {
  const { token, evidenceId: rawEvidenceId } = await params;
  const result = await validateDdToken(token, req);
  if (result instanceof Response) return result;
  const evidenceId = requireUuidParam(rawEvidenceId, "evidenceId");

  return runWithRequestContext(
    { orgId: result.orgId, userId: "" },
    async () => {
      const session = result.session;

      const [removed] = await db
        .delete(ddEvidence)
        .where(
          and(
            eq(ddEvidence.id, evidenceId),
            eq(ddEvidence.sessionId, session.id),
          ),
        )
        .returning();

      if (!removed) {
        return Response.json({ error: "Not found" }, { status: 404 });
      }

      // Rows written before OP-475 have no object (and a legacy key outside
      // the org prefix); only real objects are removed.
      if (removed.sha256) {
        try {
          await ddEvidenceStorage(session.orgId).delete(removed.storagePath);
        } catch (err) {
          log.error("[portal/dd/evidence] stored object could not be removed", {
            evidenceId,
            err,
          });
        }
      }

      return Response.json({ data: { id: removed.id, deleted: true } });
    },
  );
});
