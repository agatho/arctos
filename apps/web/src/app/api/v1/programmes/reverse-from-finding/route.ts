// POST /api/v1/programmes/reverse-from-finding
//
// Reverse programme: takes an existing audit finding (or nonconformity) and
// creates a mini programme journey for its structured remediation.
//
// Use case: a stage 2 audit reports "Major NC #4: awareness training did not
// reach all employees" → the system creates a three-step programme at once:
//   1. Root cause analysis (5 whys)
//   2. Implement the corrective action + effectiveness test
//   3. Verify effectiveness + have the nonconformity closed
//
// [OP-533] The texts come from the message catalogue
// (serverOutput.records.programmeRemediation): phases, steps and subtasks in
// English and German like a template's; the programme's own name and
// description, and the link note, in the organisation's language (they have
// no second column).
//
// Body: { findingId, findingTitle, severity, dueInDays?, ownerId? }

import {
  db,
  programmeJourney,
  programmeJourneyPhase,
  programmeJourneyStep,
  programmeJourneySubtask,
  programmeStepLink,
  programmeJourneyEvent,
  programmeTemplate,
  finding,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { withAuth, withAuditContext } from "@/lib/api";
import { eq, and, isNull, asc } from "drizzle-orm";
import { z } from "zod";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { log } from "@/lib/logger";
import { outputTranslator } from "@/lib/output-i18n";
import { organisationLocale } from "@/lib/output-locale";

const TEXTS = "serverOutput.records.programmeRemediation";

const reverseSchema = z.object({
  findingId: z.string().guid().optional(),
  findingTitle: z.string().min(2).max(300),
  severity: z.enum(["major", "minor", "observation"]).default("minor"),
  dueInDays: z.number().int().min(1).max(365).optional(),
  ownerId: z.string().guid().optional(),
  description: z.string().max(5000).optional(),
});

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager", "auditor");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("programme", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = reverseSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 },
    );
  }

  // Severity → defaults
  const dueInDays =
    parsed.data.dueInDays ??
    (parsed.data.severity === "major"
      ? 30
      : parsed.data.severity === "minor"
        ? 90
        : 180);
  const today = new Date();
  const targetDate = new Date(today);
  targetDate.setUTCDate(targetDate.getUTCDate() + dueInDays);

  // Use first available ISMS template as sentinel for FK
  const [tpl] = await db
    .select({ id: programmeTemplate.id, msType: programmeTemplate.msType })
    .from(programmeTemplate)
    .where(
      and(
        eq(programmeTemplate.isActive, true),
        isNull(programmeTemplate.deprecatedAt),
      ),
    )
    .orderBy(asc(programmeTemplate.createdAt))
    .limit(1);
  if (!tpl) {
    return Response.json(
      { error: "Need at least one programme template as sentinel" },
      { status: 500 },
    );
  }

  // [OP-533] Phase, step and subtask texts in both languages; the
  // programme's own name and description in the organisation's.
  const tEn = outputTranslator("en", TEXTS);
  const tDe = outputTranslator("de", TEXTS);
  const tOrg = outputTranslator(await organisationLocale(ctx.orgId), TEXTS);
  const journeyName = tOrg("journeyName", {
    title: parsed.data.findingTitle,
  }).slice(0, 200);

  // FK sentinels — phase + step both need NOT NULL FK to template tables.
  // Reverse-Journeys have no real template context, so we reuse any existing
  // template_phase_id / template_step_id from the org as a sentinel value.
  const phaseSentinelRows = await db
    .select({ id: programmeJourneyPhase.templatePhaseId })
    .from(programmeJourneyPhase)
    .where(eq(programmeJourneyPhase.orgId, ctx.orgId))
    .limit(1);
  const sentinelTplPhaseId = phaseSentinelRows[0]?.id;
  if (!sentinelTplPhaseId) {
    return Response.json(
      {
        error:
          "Cannot create reverse journey: no existing journey phase in org (need any template_phase as FK sentinel — create at least one normal journey first)",
      },
      { status: 500 },
    );
  }

  const result = await withAuditContext(ctx, async () => {
    // Create journey
    const [journey] = await db
      .insert(programmeJourney)
      .values({
        orgId: ctx.orgId,
        templateId: tpl.id,
        templateCode: "reverse-finding-mini",
        templateVersion: "1.0",
        msType: tpl.msType,
        name: journeyName,
        description:
          parsed.data.description ??
          tOrg("journeyDescription", {
            title: parsed.data.findingTitle,
            severity: {
              major: tOrg("severity.major"),
              minor: tOrg("severity.minor"),
              observation: tOrg("severity.observation"),
            }[parsed.data.severity],
          }),
        status: "active",
        progressPercent: "0",
        ownerId: parsed.data.ownerId ?? ctx.userId,
        startedAt: today.toISOString().slice(0, 10),
        targetCompletionDate: targetDate.toISOString().slice(0, 10),
        metadata: {
          source: "reverse-from-finding",
          findingId: parsed.data.findingId,
          findingTitle: parsed.data.findingTitle,
          severity: parsed.data.severity,
        },
        createdBy: ctx.userId,
        updatedBy: ctx.userId,
      })
      .returning();

    // Create one phase: "Remediation"
    const [phase] = await db
      .insert(programmeJourneyPhase)
      .values({
        orgId: ctx.orgId,
        journeyId: journey.id,
        templatePhaseId: sentinelTplPhaseId,
        code: "remediation",
        sequence: 0,
        name: tEn("phase"),
        nameDe: tDe("phase"),
        pdcaPhase: "act",
        status: "in_progress",
        progressPercent: "0",
        plannedStartDate: today.toISOString().slice(0, 10),
        plannedEndDate: targetDate.toISOString().slice(0, 10),
      })
      .returning();

    // Use first template_step_id as FK sentinel
    const stepInsert = async (
      sequence: number,
      code: string,
      texts: {
        name: string;
        nameDe: string;
        description: string;
        descriptionDe: string;
      },
      durationDays: number,
      sentinelTemplateStepId: string,
    ) => {
      const due = new Date(today);
      due.setUTCDate(due.getUTCDate() + durationDays);
      const [step] = await db
        .insert(programmeJourneyStep)
        .values({
          orgId: ctx.orgId,
          journeyId: journey.id,
          phaseId: phase.id,
          templateStepId: sentinelTemplateStepId,
          code,
          sequence,
          ...texts,
          status: "pending",
          ownerId: parsed.data.ownerId ?? ctx.userId,
          dueDate: due.toISOString().slice(0, 10),
          evidenceLinks: [],
          targetModuleLink: { module: "isms", route: "/isms/nonconformities" },
          requiredEvidenceCount: 1,
          isMilestone: code === "RC-3",
          isMandatory: true,
          metadata: { custom: true, source: "reverse-from-finding" },
          updatedBy: ctx.userId,
        })
        .returning();
      return step;
    };

    // Need a sentinel template_step_id — get from template
    // Fallback: use template_id itself? No, programme_template_step is required.
    // Approach: query for any template step
    const sentinelRows = await db
      .select({ id: programmeJourneyStep.templateStepId })
      .from(programmeJourneyStep)
      .where(eq(programmeJourneyStep.orgId, ctx.orgId))
      .limit(1);
    const sentinelTplStepId = sentinelRows[0]?.id;
    if (!sentinelTplStepId) {
      throw new Error(
        "Cannot create reverse journey: no existing journey step in org (need any template_step as FK sentinel — create at least one normal journey first)",
      );
    }

    const step1 = await stepInsert(
      0,
      "RC-1",
      {
        name: tEn("rootCause.name"),
        nameDe: tDe("rootCause.name"),
        description: tEn("rootCause.description"),
        descriptionDe: tDe("rootCause.description"),
      },
      Math.max(7, Math.floor(dueInDays / 4)),
      sentinelTplStepId,
    );
    await db.insert(programmeJourneySubtask).values([
      {
        orgId: ctx.orgId,
        journeyStepId: step1.id,
        sequence: 1,
        title: tEn("fiveWhy.title"),
        titleDe: tDe("fiveWhy.title"),
        description: tEn("fiveWhy.description"),
        descriptionDe: tDe("fiveWhy.description"),
        status: "pending",
      },
      {
        orgId: ctx.orgId,
        journeyStepId: step1.id,
        sequence: 2,
        title: tEn("documentRootCause.title"),
        titleDe: tDe("documentRootCause.title"),
        description: tEn("documentRootCause.description"),
        descriptionDe: tDe("documentRootCause.description"),
        status: "pending",
        deliverableType: "evidence",
      },
    ]);

    const step2 = await stepInsert(
      1,
      "RC-2",
      {
        name: tEn("correction.name"),
        nameDe: tDe("correction.name"),
        description: tEn("correction.description"),
        descriptionDe: tDe("correction.description"),
      },
      Math.max(14, Math.floor(dueInDays / 2)),
      sentinelTplStepId,
    );
    await db.insert(programmeJourneySubtask).values([
      {
        orgId: ctx.orgId,
        journeyStepId: step2.id,
        sequence: 1,
        title: tEn("designMeasure.title"),
        titleDe: tDe("designMeasure.title"),
        description: tEn("designMeasure.description"),
        descriptionDe: tDe("designMeasure.description"),
        status: "pending",
      },
      {
        orgId: ctx.orgId,
        journeyStepId: step2.id,
        sequence: 2,
        title: tEn("implementMeasure.title"),
        titleDe: tDe("implementMeasure.title"),
        description: tEn("implementMeasure.description"),
        descriptionDe: tDe("implementMeasure.description"),
        status: "pending",
        deliverableType: "control",
      },
      {
        orgId: ctx.orgId,
        journeyStepId: step2.id,
        sequence: 3,
        title: tEn("firstTest.title"),
        titleDe: tDe("firstTest.title"),
        description: tEn("firstTest.description"),
        descriptionDe: tDe("firstTest.description"),
        status: "pending",
        deliverableType: "evidence",
      },
    ]);

    const step3 = await stepInsert(
      2,
      "RC-3",
      {
        name: tEn("verification.name"),
        nameDe: tDe("verification.name"),
        description: tEn("verification.description"),
        descriptionDe: tDe("verification.description"),
      },
      dueInDays,
      sentinelTplStepId,
    );
    await db.insert(programmeJourneySubtask).values([
      {
        orgId: ctx.orgId,
        journeyStepId: step3.id,
        sequence: 1,
        title: tEn("verificationAudit.title"),
        titleDe: tDe("verificationAudit.title"),
        description: tEn("verificationAudit.description"),
        descriptionDe: tDe("verificationAudit.description"),
        status: "pending",
        deliverableType: "evidence",
      },
      {
        orgId: ctx.orgId,
        journeyStepId: step3.id,
        sequence: 2,
        title: tEn("closeNc.title"),
        titleDe: tDe("closeNc.title"),
        description: tEn("closeNc.description"),
        descriptionDe: tDe("closeNc.description"),
        status: "pending",
      },
    ]);

    // If findingId given, create a step-link from RC-3 to the NC
    if (parsed.data.findingId) {
      await db.insert(programmeStepLink).values({
        orgId: ctx.orgId,
        journeyStepId: step3.id,
        targetKind: "finding",
        targetId: parsed.data.findingId,
        targetLabel: parsed.data.findingTitle,
        linkType: "deliverable",
        notes: tOrg("linkNote"),
        createdBy: ctx.userId,
      });
    }

    await db.insert(programmeJourneyEvent).values({
      orgId: ctx.orgId,
      journeyId: journey.id,
      eventType: "journey.reverse_created",
      actorId: ctx.userId,
      payload: {
        sourceFindingId: parsed.data.findingId,
        severity: parsed.data.severity,
        dueInDays,
      },
    });

    return { journey, stepIds: [step1.id, step2.id, step3.id] };
  });

  // Auto-update the finding status to "in_remediation" if currently
  // "identified", so the link between the audit module and the cockpit is
  // visible in the audit workflow too.
  let findingUpdated = false;
  if (parsed.data.findingId) {
    try {
      const updated = await db
        .update(finding)
        .set({
          status: "in_remediation",
          updatedAt: new Date(),
          updatedBy: ctx.userId,
        })
        .where(
          and(
            eq(finding.id, parsed.data.findingId),
            eq(finding.orgId, ctx.orgId),
            eq(finding.status, "identified"),
          ),
        )
        .returning({ id: finding.id });
      findingUpdated = updated.length > 0;
    } catch (err) {
      log.error("[reverse-from-finding] finding status update failed", {
        err,
      });
    }
  }

  return Response.json(
    { data: { ...result, findingUpdated } },
    { status: 201 },
  );
});
