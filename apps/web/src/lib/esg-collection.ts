// [OP-384] ESG data collection campaigns.
//
// esg_collection_campaign and esg_collection_assignment existed with a
// reminder job (esg-collection-reminder) and no route: nobody could start a
// campaign, so the job never had anything to remind about, and /esg/collection
// was a placeholder. The workflow implemented on top of the tables:
//
//   campaign   draft -> active -> closed
//   assignment pending -> submitted -> approved
//                                   -> rejected -> submitted (resubmission)
//
// An assignment asks one person for the value of one ESRS metric for the
// campaign's reporting period. Its reviewer (or an ESG manager) approves or
// rejects it, never the person who submitted it; an approved value becomes
// the metric's esg_measurement for the period, verified by the reviewer.

import { z } from "zod";

export const ESG_COLLECTION_ROLES = [
  "admin",
  "esg_manager",
  "esg_contributor",
] as const;
export const ESG_COLLECTION_MANAGERS = ["admin", "esg_manager"] as const;

export const createCampaignSchema = z
  .object({
    title: z.string().min(1).max(500),
    reportingPeriodStart: z.string().date(),
    reportingPeriodEnd: z.string().date(),
    deadline: z.string().date(),
    assignments: z
      .array(
        z.object({
          metricId: z.string().guid(),
          assigneeId: z.string().guid(),
          reviewerId: z.string().guid().optional(),
        }),
      )
      .min(1)
      .max(100),
  })
  .refine((v) => v.reportingPeriodEnd >= v.reportingPeriodStart, {
    message: "reportingPeriodEnd must not be before reportingPeriodStart",
    path: ["reportingPeriodEnd"],
  });

export const submitAssignmentSchema = z.object({
  value: z.number().finite(),
  unit: z.string().min(1).max(50).optional(),
  evidence: z.string().max(5000).optional(),
  notes: z.string().max(2000).optional(),
});

export const reviewAssignmentSchema = z.discriminatedUnion("decision", [
  z.object({
    decision: z.literal("approve"),
    dataQuality: z.enum(["measured", "estimated", "calculated"]).optional(),
  }),
  z.object({
    decision: z.literal("reject"),
    reason: z.string().min(1).max(2000),
  }),
]);
