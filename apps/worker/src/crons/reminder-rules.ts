// [OP-470] Cron job: reminder rules.
//
// Evaluates every active `reminder_rule` once a day. A rule says "N days
// before / after this date field of these records" (or "no change for N
// days"); `findReminderCandidates` returns the records whose date hits that
// threshold TODAY, so each record is reminded exactly once per threshold —
// not on every day of a window.
//
// Channels:
//   in_app / email  a notification to the record's owner (the registry's
//                   owner column); records without an owner are skipped
//   slack / teams   one message per rule and run, listing the records, to
//                   the organisation's active integrations of that provider
//                   that subscribe to `reminder.triggered`
//
// `last_executed` is stamped after a successful run, and a rule that already
// ran today is skipped, so a manual re-trigger of the job does not repeat
// reminders.

import { db, findReminderCandidates, reminderRule } from "@grc/db";
import {
  interpolateReminderTemplate,
  REMINDER_CHANNELS,
  REMINDER_CONDITION_TYPES,
  workflowEntityTypeSchema,
  type ReminderChannel,
  type ReminderConditionType,
  type WorkflowEntityType,
} from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { createRunReport } from "../lib/job-runtime";
import { withOrgContext } from "../lib/org-context";
import { insertNotification } from "../lib/notify";
import { postMessagingEvent } from "../lib/messaging";

const JOB = "reminder-rules";

interface RuleDefinition {
  entityType: WorkflowEntityType;
  conditionType: ReminderConditionType;
  conditionField: string;
  conditionValue: number;
  channel: ReminderChannel;
}

/** The stored rule as a definition the job can run, or null. */
function ruleDefinition(
  rule: typeof reminderRule.$inferSelect,
): RuleDefinition | null {
  const entityType = workflowEntityTypeSchema.safeParse(rule.entityType);
  if (!entityType.success) return null;
  if (
    !(REMINDER_CONDITION_TYPES as readonly string[]).includes(
      rule.conditionType,
    )
  ) {
    return null;
  }
  if (!(REMINDER_CHANNELS as readonly string[]).includes(rule.channel))
    return null;
  if (rule.conditionValue < 0 || rule.conditionValue > 365) return null;
  return {
    entityType: entityType.data,
    conditionType: rule.conditionType as ReminderConditionType,
    conditionField: rule.conditionField,
    conditionValue: rule.conditionValue,
    channel: rule.channel as ReminderChannel,
  };
}

// Kept as a lookup table of body keys so the worker's body-key test
// (tests/mail-body-keys-known.test.ts) checks each key's placeholders
// against the params forwarded below.
const CONDITION_BODY = {
  days_before_due: {
    bodyKey: "reminder_rule_due",
  },
  days_overdue: {
    bodyKey: "reminder_rule_overdue",
  },
  no_activity: {
    bodyKey: "reminder_rule_inactive",
  },
} as const;

interface ReminderRulesResult {
  processed: number;
  skipped: number;
  matched: number;
  notified: number;
  posted: number;
}

export const processReminderRules = withCronInstrumentation(JOB, async () => {
  const report = createRunReport(JOB);
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const result: ReminderRulesResult = {
    processed: 0,
    skipped: 0,
    matched: 0,
    notified: 0,
    posted: 0,
  };

  const rules = await db
    .select()
    .from(reminderRule)
    .where(eq(reminderRule.isActive, true));

  for (const rule of rules) {
    if (
      rule.lastExecuted &&
      rule.lastExecuted.toISOString().slice(0, 10) === today
    ) {
      result.skipped += 1;
      continue;
    }
    const def = ruleDefinition(rule);
    if (!def) {
      report.fail(`rule ${rule.id}`, new Error("unsupported rule definition"));
      continue;
    }
    try {
      const lines: string[] = [];
      await withOrgContext(rule.orgId, async (tx) => {
        const candidates = await findReminderCandidates(tx, rule.orgId, def);
        result.matched += candidates.length;
        for (const c of candidates) {
          const params = {
            ruleName: rule.name,
            entityName: c.label,
            date: c.date,
            days: String(def.conditionValue),
          };
          const text = rule.template
            ? interpolateReminderTemplate(rule.template, params)
            : null;
          const condition = CONDITION_BODY[def.conditionType];
          lines.push(`• ${c.label} (${c.date})`);
          if (def.channel !== "in_app" && def.channel !== "email") continue;
          if (!c.ownerId) continue;
          const written = await insertNotification(
            {
              userId: c.ownerId,
              orgId: rule.orgId,
              type:
                def.conditionType === "days_before_due"
                  ? "deadline_approaching"
                  : "escalation",
              entityType: def.entityType,
              entityId: c.id,
              title: `${rule.name}: ${c.label}`.slice(0, 500),
              message: text ?? `${c.label} — ${c.date}`,
              channel: def.channel === "email" ? "email" : "in_app",
              templateKey: "reminder_rule_triggered",
              templateData: text
                ? {
                    bodyKey: "reminder_rule_custom",
                    bodyParams: {
                      ruleName: params.ruleName,
                      entityName: params.entityName,
                      date: params.date,
                      days: params.days,
                      text,
                    },
                  }
                : {
                    bodyKey: condition.bodyKey,
                    bodyParams: {
                      ruleName: params.ruleName,
                      entityName: params.entityName,
                      date: params.date,
                      days: params.days,
                    },
                  },
              createdAt: now,
              updatedAt: now,
            },
            {
              job: JOB,
              tx,
              dedupeKey: `reminder-rule|${rule.id}|${c.id}|${today}`,
            },
          );
          if (written) result.notified += 1;
        }
        await tx
          .update(reminderRule)
          .set({ lastExecuted: now })
          .where(
            and(
              eq(reminderRule.id, rule.id),
              eq(reminderRule.orgId, rule.orgId),
            ),
          );
      });

      if (
        (def.channel === "slack" || def.channel === "teams") &&
        lines.length > 0
      ) {
        const posted = await postMessagingEvent(
          rule.orgId,
          "reminder.triggered",
          {
            title: `${rule.name}: ${lines.length} record(s)`,
            text: lines.slice(0, 50).join("\n"),
          },
          { job: JOB, provider: def.channel },
        );
        result.posted += posted.sent;
      }
      result.processed += 1;
    } catch (err) {
      report.fail(`rule ${rule.id}`, err);
    }
  }

  return report.toResult(result);
});
