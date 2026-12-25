// Programme Cockpit — instantiating a journey from a template.
//
// Creates programme_journey plus every programme_journey_phase,
// programme_journey_step and programme_journey_subtask. Computes
// planned_start / planned_end per phase from the template sequence and the
// requested start date.
//
// [OP-533] Template texts are copied in both languages (English in `name` /
// `title` / `description`, German in the `_de` columns).

import {
  programmeJourney,
  programmeJourneyEvent,
  programmeJourneyPhase,
  programmeJourneyStep,
  programmeJourneySubtask,
  programmeTemplate,
  programmeTemplatePhase,
  programmeTemplateStep,
  programmeTemplateSubtask,
  type ProgrammeJourneyInsert,
} from "@grc/db";
import type { db as Db } from "@grc/db";
import { eq, asc, inArray } from "drizzle-orm";
import { addDays, scheduleProgramme } from "./schedule";

type DbClient = typeof Db;

export interface InstantiateInput {
  orgId: string;
  templateId: string;
  name: string;
  description?: string | null;
  ownerId?: string | null;
  sponsorId?: string | null;
  startedAt?: string | null;
  targetCompletionDate?: string | null;
  metadata?: Record<string, unknown>;
  createdBy: string;
}

export interface InstantiateResult {
  journey: typeof programmeJourney.$inferSelect;
  phaseCount: number;
  stepCount: number;
  subtaskCount: number;
}

