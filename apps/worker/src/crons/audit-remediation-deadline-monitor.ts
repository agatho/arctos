// Cron Job: Audit-Remediation-Deadline-Monitor
// Overnight-Session Task 10.
//
// Two sources:
//   1. audit_checklist_item.remediation_deadline — the auditor set a
//      deadline when recording the item (migration 0290).
//   2. finding.remediation_due_date — an explicitly created finding.
//
// For every item that is overdue or due within ≤7 days, a notification
// of type `deadline_approaching` is created. The recipient is the
// lead auditor of the audit (for checklist_item) or finding.owner_id.
//
// Runs once per day (default 07:00 UTC, configurable via cron).
// ISO 27001 § 10.1 / ISO 9001 § 10.2: nonconformities must be addressed
// and their progress monitored.

import {
  db,
  audit,
  auditChecklist,
  auditChecklistItem,
  finding,
} from "@grc/db";
import { and, isNull, isNotNull, lt, eq, inArray, sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { catalogueNotification, insertNotification } from "../lib/notify";

import { log } from "../lib/logger";
interface AuditRemediationResult {
  processed: number;
  notifiedChecklistItems: number;
  notifiedFindings: number;
}

export const processAuditRemediationDeadlines = withCronInstrumentation(
  "audit-remediation-deadline-monitor",
  async (): Promise<AuditRemediationResult> => {
    const now = new Date();
    const nowIso = now.toISOString();
    const today = nowIso.slice(0, 10);
    const warnUpToIso = new Date(Date.now() + 7 * 86400000)
      .toISOString()
      .slice(0, 10);
    void nowIso; // start-log removed; preserved as scoped const

    let notifiedChecklistItems = 0;
    let notifiedFindings = 0;

    // ── 1. Checklist items with an overdue or imminent deadline ──
    const overdueItems = await db
      .select({
        id: auditChecklistItem.id,
        orgId: auditChecklistItem.orgId,
        checklistId: auditChecklistItem.checklistId,
        question: auditChecklistItem.question,
        result: auditChecklistItem.result,
        remediationDeadline: auditChecklistItem.remediationDeadline,
        riskRating: auditChecklistItem.riskRating,
        // Per checklist → audit → lead auditor
        auditId: audit.id,
        auditTitle: audit.title,
        leadAuditorId: audit.leadAuditorId,
      })
      .from(auditChecklistItem)
      .leftJoin(
        auditChecklist,
        eq(auditChecklistItem.checklistId, auditChecklist.id),
      )
      .leftJoin(audit, eq(auditChecklist.auditId, audit.id))
      .where(
        and(
          isNotNull(auditChecklistItem.remediationDeadline),
          lt(auditChecklistItem.remediationDeadline, warnUpToIso),
          inArray(auditChecklistItem.result, [
            "major_nonconformity",
            "minor_nonconformity",
            "nonconforming",
          ]),
          isNull(audit.deletedAt),
        ),
      );

    for (const item of overdueItems) {
      if (!item.leadAuditorId) continue;
      try {
        const daysDiff = item.remediationDeadline
          ? Math.floor(
              (new Date(item.remediationDeadline).getTime() -
                new Date(today).getTime()) /
                86400000,
            )
          : 0;
        const overdue = daysDiff < 0;
        const absDays = Math.abs(daysDiff);
        const questionSnippet =
          item.question.length > 100
            ? item.question.slice(0, 97) + "..."
            : item.question;

        // [OP-546] Stored title and message come from the same catalogue
        // entry as `bodyKey` (see catalogueNotification).
        const text = catalogueNotification(
          overdue
            ? "audit_remediation_item_overdue"
            : "audit_remediation_item_due_soon",
          {
            days: absDays,
            auditTitle: item.auditTitle ?? "?",
            question: questionSnippet,
          },
        );
        await insertNotification(
          {
            userId: item.leadAuditorId,
            orgId: item.orgId,
            type: "deadline_approaching" as const,
            entityType: "audit_checklist_item",
            entityId: item.id,
            title: text.title,
            message: text.message,
            channel: "both" as const,
            templateKey: "audit_remediation_deadline",
            templateData: {
              auditId: item.auditId,
              auditTitle: item.auditTitle,
              checklistItemId: item.id,
              question: item.question,
              result: item.result,
              riskRating: item.riskRating,
              remediationDeadline: item.remediationDeadline,
              daysDiff,
              overdue,
              bodyKey: text.bodyKey,
              bodyParams: text.bodyParams,
            },
            createdAt: now,
            updatedAt: now,
          },
          { job: "audit-remediation-deadline-monitor" },
        );
        notifiedChecklistItems++;
      } catch (err) {
        log.error(
          "[cron:audit-remediation-deadline-monitor] Failed for checklist item",
          { itemId: item.id, err },
        );
      }
    }

    // ── 2. Findings with an overdue or imminent deadline ──
    const overdueFindings = await db
      .select({
        id: finding.id,
        orgId: finding.orgId,
        title: finding.title,
        severity: finding.severity,
        status: finding.status,
        ownerId: finding.ownerId,
        remediationDueDate: finding.remediationDueDate,
        auditId: finding.auditId,
      })
      .from(finding)
      .where(
        and(
          isNotNull(finding.remediationDueDate),
          lt(sql`${finding.remediationDueDate}::date`, sql`(CURRENT_DATE + 7)`),
          inArray(finding.status, ["identified", "in_remediation"]),
          isNotNull(finding.ownerId),
          isNull(finding.deletedAt),
        ),
      );

    for (const f of overdueFindings) {
      if (!f.ownerId) continue;
      try {
        const daysDiff = f.remediationDueDate
          ? Math.floor(
              (new Date(f.remediationDueDate).getTime() -
                new Date(today).getTime()) /
                86400000,
            )
          : 0;
        const overdue = daysDiff < 0;
        const absDays = Math.abs(daysDiff);

        const text = catalogueNotification(
          overdue
            ? "audit_remediation_finding_overdue"
            : "audit_remediation_finding_due_soon",
          {
            days: absDays,
            title: f.title,
            severity: f.severity,
            dueDate: f.remediationDueDate ?? "",
          },
        );
        await insertNotification(
          {
            userId: f.ownerId,
            orgId: f.orgId,
            type: "deadline_approaching" as const,
            entityType: "finding",
            entityId: f.id,
            title: text.title,
            message: text.message,
            channel: "both" as const,
            templateKey: "audit_finding_deadline",
            templateData: {
              findingId: f.id,
              title: f.title,
              severity: f.severity,
              status: f.status,
              remediationDueDate: f.remediationDueDate,
              daysDiff,
              overdue,
              auditId: f.auditId,
              bodyKey: text.bodyKey,
              bodyParams: text.bodyParams,
            },
            createdAt: now,
            updatedAt: now,
          },
          { job: "audit-remediation-deadline-monitor" },
        );
        notifiedFindings++;
      } catch (err) {
        log.error(
          "[cron:audit-remediation-deadline-monitor] Failed for finding",
          {
            findingId: f.id,
            err,
          },
        );
      }
    }

    return {
      processed: overdueItems.length + overdueFindings.length,
      notifiedChecklistItems,
      notifiedFindings,
    };
  },
);
