import {
  db,
  attestationCampaign,
  attestationResponse,
  notification,
  task,
  user,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import { USER_ROLES, attestationRespondSchema } from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
import {
  completeCampaignIfDone,
  listedCampaign,
} from "@/lib/policy-attestation";
import {
  apiError,
  conflict,
  notFound,
  readJsonBody,
  validationFailed,
} from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";
import { catalogueNotification } from "@/lib/notification-text";

// [OP-474] POST /api/v1/policies/attestation/my-responses/:id — the caller
// attests (or declines, with a reason) one of their own pending requests.
// Every member of the organisation answers their own requests, read-only
// roles included, so every role may call it — the ownership check below is
// the control.
//
// [OP-487] A decline is followed up: the campaign owner gets a task (with
// the reason) and a notification, so a "no" cannot go unnoticed until the
// campaign is closed.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth(...USER_ROLES);
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("dms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const body = attestationRespondSchema.safeParse(await readJsonBody(req));
  if (!body.success) return validationFailed(body.error);

  const [row] = await db
    .select({
      id: attestationResponse.id,
      userId: attestationResponse.userId,
      response: attestationResponse.response,
      campaignId: attestationCampaign.id,
      campaignName: attestationCampaign.name,
      campaignStatus: attestationCampaign.status,
      campaignOwner: attestationCampaign.createdBy,
      dueDate: attestationCampaign.dueDate,
    })
    .from(attestationResponse)
    .innerJoin(
      attestationCampaign,
      eq(attestationResponse.campaignId, attestationCampaign.id),
    )
    .where(
      and(
        eq(attestationResponse.id, id),
        eq(attestationCampaign.orgId, ctx.orgId),
        listedCampaign,
      ),
    );
  // Someone else's request is reported as absent, not as forbidden.
  if (!row || row.userId !== ctx.userId) return notFound("Attestation request");
  if (row.campaignStatus !== "active") {
    return apiError(409, "campaign_not_active", "The campaign is not active");
  }
  if (row.response !== "pending") {
    return conflict("This request has already been answered");
  }

  const result = await withAuditContext(ctx, async (tx) => {
    const [updated] = await tx
      .update(attestationResponse)
      .set({
        response: body.data.response,
        comment: body.data.comment ?? null,
        attestedAt: new Date(),
      })
      .where(
        and(
          eq(attestationResponse.id, id),
          eq(attestationResponse.response, "pending"),
        ),
      )
      .returning();
    let followUpTaskId: string | null = null;
    if (updated && updated.response === "declined" && row.campaignOwner) {
      const [me] = await tx
        .select({ name: user.name, email: user.email })
        .from(user)
        .where(eq(user.id, ctx.userId));
      const userName = me?.name ?? me?.email ?? "";
      // Task texts are stored in no particular language: the campaign and
      // person name as title, the user's own reason as description.
      const [followUp] = await tx
        .insert(task)
        .values({
          orgId: ctx.orgId,
          title: `${row.campaignName} — ${userName}`.slice(0, 500),
          description: updated.comment,
          priority: "high",
          assigneeId: row.campaignOwner,
          dueDate: new Date(`${row.dueDate}T23:59:59Z`),
          sourceEntityType: "attestation_campaign",
          sourceEntityId: row.campaignId,
          tags: ["attestation-declined"],
          metadata: { attestationResponseId: id, declinedBy: ctx.userId },
          createdBy: ctx.userId,
        })
        .returning({ id: task.id });
      followUpTaskId = followUp?.id ?? null;
      // [OP-497] Stored text from the catalogue entry the reader sees.
      const text = catalogueNotification("attestation_declined", {
        campaignName: row.campaignName,
        userName,
        comment: updated.comment ?? "",
      });
      await tx.insert(notification).values({
        userId: row.campaignOwner,
        orgId: ctx.orgId,
        type: "task_assigned",
        entityType: "attestation_campaign",
        entityId: row.campaignId,
        title: text.title,
        message: text.message,
        channel: "both",
        templateKey: "policy_distribution",
        templateData: {
          campaignId: row.campaignId,
          policyTitle: row.campaignName,
          deadline: row.dueDate,
          bodyKey: text.bodyKey,
          bodyParams: text.bodyParams,
        },
        createdBy: ctx.userId,
      });
    }
    const campaignCompleted = updated
      ? await completeCampaignIfDone(tx, row.campaignId)
      : false;
    return { updated, campaignCompleted, followUpTaskId };
  });
  if (!result.updated) {
    return conflict("This request has already been answered");
  }

  return Response.json({
    data: {
      ...result.updated,
      campaignCompleted: result.campaignCompleted,
      followUpTaskId: result.followUpTaskId,
    },
  });
});
