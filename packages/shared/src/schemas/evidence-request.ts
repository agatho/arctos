import { z } from "zod";

// [OP-472] Evidence requests (table `evidence_request`, migration 0080): a
// reviewer asks a colleague for evidence on a control or an audit, the
// colleague submits it, the reviewer accepts or rejects it.
//
// Stored statuses. "overdue" is not stored — it is an open request past its
// due date, derived on read so it can never go stale. The column default
// from 0080 is 'pending'; the API always writes an explicit status and
// reads a legacy 'pending' as 'open'.

export const EVIDENCE_REQUEST_STATUSES = [
  "open",
  "submitted",
  "accepted",
  "rejected",
  "cancelled",
] as const;
type EvidenceRequestStatus = (typeof EVIDENCE_REQUEST_STATUSES)[number];

export const EVIDENCE_REQUEST_PRIORITIES = [
  "critical",
  "high",
  "medium",
  "low",
] as const;

/**
 *   open ──submit──> submitted ──accept──> accepted
 *     │                  └──reject──> rejected ──resubmit──> submitted
 *     └──cancel──> cancelled <──cancel── rejected
 */
export const EVIDENCE_REQUEST_TRANSITIONS: Record<
  EvidenceRequestStatus,
  EvidenceRequestStatus[]
> = {
  open: ["submitted", "cancelled"],
  submitted: ["accepted", "rejected"],
  rejected: ["submitted", "cancelled"],
  accepted: [],
  cancelled: [],
};

export function normalizeEvidenceRequestStatus(
  stored: string,
): EvidenceRequestStatus {
  if (stored === "pending") return "open";
  // Pre-API comment on the table named 'provided' for a submitted answer.
  if (stored === "provided") return "submitted";
  return (EVIDENCE_REQUEST_STATUSES as readonly string[]).includes(stored)
    ? (stored as EvidenceRequestStatus)
    : "open";
}

export function canTransitionEvidenceRequest(
  from: string,
  to: string,
): boolean {
  const current = normalizeEvidenceRequestStatus(from);
  return EVIDENCE_REQUEST_TRANSITIONS[current].includes(
    to as EvidenceRequestStatus,
  );
}

/** Status as shown to people: an open request past its due date is overdue. */
export function displayEvidenceRequestStatus(
  stored: string,
  dueDate: string | null,
  today: string,
): EvidenceRequestStatus | "overdue" {
  const status = normalizeEvidenceRequestStatus(stored);
  if (status === "open" && dueDate !== null && dueDate < today) {
    return "overdue";
  }
  return status;
}

export const createEvidenceRequestSchema = z.object({
  title: z.string().trim().min(1).max(500),
  description: z.string().max(10_000).optional(),
  requestedFrom: z.string().guid(),
  controlId: z.string().guid().optional(),
  auditId: z.string().guid().optional(),
  dueDate: z.string().date().optional(),
  priority: z.enum(EVIDENCE_REQUEST_PRIORITIES).default("medium"),
});

export const updateEvidenceRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(500).optional(),
    description: z.string().max(10_000).nullable().optional(),
    requestedFrom: z.string().guid().optional(),
    controlId: z.string().guid().nullable().optional(),
    auditId: z.string().guid().nullable().optional(),
    dueDate: z.string().date().nullable().optional(),
    priority: z.enum(EVIDENCE_REQUEST_PRIORITIES).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: "At least one field must be provided",
  });

export const evidenceRequestTransitionSchema = z
  .object({
    status: z.enum(["submitted", "accepted", "rejected", "cancelled"]),
    responseNote: z.string().trim().max(5000).optional(),
    /** The evidence record that answers the request (on submit). */
    evidenceId: z.string().guid().optional(),
  })
  .refine((v) => v.status !== "rejected" || !!v.responseNote, {
    message: "A rejection needs a responseNote explaining what is missing",
    path: ["responseNote"],
  })
  .refine(
    (v) => v.status !== "submitted" || !!v.responseNote || !!v.evidenceId,
    {
      message: "A submission needs an evidenceId or a responseNote",
      path: ["evidenceId"],
    },
  );
