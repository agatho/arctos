import {
  db,
  attestationCampaign,
  attestationResponse,
  control,
  user,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, asc, eq, inArray } from "drizzle-orm";
import { updateAttestationCampaignSchema } from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
import {
  checkCampaignReferences,
  listedCampaign,
  presentCampaignForList,
} from "@/lib/policy-attestation";
import {
  apiError,
  notFound,
  readJsonBody,
  validationFailed,
} from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

type Params = { params: Promise<{ id: string }> };

async function loadCampaign(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(attestationCampaign)
    .where(
      and(
        eq(attestationCampaign.id, id),
        eq(attestationCampaign.orgId, orgId),
        listedCampaign,
      ),
    );
  return row;
}

const today = () => new Date().toISOString().slice(0, 10);

// [OP-474] GET /api/v1/policies/attestation/campaigns/:id — with every
// response and its user, and the controls the campaign concerns (OP-487).
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("dms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const campaign = await loadCampaign(ctx.orgId, id);
  if (!campaign) return notFound("Attestation campaign");

  const responses = await db
    .select({
      id: attestationResponse.id,
      userId: attestationResponse.userId,
      userName: user.name,
      userEmail: user.email,
      response: attestationResponse.response,
      comment: attestationResponse.comment,
      attestedAt: attestationResponse.attestedAt,
    })
    .from(attestationResponse)
    .leftJoin(user, eq(attestationResponse.userId, user.id))
    .where(eq(attestationResponse.campaignId, id))
    .orderBy(asc(user.name));
  const controls =
    campaign.controlIds.length === 0
      ? []
      : await db
          .select({ id: control.id, title: control.title })
          .from(control)
          .where(
            and(
              eq(control.orgId, ctx.orgId),
              inArray(control.id, campaign.controlIds),
            ),
          );

  const confirmed = responses.filter((r) => r.response === "acknowledged");
  return Response.json({
    data: {
      ...presentCampaignForList(
        campaign,
        { total: responses.length, confirmed: confirmed.length },
        today(),
      ),
      controls,
      responses,
    },
  });
});

// PUT /api/v1/policies/attestation/campaigns/:id — drafts only.
export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "dpo",
    "compliance_officer",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("dms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const body = updateAttestationCampaignSchema.safeParse(
    await readJsonBody(req),
  );
  if (!body.success) return validationFailed(body.error);

  const existing = await loadCampaign(ctx.orgId, id);
  if (!existing) return notFound("Attestation campaign");
  if (existing.status !== "draft") {
    return apiError(
      409,
      "only_draft_editable",
      "Only a draft campaign can be edited",
    );
  }

  const controlIds = body.data.controlIds
    ? [...new Set(body.data.controlIds)]
    : undefined;
  const targetUsers = body.data.targetUsers
    ? [...new Set(body.data.targetUsers)]
    : undefined;
  const merged = {
    targetRole:
      body.data.targetRole !== undefined
        ? body.data.targetRole
        : existing.targetRole,
    targetUsers: targetUsers ?? existing.targetUsers ?? [],
  };
  if (!merged.targetRole && merged.targetUsers.length === 0) {
    return Response.json(
      { error: "a target role or at least one target user is required" },
      { status: 422 },
    );
  }
  const refError = await checkCampaignReferences(
    ctx.orgId,
    controlIds ?? [],
    targetUsers ?? [],
  );
  // [OP-506] Every refusal of checkCampaignReferences names a record outside the organisation.
  if (refError)
    return Response.json(
      { error: refError, detailCode: "related_not_in_org" },
      { status: 422 },
    );

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(attestationCampaign)
      .set({
        ...body.data,
        ...(controlIds ? { controlIds } : {}),
        ...(targetUsers ? { targetUsers } : {}),
      })
      .where(
        and(
          eq(attestationCampaign.id, id),
          eq(attestationCampaign.orgId, ctx.orgId),
        ),
      )
      .returning();
    return row;
  });

  return Response.json({
    data: presentCampaignForList(updated, { total: 0, confirmed: 0 }, today()),
  });
});

// DELETE /api/v1/policies/attestation/campaigns/:id — drafts only; a
// launched campaign holds attestations and is cancelled instead.
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "dpo",
    "compliance_officer",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("dms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const existing = await loadCampaign(ctx.orgId, id);
  if (!existing) return notFound("Attestation campaign");
  if (existing.status !== "draft") {
    return apiError(
      409,
      "only_draft_editable",
      "Only a draft campaign can be deleted; cancel it instead",
    );
  }

  await withAuditContext(ctx, async (tx) => {
    await tx
      .delete(attestationCampaign)
      .where(
        and(
          eq(attestationCampaign.id, id),
          eq(attestationCampaign.orgId, ctx.orgId),
        ),
      );
  });

  return Response.json({ data: { id, deleted: true } });
});
