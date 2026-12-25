// [OP-473] ESG annual report (CSRD/ESRS) approval workflow
//
// DB column: esg_annual_report.status — pgEnum `report_status`
//   draft | in_review | approved | published
//
// Workflow:
//
//   draft ──submit──▶ in_review ──approve──▶ approved ──publish──▶ published
//     ▲                   │                     │
//     └──────revert───────┴────────revert───────┘
//
// `published` is terminal: a published sustainability statement is a
// disclosed document; corrections go into the next reporting year, not into
// the published one.
//
// Role requirement per action. Submitting is the preparer's step and is open
// to everyone who maintains ESG data; approving, reverting and publishing are
// the oversight steps and stay with the ESG manager and the admin.

import type { ReportStatus } from "../types/esg";
import type { UserRole } from "../types/platform";

export const ESG_REPORT_STATUSES = [
  "draft",
  "in_review",
  "approved",
  "published",
] as const satisfies readonly ReportStatus[];

export const ESG_REPORT_ACTIONS = [
  "submit",
  "approve",
  "revert",
  "publish",
] as const;
export type EsgReportAction = (typeof ESG_REPORT_ACTIONS)[number];

interface EsgReportActionRule {
  from: readonly ReportStatus[];
  to: ReportStatus;
  roles: readonly UserRole[];
}

export const ESG_REPORT_ACTION_RULES: Record<
  EsgReportAction,
  EsgReportActionRule
> = {
  submit: {
    from: ["draft"],
    to: "in_review",
    roles: ["admin", "esg_manager", "esg_contributor", "risk_manager"],
  },
  approve: {
    from: ["in_review"],
    to: "approved",
    roles: ["admin", "esg_manager"],
  },
  revert: {
    from: ["in_review", "approved"],
    to: "draft",
    roles: ["admin", "esg_manager"],
  },
  publish: {
    from: ["approved"],
    to: "published",
    roles: ["admin", "esg_manager"],
  },
};

export function isEsgReportAction(value: unknown): value is EsgReportAction {
  return (
    typeof value === "string" &&
    (ESG_REPORT_ACTIONS as readonly string[]).includes(value)
  );
}

type EsgReportTransitionResult =
  { ok: true; to: ReportStatus } | { ok: false; reason: string };

/** Resolve the target status of `action` from `from`, or explain the refusal. */
export function validateEsgReportAction(
  from: ReportStatus,
  action: EsgReportAction,
): EsgReportTransitionResult {
  const rule = ESG_REPORT_ACTION_RULES[action];
  if (!rule.from.includes(from)) {
    return {
      ok: false,
      reason: `Cannot ${action} a report in status '${from}' (allowed from: ${rule.from.join(", ")})`,
    };
  }
  return { ok: true, to: rule.to };
}
