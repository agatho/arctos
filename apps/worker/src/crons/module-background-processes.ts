// [OP-368] The seven module background processes that had no implementation.
//
// module_definition publishes them as background processes of their modules,
// and apps/worker/src/lib/module-aware-cron.ts exposed each under
// POST /crons/modules/<name>. Since WP9 they threw NotImplementedEvidenceError
// (before that they answered success and did nothing). Each one now does what
// its name says and notifies the person who has to act, through
// insertNotification, so a reminder whose condition stays true is not
// repeated every run (weekly dedupe, daily for escalations).
//
//   kri-threshold-check     KRI in red with alerts on -> owner of its risk
//   control-test-reminders  planned control test due within 7 days or
//                           overdue -> tester
//   isms-review-cycle       no completed management review in the last
//                           11 months -> admins and CISOs of the org
//   bcms-test-scheduler     approved/published BCP never tested or not
//                           tested for 12 months -> BC manager; exercise
//                           planned within 14 days -> exercise lead
//   dpia-review-reminders   DPIA review date within 14 days or passed ->
//                           its creator
//   consent-expiry-check    consent type whose validity (GDPR Art. 7) was
//                           never assessed or not for 12 months -> DPOs
//   audit-plan-reminders    planned audit starting within 14 days -> lead
//                           auditor; start passed while still planned ->
//                           escalation to the lead auditor
//
// Every query filters soft-deleted rows. The worker reads across
// organisations, like the other reminder jobs.
//
// Scheduled once a day as "module-background-processes" (job-registry.ts),
// which runs all seven; POST /crons/modules/<name> still runs one of them.