export async function instantiateJourney(
  db: DbClient,
  input: InstantiateInput,
): Promise<InstantiateResult> {
  const [tpl] = await db
    .select()
    .from(programmeTemplate)
    .where(eq(programmeTemplate.id, input.templateId))
    .limit(1);
  if (!tpl) {
    throw new Error(`Template not found: ${input.templateId}`);
  }
  if (!tpl.isActive || tpl.deprecatedAt) {
    throw new Error(`Template ${tpl.code}@${tpl.version} is not active.`);
  }

  const tplPhases = await db
    .select()
    .from(programmeTemplatePhase)
    .where(eq(programmeTemplatePhase.templateId, tpl.id))
    .orderBy(asc(programmeTemplatePhase.sequence));

  const tplSteps = await db
    .select()
    .from(programmeTemplateStep)
    .where(eq(programmeTemplateStep.templateId, tpl.id))
    .orderBy(asc(programmeTemplateStep.sequence));

  const startISO = input.startedAt ?? new Date().toISOString().slice(0, 10);

  // [OP-509] Phase windows and step due dates from one schedule that
  // respects the steps' prerequisites (lib/programme/schedule.ts).
  const phaseCodeById = new Map(tplPhases.map((p) => [p.id, p.code]));
  const plan = scheduleProgramme(
    startISO,
    tplPhases.map((p) => ({
      code: p.code,
      durationDays: p.defaultDurationDays,
    })),
    tplSteps.map((s) => ({
      code: s.code,
      phaseCode: phaseCodeById.get(s.phaseId) ?? "",
      durationDays: s.defaultDurationDays,
      prerequisiteCodes: Array.isArray(s.prerequisiteStepCodes)
        ? (s.prerequisiteStepCodes as string[])
        : [],
    })),
  );

  // [OP-511] The target is never before the last step: the template's
  // estimate (365 days for ISO 27001) ended five days before the
  // certification step, and the forecast put the target out of reach (0 %).
  const lastDue = Object.values(plan.stepDue).reduce(
    (a, b) => (b > a ? b : a),
    startISO,
  );
  const estimated = addDays(startISO, tpl.estimatedDurationDays);

  const journeyValues: ProgrammeJourneyInsert = {
    orgId: input.orgId,
    templateId: tpl.id,
    templateCode: tpl.code,
    templateVersion: tpl.version,
    msType: tpl.msType,
    name: input.name,
    description: input.description ?? null,
    status: "planned",
    progressPercent: "0",
    ownerId: input.ownerId ?? null,
    sponsorId: input.sponsorId ?? null,
    startedAt: input.startedAt ?? null,
    targetCompletionDate:
      input.targetCompletionDate ?? (lastDue > estimated ? lastDue : estimated),
    metadata: input.metadata ?? {},
    createdBy: input.createdBy,
    updatedBy: input.createdBy,
  };

  const [journey] = await db
    .insert(programmeJourney)
    .values(journeyValues)
    .returning();

  const phaseCodeToId = new Map<string, string>();
  for (const p of tplPhases) {
    const plannedStart = plan.phaseWindow[p.code]!.start;
    const plannedEnd = plan.phaseWindow[p.code]!.end;
    const [phaseRow] = await db
      .insert(programmeJourneyPhase)
      .values({
        orgId: input.orgId,
        journeyId: journey.id,
        templatePhaseId: p.id,
        code: p.code,
        sequence: p.sequence,
        name: p.name,
        nameDe: p.nameDe,
        pdcaPhase: p.pdcaPhase,
        status: "pending",
        progressPercent: "0",
        plannedStartDate: plannedStart,
        plannedEndDate: plannedEnd,
      })
      .returning();
    phaseCodeToId.set(p.code, phaseRow.id);
  }

  const journeyStepByTemplateStepId = new Map<
    string,
    { id: string; dueDate: string }
  >();
  for (const s of tplSteps) {
    const journeyPhaseId = phaseCodeToId.get(
      tplPhases.find((p) => p.id === s.phaseId)?.code ?? "",
    );
    if (!journeyPhaseId) continue;

    const due = plan.stepDue[s.code]!;

    const [stepRow] = await db
      .insert(programmeJourneyStep)
      .values({
        orgId: input.orgId,
        journeyId: journey.id,
        phaseId: journeyPhaseId,
        templateStepId: s.id,
        code: s.code,
        sequence: s.sequence,
        name: s.name,
        nameDe: s.nameDe ?? null,
        description: s.description ?? null,
        descriptionDe: s.descriptionDe ?? null,
        isoClause: s.isoClause ?? null,
        status: "pending",
        ownerId: input.ownerId ?? null,
        dueDate: due,
        evidenceLinks: [],
        targetModuleLink: s.targetModuleLink ?? {},
        requiredEvidenceCount: s.requiredEvidenceCount ?? 0,
        isMilestone: s.isMilestone ?? false,
        isMandatory: s.isMandatory ?? true,
      })
      .returning();
    journeyStepByTemplateStepId.set(s.id, { id: stepRow.id, dueDate: due });
  }

  // Copy the subtasks from the template, due with their step.
  let subtaskCount = 0;
  if (tplSteps.length > 0) {
    const tplSubtasks = await db
      .select()
      .from(programmeTemplateSubtask)
      .where(
        inArray(
          programmeTemplateSubtask.templateStepId,
          tplSteps.map((s) => s.id),
        ),
      )
      .orderBy(asc(programmeTemplateSubtask.sequence));
    if (tplSubtasks.length > 0) {
      const subtaskRows = tplSubtasks
        .map((sub) => {
          const journeyStep = journeyStepByTemplateStepId.get(
            sub.templateStepId,
          );
          if (!journeyStep) return null;
          return {
            orgId: input.orgId,
            journeyStepId: journeyStep.id,
            templateSubtaskId: sub.id,
            sequence: sub.sequence,
            title: sub.title,
            titleDe: sub.titleDe,
            description: sub.description,
            descriptionDe: sub.descriptionDe,
            status: "pending" as const,
            ownerId: null,
            dueDate: journeyStep.dueDate,
            isMandatory: sub.isMandatory,
            deliverableType: sub.deliverableType,
          };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null);
      if (subtaskRows.length > 0) {
        await db.insert(programmeJourneySubtask).values(subtaskRows);
        subtaskCount = subtaskRows.length;
      }
    }
  }

  await db.insert(programmeJourneyEvent).values({
    orgId: input.orgId,
    journeyId: journey.id,
    eventType: "journey.created",
    actorId: input.createdBy,
    payload: {
      templateCode: tpl.code,
      templateVersion: tpl.version,
      phaseCount: tplPhases.length,
      stepCount: tplSteps.length,
      subtaskCount,
    },
  });

  return {
    journey,
    phaseCount: tplPhases.length,
    stepCount: tplSteps.length,
    subtaskCount,
  };
}
