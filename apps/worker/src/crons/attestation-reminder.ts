// [OP-487] Cron job: reminders and overdue notices for attestation
// campaigns.
//
// Daily. For every active campaign (not one of the policy campaigns that
// migration 0513 converted into distributions):
//   * each open answer gets a reminder on the campaign's reminder days
//     before the due date (`reminder_days`, default 7, 3, 1) and one
//     overdue notice after it — `attestation_response.reminder_sent_at`
//     records the last notice, so a re-run on the same day sends nothing;
//   * the campaign owner is told once, after the due date, how many answers
//     are still open (`attestation_campaign.overdue_notified_at`).
// Until now `reminder_days` was stored and never read.

import {
  db,
  attestationCampaign,
  attestationResponse,
  organization,
} from "@grc/db";
import { attestationReminderDue } from "@grc/shared";
import {
  DEFAULT_TIME_ZONE,
  calendarDayIn,
  resolveTimeZone,
} from "@grc/shared/locales";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { createRunReport } from "../lib/job-runtime";
import { insertNotification } from "../lib/notify";
import { withOrgContext } from "../lib/org-context";

const JOB = "attestation-reminder";

// [OP-506] The due date is a day in the organisation's zone; "today" and the
// day of the last reminder are read in that zone (calendarDayIn). A fixed
// zone sent the reminder a day early or late elsewhere.
const zonedDate = calendarDayIn;

export const processAttestationReminder = withCronInstrumentation(
  JOB,
  async () => {
    const report = createRunReport(JOB);
    const now = new Date();
    let reminders = 0;
    let overdue = 0;
    let ownerNotices = 0;

    const campaigns = await db
      .select()
      .from(attestationCampaign)
      .where(
        and(
          eq(attestationCampaign.status, "active"),
          isNull(attestationCampaign.convertedToDistributionAt),
        ),
      );

    const orgIds = [...new Set(campaigns.map((c) => c.orgId))];
    const zones = new Map(
      orgIds.length === 0
        ? []
        : (
            await db
              .select({ id: organization.id, timeZone: organization.timeZone })
              .from(organization)
              .where(inArray(organization.id, orgIds))
          ).map((o) => [o.id, resolveTimeZone(o.timeZone)] as const),
    );

    for (const campaign of campaigns) {
      const timeZone = zones.get(campaign.orgId) ?? DEFAULT_TIME_ZONE;
      const today = zonedDate(now, timeZone);
      try {
        await withOrgContext(campaign.orgId, async (tx) => {
          const open = await tx
            .select({
              id: attestationResponse.id,
              userId: attestationResponse.userId,
              reminderSentAt: attestationResponse.reminderSentAt,
            })
            .from(attestationResponse)
            .where(
              and(
                eq(attestationResponse.campaignId, campaign.id),
                eq(attestationResponse.response, "pending"),
              ),
            );

          for (const r of open) {
            const kind = attestationReminderDue({
              dueDate: campaign.dueDate,
              today,
              reminderDays: campaign.reminderDays ?? [7, 3, 1],
              lastSentOn: r.reminderSentAt
                ? zonedDate(r.reminderSentAt, timeZone)
                : null,
            });
            if (!kind) continue;
            const bodyKey =
              kind === "reminder"
                ? "attestation_reminder"
                : "attestation_overdue";
            await insertNotification(
              {
                userId: r.userId,
                orgId: campaign.orgId,
                type:
                  kind === "reminder" ? "deadline_approaching" : "escalation",
                entityType: "attestation_campaign",
                entityId: campaign.id,
                title:
                  kind === "reminder"
                    ? `Reminder: attestation due — ${campaign.name}`
                    : `Attestation overdue — ${campaign.name}`,
                message: `Due ${campaign.dueDate}.`,
                channel: "both",
                templateKey: "policy_reminder",
                templateData: {
                  bodyKey,
                  bodyParams: {
                    campaignName: campaign.name,
                    dueDate: campaign.dueDate,
                  },
                  policyTitle: campaign.name,
                  deadline: campaign.dueDate,
                  campaignId: campaign.id,
                },
              },
              { job: JOB, dedupeKey: `${JOB}:${kind}:${r.id}:${today}`, tx },
            );
            await tx
              .update(attestationResponse)
              .set({ reminderSentAt: now })
              .where(eq(attestationResponse.id, r.id));
            if (kind === "reminder") reminders += 1;
            else overdue += 1;
          }

          if (
            open.length > 0 &&
            campaign.dueDate < today &&
            !campaign.overdueNotifiedAt &&
            campaign.createdBy
          ) {
            await insertNotification(
              {
                userId: campaign.createdBy,
                orgId: campaign.orgId,
                type: "escalation",
                entityType: "attestation_campaign",
                entityId: campaign.id,
                title: `Attestations still open after the due date — ${campaign.name}`,
                message: `${open.length} open.`,
                channel: "both",
                templateKey: "policy_reminder",
                templateData: {
                  bodyKey: "attestation_overdue_owner",
                  bodyParams: {
                    campaignName: campaign.name,
                    dueDate: campaign.dueDate,
                    count: open.length,
                  },
                  policyTitle: campaign.name,
                  deadline: campaign.dueDate,
                  campaignId: campaign.id,
                },
              },
              { job: JOB, dedupeKey: `${JOB}:owner:${campaign.id}`, tx },
            );
            await tx
              .update(attestationCampaign)
              .set({ overdueNotifiedAt: now })
              .where(eq(attestationCampaign.id, campaign.id));
            ownerNotices += 1;
          }
        });
      } catch (err) {
        report.fail(`attestation campaign ${campaign.id}`, err);
      }
    }

    return report.toResult({
      processed: campaigns.length,
      reminders,
      overdue,
      ownerNotices,
    });
  },
);
