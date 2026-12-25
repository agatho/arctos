// [OP-474] Attestation campaigns: who a campaign reaches, how a campaign is
// presented, and when it is done.
//
// [OP-487] Policies are no longer attested here — they are read and
// acknowledged through policy distributions. The side effect that answered
// a policy campaign from a distribution acknowledgement is gone with them.

import {
  db,
  attestationCampaign,
  attestationResponse,
  control,
  userOrganizationRole,
} from "@grc/db";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { attestationDisplayStatus, type UserRole } from "@grc/shared";
import type { DbTransaction } from "@/lib/db-types";

/** Members of the organisation the campaign targets (role and/or users). */
export async function resolveAttestationTargets(
  orgId: string,
  campaign: { targetRole: string | null; targetUsers: string[] | null },
): Promise<string[]> {
  const users = campaign.targetUsers ?? [];
  const byRole = campaign.targetRole
    ? eq(userOrganizationRole.role, campaign.targetRole as UserRole)
    : undefined;
  const byUser =
    users.length > 0 ? inArray(userOrganizationRole.userId, users) : undefined;
  const match = byRole && byUser ? or(byRole, byUser) : (byRole ?? byUser);
  if (!match) return [];

  const rows = await db
    .select({ userId: userOrganizationRole.userId })
    .from(userOrganizationRole)
    .where(
      and(
        eq(userOrganizationRole.orgId, orgId),
        isNull(userOrganizationRole.deletedAt),
        match,
      ),
    );
  return [...new Set(rows.map((r) => r.userId))];
}

/** Marks an active campaign completed once no response is pending. */
export async function completeCampaignIfDone(
  tx: DbTransaction,
  campaignId: string,
): Promise<boolean> {
  const [pending] = await tx
    .select({ id: attestationResponse.id })
    .from(attestationResponse)
    .where(
      and(
        eq(attestationResponse.campaignId, campaignId),
        eq(attestationResponse.response, "pending"),
      ),
    )
    .limit(1);
  if (pending) return false;
  const done = await tx
    .update(attestationCampaign)
    .set({ status: "completed", completedAt: new Date() })
    .where(
      and(
        eq(attestationCampaign.id, campaignId),
        eq(attestationCampaign.status, "active"),
      ),
    )
    .returning({ id: attestationCampaign.id });
  return done.length > 0;
}

type CampaignRow = typeof attestationCampaign.$inferSelect;

/** A campaign in the shape the attestation page reads. */
export function presentCampaignForList(
  c: CampaignRow,
  counts: { total: number; confirmed: number },
  today: string,
) {
  return {
    ...c,
    deadline: c.dueDate,
    targetGroup: c.targetRole,
    targetUserCount: c.targetUsers?.length ?? 0,
    controlCount: c.controlIds.length,
    total: counts.total,
    confirmed: counts.confirmed,
    status: attestationDisplayStatus(c.status, c.dueDate, today),
    storedStatus: c.status,
  };
}

/** Campaigns the API lists: not the policy campaigns 0513 converted. */
export const listedCampaign = isNull(
  attestationCampaign.convertedToDistributionAt,
);

/**
 * The controls must be live controls of the organisation and the named
 * users its members. Returns the problem, or null when both hold.
 */
export async function checkCampaignReferences(
  orgId: string,
  controlIds: readonly string[],
  targetUsers: readonly string[],
): Promise<string | null> {
  if (controlIds.length > 0) {
    const rows = await db
      .select({ id: control.id })
      .from(control)
      .where(
        and(
          eq(control.orgId, orgId),
          isNull(control.deletedAt),
          inArray(control.id, [...controlIds]),
        ),
      );
    if (rows.length !== new Set(controlIds).size) {
      return "controlIds must name controls of this organization";
    }
  }
  if (targetUsers.length > 0) {
    const members = await db
      .select({ userId: userOrganizationRole.userId })
      .from(userOrganizationRole)
      .where(
        and(
          eq(userOrganizationRole.orgId, orgId),
          isNull(userOrganizationRole.deletedAt),
          inArray(userOrganizationRole.userId, [...targetUsers]),
        ),
      );
    if (
      new Set(members.map((m) => m.userId)).size !== new Set(targetUsers).size
    ) {
      return "targetUsers must be members of this organization";
    }
  }
  return null;
}