import { db } from "@grc/db";
import { sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { reportJobError } from "../lib/job-runtime";
import { insertNotification } from "../lib/notify";

interface ProcessResult {
  processed: number;
  notified: number;
}

type Row = Record<string, unknown>;

async function rows(query: ReturnType<typeof sql>): Promise<Row[]> {
  return (await db.execute(query)) as unknown as Row[];
}

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const day = (v: unknown) => str(v).slice(0, 10);

async function notifyEach(
  job: string,
  items: Row[],
  build: (row: Row) => Parameters<typeof insertNotification>[0] | null,
): Promise<ProcessResult> {
  let notified = 0;
  for (const row of items) {
    try {
      const values = build(row);
      if (values && (await insertNotification(values, { job }))) notified++;
    } catch (err) {
      reportJobError({ job, scope: "entry" }, err);
    }
  }
  return { processed: items.length, notified };
}

export const processKriThresholdCheck = withCronInstrumentation(
  "kri-threshold-check",
  async (): Promise<ProcessResult> => {
    const items = await rows(sql`
      SELECT k.id, k.org_id, k.name, k.current_value, k.threshold_red, k.unit,
             r.owner_id, r.title AS risk_title
        FROM kri k
        JOIN risk r ON r.id = k.risk_id AND r.deleted_at IS NULL
       WHERE k.deleted_at IS NULL
         AND k.alert_enabled = true
         AND k.current_alert_status = 'red'
         AND r.owner_id IS NOT NULL`);
    return notifyEach("kri-threshold-check", items, (k) => ({
      userId: str(k.owner_id),
      orgId: str(k.org_id),
      type: "escalation",
      entityType: "kri",
      entityId: str(k.id),
      title: `KRI in red: ${str(k.name)}`,
      message: `The indicator "${str(k.name)}" of risk "${str(k.risk_title)}" stands at ${str(k.current_value)}${k.unit ? " " + str(k.unit) : ""}, at or beyond its red threshold (${str(k.threshold_red)}).`,
      channel: "both",
      templateKey: "kri_threshold_breach",
      templateData: {
        bodyKey: "kri_threshold_breach",
        bodyParams: {
          kriName: str(k.name),
          riskTitle: str(k.risk_title),
          value: [str(k.current_value), str(k.unit)].filter(Boolean).join(" "),
          threshold: str(k.threshold_red),
        },
      },
    }));
  },
);

export const processControlTestReminders = withCronInstrumentation(
  "control-test-reminders",
  async (): Promise<ProcessResult> => {
    const items = await rows(sql`
      SELECT t.id, t.org_id, t.tester_id, t.test_date, c.title AS control_title,
             (t.test_date::date < CURRENT_DATE) AS overdue
        FROM control_test t
        JOIN control c ON c.id = t.control_id AND c.deleted_at IS NULL
       WHERE t.deleted_at IS NULL
         AND t.status = 'planned'
         AND t.tester_id IS NOT NULL
         AND t.test_date IS NOT NULL
         AND t.test_date::date <= CURRENT_DATE + 7`);
    return notifyEach("control-test-reminders", items, (t) => ({
      userId: str(t.tester_id),
      orgId: str(t.org_id),
      type: t.overdue ? "escalation" : "deadline_approaching",
      entityType: "control_test",
      entityId: str(t.id),
      title: t.overdue
        ? `Control test overdue: ${str(t.control_title)}`
        : `Control test due: ${str(t.control_title)}`,
      message: t.overdue
        ? `The test of "${str(t.control_title)}" was planned for ${day(t.test_date)} and has not been started.`
        : `The test of "${str(t.control_title)}" is planned for ${day(t.test_date)}.`,
      channel: "both",
      templateKey: "control_test_due",
      templateData: {
        bodyKey: t.overdue ? "control_test_overdue" : "control_test_due",
        bodyParams: {
          controlTitle: str(t.control_title),
          testDate: day(t.test_date),
        },
      },
    }));
  },
);

export const processIsmsReviewCycle = withCronInstrumentation(
  "isms-review-cycle",
  async (): Promise<ProcessResult> => {
    const items = await rows(sql`
      WITH last_review AS (
        SELECT org_id, max(review_date) AS last_date
          FROM management_review
         WHERE status = 'completed'
         GROUP BY org_id
      )
      SELECT o.id AS org_id, lr.last_date, uor.user_id
        FROM organization o
        JOIN module_config mc ON mc.org_id = o.id AND mc.module_key = 'isms'
                             AND mc.ui_status = 'enabled'
        LEFT JOIN last_review lr ON lr.org_id = o.id
        JOIN user_organization_role uor ON uor.org_id = o.id
                                       AND uor.deleted_at IS NULL
                                       AND uor.role IN ('admin', 'ciso')
       WHERE o.deleted_at IS NULL
         AND (lr.last_date IS NULL OR lr.last_date::date < CURRENT_DATE - INTERVAL '11 months')`);
    return notifyEach("isms-review-cycle", items, (r) => ({
      userId: str(r.user_id),
      orgId: str(r.org_id),
      type: "deadline_approaching",
      entityType: "management_review",
      entityId: null,
      title: "ISMS management review due",
      message: r.last_date
        ? `The last completed management review dates from ${day(r.last_date)}. ISO 27001 clause 9.3 expects one at planned intervals, at least once a year.`
        : "No management review has been completed yet. ISO 27001 clause 9.3 expects one at planned intervals, at least once a year.",
      channel: "both",
      templateKey: "isms_management_review_due",
      templateData: r.last_date
        ? {
            bodyKey: "isms_management_review_due",
            bodyParams: { lastDate: day(r.last_date) },
          }
        : { bodyKey: "isms_management_review_none", bodyParams: {} },
    }));
  },
);

export const processBcmsTestScheduler = withCronInstrumentation(
  "bcms-test-scheduler",
  async (): Promise<ProcessResult> => {
    const plans = await rows(sql`
      SELECT id, org_id, title, bc_manager_id, last_tested_date, next_review_date
        FROM bcp
       WHERE deleted_at IS NULL
         AND status IN ('approved', 'published')
         AND bc_manager_id IS NOT NULL
         AND (last_tested_date IS NULL
              OR last_tested_date::date < CURRENT_DATE - INTERVAL '12 months')`);
    const exercises = await rows(sql`
      SELECT id, org_id, title, exercise_type, planned_date, exercise_lead_id
        FROM bc_exercise
       WHERE status IN ('planned', 'preparation')
         AND exercise_lead_id IS NOT NULL
         AND planned_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 14`);
    const a = await notifyEach("bcms-test-scheduler", plans, (p) => ({
      userId: str(p.bc_manager_id),
      orgId: str(p.org_id),
      type: "deadline_approaching",
      entityType: "bcp",
      entityId: str(p.id),
      title: `BCP test due: ${str(p.title)}`,
      message: p.last_tested_date
        ? `The plan "${str(p.title)}" was last tested on ${day(p.last_tested_date)}; it should be exercised at least once a year (ISO 22301 clause 8.5).`
        : `The plan "${str(p.title)}" has never been tested (ISO 22301 clause 8.5).`,
      channel: "both",
      templateKey: "bcp_review_due",
      templateData: {
        bcpTitle: str(p.title),
        lastReviewed: day(p.last_tested_date),
        nextReviewDate: day(p.next_review_date),
        bodyKey: p.last_tested_date ? "bcp_test_due" : "bcp_test_never",
        bodyParams: {
          planTitle: str(p.title),
          lastTestedDate: day(p.last_tested_date),
        },
      },
    }));
    const b = await notifyEach("bcms-test-scheduler", exercises, (e) => ({
      userId: str(e.exercise_lead_id),
      orgId: str(e.org_id),
      type: "deadline_approaching",
      entityType: "bc_exercise",
      entityId: str(e.id),
      title: `Exercise upcoming: ${str(e.title)}`,
      message: `The exercise "${str(e.title)}" is planned for ${day(e.planned_date)}.`,
      channel: "both",
      templateKey: "exercise_reminder",
      templateData: {
        exerciseTitle: str(e.title),
        exerciseType: str(e.exercise_type),
        plannedDate: day(e.planned_date),
        bodyKey: "exercise_upcoming",
        bodyParams: {
          exerciseTitle: str(e.title),
          plannedDate: day(e.planned_date),
        },
      },
    }));
    return {
      processed: a.processed + b.processed,
      notified: a.notified + b.notified,
    };
  },
);

export const processDpiaReviewReminders = withCronInstrumentation(
  "dpia-review-reminders",
  async (): Promise<ProcessResult> => {
    const items = await rows(sql`
      SELECT id, org_id, title, created_by, next_review_date,
             (next_review_date::date < CURRENT_DATE) AS overdue
        FROM dpia
       WHERE deleted_at IS NULL
         AND status IN ('completed', 'approved')
         AND created_by IS NOT NULL
         AND next_review_date IS NOT NULL
         AND next_review_date::date <= CURRENT_DATE + 14`);
    return notifyEach("dpia-review-reminders", items, (d) => ({
      userId: str(d.created_by),
      orgId: str(d.org_id),
      type: d.overdue ? "escalation" : "deadline_approaching",
      entityType: "dpia",
      entityId: str(d.id),
      title: d.overdue
        ? `DPIA review overdue: ${str(d.title)}`
        : `DPIA review due: ${str(d.title)}`,
      message: `The DPIA "${str(d.title)}" is due for review on ${day(d.next_review_date)} (GDPR Art. 35(11)).`,
      channel: "both",
      templateKey: "dpia_review_due",
      templateData: {
        bodyKey: d.overdue ? "dpia_review_overdue" : "dpia_review_due",
        bodyParams: {
          dpiaTitle: str(d.title),
          reviewDate: day(d.next_review_date),
        },
      },
    }));
  },
);

export const processConsentExpiryCheck = withCronInstrumentation(
  "consent-expiry-check",
  async (): Promise<ProcessResult> => {
    const items = await rows(sql`
      SELECT ct.id, ct.org_id, ct.name, ct.validity_assessed_at, uor.user_id
        FROM consent_type ct
        JOIN user_organization_role uor ON uor.org_id = ct.org_id
                                       AND uor.deleted_at IS NULL
                                       AND uor.role = 'dpo'
       WHERE ct.active_consents > 0
         AND (ct.validity_assessed_at IS NULL
              OR ct.validity_assessed_at < now() - INTERVAL '12 months')`);
    return notifyEach("consent-expiry-check", items, (c) => ({
      userId: str(c.user_id),
      orgId: str(c.org_id),
      type: "deadline_approaching",
      entityType: "consent_type",
      entityId: str(c.id),
      title: `Consent validity review due: ${str(c.name)}`,
      message: c.validity_assessed_at
        ? `The validity of consent "${str(c.name)}" (freely given, specific, informed, unambiguous; GDPR Art. 7) was last assessed on ${day(c.validity_assessed_at)}.`
        : `The validity of consent "${str(c.name)}" (freely given, specific, informed, unambiguous; GDPR Art. 7) has never been assessed, while consents are active.`,
      channel: "both",
      templateKey: "consent_validity_review_due",
      templateData: {
        bodyKey: c.validity_assessed_at
          ? "consent_validity_review_due"
          : "consent_validity_never_assessed",
        bodyParams: {
          consentName: str(c.name),
          assessedDate: day(c.validity_assessed_at),
        },
      },
    }));
  },
);

export const processAuditPlanReminders = withCronInstrumentation(
  "audit-plan-reminders",
  async (): Promise<ProcessResult> => {
    const items = await rows(sql`
      SELECT id, org_id, title, audit_type, planned_start, planned_end,
             lead_auditor_id, (planned_start::date < CURRENT_DATE) AS overdue
        FROM audit
       WHERE deleted_at IS NULL
         AND status = 'planned'
         AND lead_auditor_id IS NOT NULL
         AND planned_start IS NOT NULL
         AND planned_start::date <= CURRENT_DATE + 14`);
    return notifyEach("audit-plan-reminders", items, (a) => ({
      userId: str(a.lead_auditor_id),
      orgId: str(a.org_id),
      type: a.overdue ? "escalation" : "deadline_approaching",
      entityType: "audit",
      entityId: str(a.id),
      title: a.overdue
        ? `Audit not started: ${str(a.title)}`
        : `Audit starts soon: ${str(a.title)}`,
      message: a.overdue
        ? `The audit "${str(a.title)}" was planned to start on ${day(a.planned_start)} and is still in status planned.`
        : `The audit "${str(a.title)}" is planned to start on ${day(a.planned_start)}.`,
      channel: "both",
      templateKey: "audit_scheduled",
      templateData: {
        auditName: str(a.title),
        auditType: str(a.audit_type),
        plannedStart: day(a.planned_start),
        plannedEnd: day(a.planned_end),
        bodyKey: a.overdue ? "audit_not_started" : "audit_starts_soon",
        bodyParams: {
          auditTitle: str(a.title),
          plannedStart: day(a.planned_start),
        },
      },
    }));
  },
);

/** The daily scheduled run: all seven, each reported on its own. */
export const processModuleBackgroundProcesses = withCronInstrumentation(
  "module-background-processes",
  async (): Promise<ProcessResult> => {
    const total: ProcessResult = { processed: 0, notified: 0 };
    for (const run of [
      processKriThresholdCheck,
      processControlTestReminders,
      processIsmsReviewCycle,
      processBcmsTestScheduler,
      processDpiaReviewReminders,
      processConsentExpiryCheck,
      processAuditPlanReminders,
    ]) {
      const r = (await run()) as ProcessResult | undefined;
      total.processed += r?.processed ?? 0;
      total.notified += r?.notified ?? 0;
    }
    return total;
  },
);
