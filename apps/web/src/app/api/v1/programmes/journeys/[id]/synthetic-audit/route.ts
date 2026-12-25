// GET /api/v1/programmes/journeys/[id]/synthetic-audit?lang=de|en
//
// Synthetic auditor: simulates a stage-1 audit pass through the journey
// and generates a list of likely findings + pre-audit preparation
// items. Output: severity-categorised list with rationale.
//
// Currently rule-based (deterministic) — based on audit heuristics:
// - Steps without an owner = Minor NC
// - Steps without evidence despite requiredEvidenceCount > 0 = Major NC
// - Milestones in the past without completed = Major NC
// - Steps with blockReason = Major NC
// - Subtasks not ticked on a completed step = Observation
// - Phases without completed steps = Observation
//
// AI deepening comes in a later sprint (an LLM can find additional
// contextual findings, e.g. "documentation contradicts itself").

import {
  db,
  programmeJourney,
  programmeJourneyStep,
  programmeJourneySubtask,
  programmeStepLink,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { withAuth } from "@/lib/api";
import { eq, and, isNull, asc, inArray } from "drizzle-orm";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { resolveOutputLocale } from "@/lib/output-locale";
import { outputFormatter, outputTranslator } from "@/lib/output-i18n";
import { programmeLabel } from "@/lib/programme/output-labels";

/** [OP-497] The rule behind a finding; its texts live under this key. */
type SyntheticAuditRule =
  | "evidenceMissing"
  | "milestoneOverdue"
  | "blocked"
  | "noOwner"
  | "openSubtasks"
  | "stagnation"
  | "pacing";

interface Finding {
  severity: "major" | "minor" | "observation" | "ofi";
  category: string;
  rule: SyntheticAuditRule;
  params: Record<string, string | number>;
  title: string;
  description: string;
  stepCode?: string;
  stepId?: string;
  recommendation: string;
}

export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("programme", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;

  const [journey] = await db
    .select()
    .from(programmeJourney)
    .where(
      and(
        eq(programmeJourney.id, id),
        eq(programmeJourney.orgId, ctx.orgId),
        isNull(programmeJourney.deletedAt),
      ),
    )
    .limit(1);
  if (!journey) {
    return Response.json({ error: "Journey not found" }, { status: 404 });
  }

  const steps = await db
    .select()
    .from(programmeJourneyStep)
    .where(eq(programmeJourneyStep.journeyId, id))
    .orderBy(asc(programmeJourneyStep.sequence));

  const stepIds = steps.map((s) => s.id);
  const subs = stepIds.length
    ? await db
        .select()
        .from(programmeJourneySubtask)
        .where(inArray(programmeJourneySubtask.journeyStepId, stepIds))
    : [];
  const subsByStep = new Map<string, typeof subs>();
  for (const s of subs) {
    const list = subsByStep.get(s.journeyStepId) ?? [];
    list.push(s);
    subsByStep.set(s.journeyStepId, list);
  }

  const links = stepIds.length
    ? await db
        .select()
        .from(programmeStepLink)
        .where(inArray(programmeStepLink.journeyStepId, stepIds))
    : [];
  const linksByStep = new Map<string, typeof links>();
  for (const l of links) {
    const list = linksByStep.get(l.journeyStepId) ?? [];
    list.push(l);
    linksByStep.set(l.journeyStepId, list);
  }

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const todayStr = today.toISOString().slice(0, 10);

  // [OP-497] Titles, descriptions and recommendations were German
  // sentences built here, shown as they were in the English interface too.
  // They come from `serverOutput.sentences.syntheticAudit.<rule>` now, in
  // the requesting user's language (`lang` from the page); each finding also
  // carries its rule key and parameters.
  const locale = await resolveOutputLocale(req, ctx);
  const t = outputTranslator(locale, "serverOutput.sentences.syntheticAudit");
  const f = outputFormatter(locale);
  const stepStatus = (v: string) => programmeLabel(locale, "status.step", v);
  const findings: Finding[] = [];
  const add = (
    severity: Finding["severity"],
    category: string,
    rule: SyntheticAuditRule,
    params: Record<string, string | number>,
    step?: { code: string; id: string },
  ) => {
    findings.push({
      severity,
      category,
      rule,
      params,
      title: t(`${rule}.title`, params),
      description: t(`${rule}.description`, params),
      recommendation: t(`${rule}.recommendation`, params),
      ...(step ? { stepCode: step.code, stepId: step.id } : {}),
    });
  };

  for (const s of steps) {
    const stepLinks = linksByStep.get(s.id) ?? [];
    const evidenceLinks = stepLinks.filter((l) => l.linkType === "evidences");
    const stepSubs = subsByStep.get(s.id) ?? [];
    const step = { code: s.code, id: s.id };

    // Major: completed step without required evidence
    if (
      s.status === "completed" &&
      s.requiredEvidenceCount > 0 &&
      evidenceLinks.length < s.requiredEvidenceCount
    ) {
      add(
        "major",
        "Evidence",
        "evidenceMissing",
        {
          code: s.code,
          have: evidenceLinks.length,
          required: s.requiredEvidenceCount,
        },
        step,
      );
    }

    // Major: milestone overdue without completed
    if (
      s.isMilestone &&
      s.dueDate &&
      s.dueDate < todayStr &&
      s.status !== "completed" &&
      s.status !== "cancelled"
    ) {
      add(
        "major",
        "Schedule",
        "milestoneOverdue",
        {
          code: s.code,
          dueDate: f.day(s.dueDate),
          status: stepStatus(s.status),
        },
        step,
      );
    }

    // Major: blocked step
    if (s.status === "blocked" && s.blockReason) {
      add(
        "major",
        "Blocker",
        "blocked",
        { code: s.code, reason: s.blockReason },
        step,
      );
    }

    // Minor: step without owner
    if (
      s.status !== "completed" &&
      s.status !== "skipped" &&
      s.status !== "cancelled" &&
      !s.ownerId
    ) {
      add(
        "minor",
        "Ownership",
        "noOwner",
        { code: s.code, status: stepStatus(s.status) },
        step,
      );
    }

    // Observation: completed step with open subtasks
    if (s.status === "completed" && stepSubs.length > 0) {
      const openSubs = stepSubs.filter(
        (sub) => sub.status !== "completed" && sub.status !== "skipped",
      );
      if (openSubs.length > 0) {
        add(
          "observation",
          "Subtasks",
          "openSubtasks",
          { code: s.code, open: openSubs.length },
          step,
        );
      }
    }

    // Minor: step in_progress > 90 days without owner update
    if (s.status === "in_progress" && s.startedAt) {
      const daysSinceStart = Math.floor(
        (today.getTime() - new Date(s.startedAt).getTime()) / 86_400_000,
      );
      if (daysSinceStart > 90) {
        add(
          "minor",
          "Stagnation",
          "stagnation",
          { code: s.code, days: daysSinceStart },
          step,
        );
      }
    }
  }

  // OFI: Journey-Level
  if (steps.length > 0) {
    const completedRatio =
      steps.filter((s) => s.status === "completed").length / steps.length;
    if (completedRatio < 0.5 && journey.status === "active") {
      add("ofi", "Pacing", "pacing", {
        pct: f.number(Math.round(completedRatio * 100)),
      });
    }
  }

  // Sort by severity
  const sevOrder = { major: 0, minor: 1, observation: 2, ofi: 3 };
  findings.sort((a, b) => sevOrder[a.severity] - sevOrder[b.severity]);

  // Aggregate
  const summary = {
    major: findings.filter((f) => f.severity === "major").length,
    minor: findings.filter((f) => f.severity === "minor").length,
    observation: findings.filter((f) => f.severity === "observation").length,
    ofi: findings.filter((f) => f.severity === "ofi").length,
    total: findings.length,
    auditReadiness:
      findings.filter((f) => f.severity === "major").length === 0
        ? "READY_FOR_STAGE_1"
        : findings.filter((f) => f.severity === "major").length <= 2
          ? "READY_AFTER_REMEDIATION"
          : "NOT_READY",
  };

  return Response.json({
    data: {
      summary,
      findings,
      generatedAt: new Date().toISOString(),
    },
  });
});
