import {
  db,
  attestationCampaign,
  attestationResponse,
  notification,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import {
  ATTESTATION_CAMPAIGN_TRANSITIONS,
  attestationCampaignStatusSchema,
  isAllowedTransition,
} from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
import {
  listedCampaign,
  presentCampaignForList,
  resolveAttestationTargets,
} from "@/lib/policy-attestation";
import {
  invalidTransition,
  notFound,
  readJsonBody,
  validationFailed,
} from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";
import { catalogueNotification } from "@/lib/notification-text";

const CHUNK = 100;

// [OP-474] POST /api/v1/policies/attestation/campaigns/:id/status
//
//   draft  -> active     launch: one pending response per targeted user and
//                        a notification to each user.
//   active -> completed  close: responses still pending expire.
//   draft | active -> cancelled   pending responses expire.
//
// A campaign also completes by itself once the last response is in (see
// completeCampaignIfDone in lib/policy-attestation.ts).
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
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
  const body = attestationCampaignStatusSchema.safeParse(
    await readJsonBody(req),
  );
  if (!body.success) return validationFailed(body.error);
  const to = body.data.status;

  const [campaign] = await db
    .select()
    .from(attestationCampaign)
    .where(
      and(
        eq(attestationCampaign.id, id),
        eq(attestationCampaign.orgId, ctx.orgId),
        listedCampaign,
      ),
    );
  if (!campaign) return notFound("Attestation campaign");
  if (
    !isAllowedTransition(ATTESTATION_CAMPAIGN_TRANSITIONS, campaign.status, to)
  ) {
    return invalidTransition(campaign.status, to);
  }

  const now = new Date();
  const today = now.toISOString().slice(0, 10);

  if (to === "active") {
    if (campaign.dueDate < today) {
      return Response.json(
        {
          error: "The due date of the campaign has passed",
          detailCode: "deadline_passed",
        },
        { status: 422 },
      );
    }
    const userIds = await resolveAttestationTargets(ctx.orgId, campaign);
    if (userIds.length === 0) {
      return Response.json(
        {
          error: "The campaign reaches no member of this organization",
          detailCode: "no_target_users",
        },
        { status: 422 },
      );
    }
    const result = await withAuditContext(ctx, async (tx) => {
      const [row] = await tx
        .update(attestationCampaign)
        .set({ status: "active", startedAt: now })
        .where(
          and(
            eq(attestationCampaign.id, id),
            eq(attestationCampaign.status, "draft"),
          ),
        )
        .returning();
      if (!row) return null;

      const responses = userIds.map((userId) => ({
        campaignId: id,
        userId,
        response: "pending",
      }));
      for (let i = 0; i < responses.length; i += CHUNK) {
        await tx
          .insert(attestationResponse)
          .values(responses.slice(i, i + CHUNK));
      }

      // [OP-497] The stored text comes from the catalogue entry the reader
      // sees, with the due date formatted (it was "Please attest by
      // 2026-11-30.").
      const text = catalogueNotification("policy_attestation_requested", {
        campaignName: campaign.name,
        dueDate: campaign.dueDate,
      });
      const notes = userIds.map((userId) => ({
        userId,
        orgId: ctx.orgId,
        type: "deadline_approaching" as const,
        entityType: "attestation_campaign",
        entityId: id,
        title: text.title,
        message: text.message,
        channel: "both" as const,
        templateKey: "policy_distribution",
        templateData: {
          campaignId: id,
          policyTitle: campaign.name,
          deadline: campaign.dueDate,
          // Resolved in the reader's language (app and mail).
          bodyKey: text.bodyKey,
          bodyParams: text.bodyParams,
        },
        createdBy: ctx.userId,
      }));
      for (let i = 0; i < notes.length; i += CHUNK) {
        await tx.insert(notification).values(notes.slice(i, i + CHUNK));
      }
      return { row, total: responses.length };
    });
    if (!result) return invalidTransition(campaign.status, to);

    return Response.json({
      data: {
        ...presentCampaignForList(
          result.row,
          { total: result.total, confirmed: 0 },
          today,
        ),
        recipientCount: userIds.length,
      },
    });
  }

  // completed | cancelled
  const updated = await withAuditContext(ctx, async (tx) => {
    await tx
      .update(attestationResponse)
      .set({ response: "expired" })
      .where(
        and(
          eq(attestationResponse.campaignId, id),
          eq(attestationResponse.response, "pending"),
        ),
      );
    const [row] = await tx
      .update(attestationCampaign)
      .set({
        status: to,
        ...(to === "completed" ? { completedAt: now } : {}),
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
    data: presentCampaignForList(updated, { total: 0, confirmed: 0 }, today),
  });
});
