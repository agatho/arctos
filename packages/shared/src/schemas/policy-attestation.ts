import { z } from "zod";
import { USER_ROLES } from "../types/platform";

// [OP-474] Attestation campaigns (`attestation_campaign` /
// `attestation_response`). A campaign asks a set of users — a role, named
// users, or both — to confirm a statement by a due date.
//
// [OP-487] Policies are read and acknowledged through policy distributions
// only; a campaign attests a training, a rights recertification or an
// access review and names the controls it concerns. Former policy
// campaigns were converted by migration 0513.

export const ATTESTATION_CAMPAIGN_TYPES = [
  "training",
  "rights_recertification",
  "access_review",
] as const;

const ATTESTATION_CAMPAIGN_STATUSES = [
  "draft",
  "active",
  "completed",
  "cancelled",
] as const;
type AttestationCampaignStatus = (typeof ATTESTATION_CAMPAIGN_STATUSES)[number];

export const ATTESTATION_CAMPAIGN_TRANSITIONS: Readonly<
  Record<AttestationCampaignStatus, readonly AttestationCampaignStatus[]>
> = {
  draft: ["active", "cancelled"],
  active: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

const campaignFields = {
  name: z.string().trim().min(1).max(255),
  // The statement the users confirm; shown with every request.
  description: z.string().trim().min(1).max(5000),
  campaignType: z.enum(ATTESTATION_CAMPAIGN_TYPES),
  targetRole: z.enum(USER_ROLES).nullable(),
  targetUsers: z.array(z.string().guid()).max(100),
  controlIds: z.array(z.string().guid()).max(50),
  dueDate: z.iso.date(),
  reminderDays: z.array(z.number().int().min(1).max(90)).max(10),
};

export const createAttestationCampaignSchema = z
  .object({
    ...campaignFields,
    targetRole: campaignFields.targetRole.optional(),
    targetUsers: campaignFields.targetUsers.default([]),
    controlIds: campaignFields.controlIds.default([]),
    reminderDays: campaignFields.reminderDays.default([7, 3, 1]),
  })
  .strict()
  .refine((v) => !!v.targetRole || v.targetUsers.length > 0, {
    message: "a target role or at least one target user is required",
    path: ["targetUsers"],
  });

export const updateAttestationCampaignSchema = z
  .object(campaignFields)
  .partial()
  .strict();

export const attestationCampaignStatusSchema = z.object({
  status: z.enum(ATTESTATION_CAMPAIGN_STATUSES),
});

export const attestationRespondSchema = z
  .object({
    response: z.enum(["acknowledged", "declined"]),
    comment: z.string().trim().max(2000).optional(),
  })
  .refine((v) => v.response !== "declined" || !!v.comment, {
    message: "a comment is required when declining",
    path: ["comment"],
  });

export const listAttestationCampaignsQuerySchema = z.object({
  status: z.enum(ATTESTATION_CAMPAIGN_STATUSES).optional(),
});

export const attestationExportQuerySchema = z.object({
  format: z.enum(["csv", "pdf"]).default("csv"),
  // [OP-497] Optional: without it the route uses the requester's language.
  lang: z.enum(["de", "en"]).optional(),
});

/** An active campaign past its due date is shown as overdue. */
export function attestationDisplayStatus(
  status: string,
  dueDate: string,
  today: string,
): string {
  return status === "active" && dueDate < today ? "overdue" : status;
}

/**
 * [OP-487] Which notice a pending answer gets today: "reminder" on one of
 * the campaign's reminder days before the due date, "overdue" once after
 * it, nothing otherwise. `lastSentOn` is the date of the last notice
 * (YYYY-MM-DD) and keeps a re-run of the job from repeating it.
 */
export function attestationReminderDue(input: {
  dueDate: string;
  today: string;
  reminderDays: readonly number[];
  lastSentOn: string | null;
}): "reminder" | "overdue" | null {
  if (input.lastSentOn === input.today) return null;
  const days = Math.round(
    (Date.parse(`${input.dueDate}T00:00:00Z`) -
      Date.parse(`${input.today}T00:00:00Z`)) /
      86_400_000,
  );
  if (days < 0) {
    // One overdue notice: none sent after the due date yet.
    return input.lastSentOn !== null && input.lastSentOn > input.dueDate
      ? null
      : "overdue";
  }
  return input.reminderDays.includes(days) ? "reminder" : null;
}
