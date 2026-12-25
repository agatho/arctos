// Cron Job: Programme Cockpit — deadline monitor
//
// Finds steps whose due_date has passed without them being
// completed/skipped/cancelled yet, and notifies the respective owner
// (or the journey owner if no step owner is assigned).
//
// Frequency: daily 06:00.

import {
  db,
  programmeJourney,
  programmeJourneyEvent,
  programmeJourneyStep,
} from "@grc/db";
import { and, eq, inArray, isNull, lt, or } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { reportJobError } from "../lib/job-runtime";
import { insertNotification } from "../lib/notify";

interface ProgrammeDeadlineResult {
  stepsScanned: number;
  notificationsCreated: number;
  eventsCreated: number;
}

export const processProgrammeDeadlineMonitor = withCronInstrumentation(
  "programme-deadline-monitor",
  async (): Promise<ProgrammeDeadlineResult> => {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    let notified = 0;
    let events = 0;

    // Steps with a passed due_date in a still-active status
    const overdue = await db
      .select({
        id: programmeJourneyStep.id,
        orgId: programmeJourneyStep.orgId,
        journeyId: programmeJourneyStep.journeyId,
        code: programmeJourneyStep.code,
        name: programmeJourneyStep.name,
        nameDe: programmeJourneyStep.nameDe,
        ownerId: programmeJourneyStep.ownerId,
        dueDate: programmeJourneyStep.dueDate,
      })
      .from(programmeJourneyStep)
      .where(
        and(
          or(
            eq(programmeJourneyStep.status, "pending"),
            eq(programmeJourneyStep.status, "in_progress"),
            eq(programmeJourneyStep.status, "review"),
            eq(programmeJourneyStep.status, "blocked"),
          ),
          lt(programmeJourneyStep.dueDate, today),
        ),
      );

    if (overdue.length === 0) {
      return { stepsScanned: 0, notificationsCreated: 0, eventsCreated: 0 };
    }

    // Journey owner as fallback, grouped by journeyId
    const journeyIds = Array.from(new Set(overdue.map((s) => s.journeyId)));
    const journeys = await db
      .select({
        id: programmeJourney.id,
        ownerId: programmeJourney.ownerId,
        name: programmeJourney.name,
      })
      .from(programmeJourney)
      .where(
        and(
          inArray(programmeJourney.id, journeyIds),
          isNull(programmeJourney.deletedAt),
        ),
      );
    const journeyOwnerById = new Map<
      string,
      { ownerId: string | null; name: string }
    >();
    for (const j of journeys) {
      journeyOwnerById.set(j.id, { ownerId: j.ownerId, name: j.name });
    }

    for (const s of overdue) {
      try {
        const journeyMeta = journeyOwnerById.get(s.journeyId);
        const recipient = s.ownerId ?? journeyMeta?.ownerId ?? null;
        if (recipient) {
          const dueMs = Date.parse(s.dueDate + "T00:00:00Z");
          const overdueDays = Math.floor((now.getTime() - dueMs) / 86_400_000);
          await insertNotification(
            {
              userId: recipient,
              orgId: s.orgId,
              type: "deadline_approaching" as const,
              entityType: "programme_journey_step",
              entityId: s.id,
              // [OP-533] Stored fallback only: readers see the catalogue
              // text of `bodyKey` in their own language.
              title: `Programme step overdue: ${s.name}`,
              message: `Step "${s.name}" has been overdue for ${overdueDays} day(s) (${s.dueDate}).`,
              channel: "both" as const,
              templateKey: "programme_step_overdue",
              templateData: {
                bodyKey: "programme_deadline_step_overdue",
                bodyParams: {
                  stepName: s.name,
                  // [OP-533] German template text; the catalogue picks it
                  // for a German reader, an empty one is replaced by stepName
                  // (packages/email resolveBody)
                  stepNameDe: s.nameDe ?? "",
                  days: overdueDays,
                  dueDate: String(s.dueDate),
                },
                stepName: s.name,
                stepCode: s.code,
                dueDate: s.dueDate,
                overdueDays,
                journeyName: journeyMeta?.name ?? "",
                journeyId: s.journeyId,
              },
              createdAt: now,
              updatedAt: now,
            },
            { job: "programme-deadline-monitor" },
          );
          notified++;
        }

        await db.insert(programmeJourneyEvent).values({
          orgId: s.orgId,
          journeyId: s.journeyId,
          stepId: s.id,
          eventType: "step.overdue_detected",
          actorId: null,
          payload: { dueDate: s.dueDate, code: s.code },
        });
        events++;
      } catch (err) {
        // [WP9 · S10-11] was a silent catch — see lib/job-runtime.ts
        reportJobError(
          { job: "programme-deadline-monitor", scope: "item" },
          err,
        );
      }
    }

    return {
      stepsScanned: overdue.length,
      notificationsCreated: notified,
      eventsCreated: events,
    };
  },
);
