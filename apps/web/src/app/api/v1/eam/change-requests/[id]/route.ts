import {
  db,
  architectureChangeRequest,
  architectureChangeVote,
  user,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, asc, eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/eam/change-requests/:id — one change request with its votes
//
// [OP-522] There was no single-record read: the detail page loaded the whole
// list to find one request, and the votes could not be read at all. The roles
// are those of the list route (see there for why they include risk_manager
// and auditor). The votes are read through the change request, which is
// filtered by the caller's organisation first; since 0534 [OP-531] they also
// carry their own org_id under RLS.
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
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

  const { id } = await params;

  const [acr] = await db
    .select()
    .from(architectureChangeRequest)
    .where(
      and(
        eq(architectureChangeRequest.id, id),
        eq(architectureChangeRequest.orgId, ctx.orgId),
      ),
    );

  if (!acr) {
    return Response.json(
      { error: "Change request not found" },
      { status: 404 },
    );
  }

  const votes = await db
    .select({
      id: architectureChangeVote.id,
      userId: architectureChangeVote.userId,
      voterName: user.name,
      vote: architectureChangeVote.vote,
      comment: architectureChangeVote.comment,
      votedAt: architectureChangeVote.votedAt,
    })
    .from(architectureChangeVote)
    .leftJoin(user, eq(user.id, architectureChangeVote.userId))
    .where(eq(architectureChangeVote.changeRequestId, acr.id))
    .orderBy(asc(architectureChangeVote.votedAt));

  return Response.json({ data: { ...acr, votes } });
});
