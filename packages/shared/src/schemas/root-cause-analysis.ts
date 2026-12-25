import { z } from "zod";

// [OP-472] Root cause analyses (table `root_cause_analysis`, migration
// 0079). An analysis belongs to a finding or a security incident (or
// stands alone) and records its root causes, contributing factors and the
// corrective and preventive actions derived from them.

/** The column comment also names `ishikawa`, which is the fishbone method. */
export const RCA_METHODOLOGIES = [
  "5_why",
  "fishbone",
  "fault_tree",
  "pareto",
  "fmea",
] as const;

export const RCA_STATUSES = [
  "open",
  "in_progress",
  "completed",
  "closed",
] as const;
export type RcaStatus = (typeof RCA_STATUSES)[number];

/**
 *   open <──> in_progress <──> completed ──> closed
 *
 * `completed` needs at least one root cause; `closed` is final (the
 * analysis has been reviewed and its actions handed over).
 */
export const RCA_TRANSITIONS: Record<RcaStatus, RcaStatus[]> = {
  open: ["in_progress"],
  in_progress: ["completed", "open"],
  completed: ["closed", "in_progress"],
  closed: [],
};

export function canTransitionRca(from: string, to: string): boolean {
  const allowed = RCA_TRANSITIONS[from as RcaStatus];
  return !!allowed && allowed.includes(to as RcaStatus);
}

const causeSchema = z.object({
  description: z.string().trim().min(1).max(2000),
  /** fishbone: the bone (people, process, technology, …); 5_why: the level. */
  category: z.string().trim().max(100).optional(),
  evidence: z.string().max(2000).optional(),
});

const actionSchema = z.object({
  description: z.string().trim().min(1).max(2000),
  ownerId: z.string().guid().optional(),
  dueDate: z.string().date().optional(),
  status: z.enum(["planned", "in_progress", "done"]).default("planned"),
});

const lists = {
  rootCauses: z.array(causeSchema).max(100),
  contributingFactors: z.array(causeSchema).max(100),
  correctiveActions: z.array(actionSchema).max(100),
  preventiveActions: z.array(actionSchema).max(100),
};

export const createRootCauseAnalysisSchema = z.object({
  title: z.string().trim().min(1).max(500),
  description: z.string().max(10_000).optional(),
  methodology: z.enum(RCA_METHODOLOGIES).default("5_why"),
  findingId: z.string().guid().optional(),
  incidentId: z.string().guid().optional(),
  ownerId: z.string().guid().optional(),
  dueDate: z.string().date().optional(),
  rootCauses: lists.rootCauses.default([]),
  contributingFactors: lists.contributingFactors.default([]),
  correctiveActions: lists.correctiveActions.default([]),
  preventiveActions: lists.preventiveActions.default([]),
});

export const updateRootCauseAnalysisSchema = z
  .object({
    title: z.string().trim().min(1).max(500).optional(),
    description: z.string().max(10_000).nullable().optional(),
    methodology: z.enum(RCA_METHODOLOGIES).optional(),
    findingId: z.string().guid().nullable().optional(),
    incidentId: z.string().guid().nullable().optional(),
    ownerId: z.string().guid().nullable().optional(),
    dueDate: z.string().date().nullable().optional(),
    rootCauses: lists.rootCauses.optional(),
    contributingFactors: lists.contributingFactors.optional(),
    correctiveActions: lists.correctiveActions.optional(),
    preventiveActions: lists.preventiveActions.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: "At least one field must be provided",
  });

export const rootCauseAnalysisTransitionSchema = z.object({
  status: z.enum(RCA_STATUSES),
});
