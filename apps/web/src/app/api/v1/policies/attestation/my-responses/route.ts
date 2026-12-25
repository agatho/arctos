import { db, attestationCampaign, attestationResponse, control } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { listedCampaign } from "@/lib/policy-attestation";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-474] GET /api/v1/policies/attestation/my-responses — the caller's
// attestation requests of active and finished campaigns, open ones first.
// [OP-487] Shown under "My attestations", with the statement and the
// controls the campaign concerns; policies are acknowledged under
// "My policies" through distributions.
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("dms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const rows = await db
    .select({
      id: attestationResponse.id,
      campaignId: attestationCampaign.id,
      campaignName: attestationCampaign.name,
      campaignType: attestationCampaign.campaignType,
      campaignStatus: attestationCampaign.status,
      description: attestationCampaign.description,
      dueDate: attestationCampaign.dueDate,
      controlIds: attestationCampaign.controlIds,
      response: attestationResponse.response,
      comment: attestationResponse.comment,
      attestedAt: attestationResponse.attestedAt,
    })
    .from(attestationResponse)
    .innerJoin(
      attestationCampaign,
      eq(attestationResponse.campaignId, attestationCampaign.id),
    )
    .where(
      and(
        eq(attestationResponse.userId, ctx.userId),
        eq(attestationCampaign.orgId, ctx.orgId),
        inArray(attestationCampaign.status, ["active", "completed"]),
        listedCampaign,
      ),
    )
    .orderBy(
      asc(attestationCampaign.dueDate),
      desc(attestationResponse.createdAt),
    )
    .limit(200);

  const controlIds = [...new Set(rows.flatMap((r) => r.controlIds))];
  const controls =
    controlIds.length === 0
      ? []
      : await db
          .select({ id: control.id, title: control.title })
          .from(control)
          .where(
            and(eq(control.orgId, ctx.orgId), inArray(control.id, controlIds)),
          );
  const title = new Map(controls.map((c) => [c.id, c.title]));

  const rank = (r: string) => (r === "pending" ? 0 : 1);
  return Response.json({
    data: [...rows]
      .sort((a, b) => rank(a.response) - rank(b.response))
      .map(({ controlIds: ids, ...r }) => ({
        ...r,
        controls: ids
          .filter((id) => title.has(id))
          .map((id) => ({ id, title: title.get(id)! })),
      })),
  });
});
