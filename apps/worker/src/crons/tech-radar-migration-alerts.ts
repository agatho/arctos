// Sprint 37: Technology Radar Migration Alerts Worker
// Runs weekly — finds HOLD technologies with active applications, creates tasks
//
// [OP-402] Since Welle 6a (N-2) this job refused: it had counted the
// candidates and reported them as `alertsCreated` without writing anything.
// It now does what its header says. For every application that still uses
// a technology on the HOLD ring, one migration task: assigned to the person
// responsible for the application (else its owner, else an admin of the
// organisation), due in 90 days, linked to the technology-application link
// it is about. A task that is still open for the same link is not created a
// second time, so the weekly run does not pile up duplicates.

import { db, organization, task, technologyEntry } from "@grc/db";
import { and, eq, isNull, sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { withOrgContext } from "../lib/org-context";

const DUE_DAYS = 90;

interface Candidate {
  link_id: string;
  technology: string;
  application: string;
  assignee: string | null;
}

export const processTechRadarMigrationAlerts = withCronInstrumentation(
  "tech-radar-migration-alerts",
  async (): Promise<{
    holdTechnologies: number;
    alertsCreated: number;
    withoutAssignee: number;
  }> => {
    const orgs = await db
      .select({ orgId: technologyEntry.orgId })
      .from(technologyEntry)
      .innerJoin(organization, eq(organization.id, technologyEntry.orgId))
      .where(
        and(eq(technologyEntry.ring, "hold"), isNull(organization.deletedAt)),
      )
      .groupBy(technologyEntry.orgId);

    let holdTechnologies = 0;
    let alertsCreated = 0;
    let withoutAssignee = 0;

    for (const { orgId } of orgs) {
      await withOrgContext(orgId, async (tx) => {
        const [{ n }] = (await tx.execute(sql`
          SELECT count(*)::int AS n FROM technology_entry
           WHERE org_id = ${orgId} AND ring = 'hold'
        `)) as unknown as Array<{ n: number }>;
        holdTechnologies += n;

        const candidates = (await tx.execute(sql`
          SELECT tal.id AS link_id, te.name AS technology, ae.name AS application,
                 coalesce(ae.responsible_id, ae.owner, (
                   SELECT uor.user_id FROM user_organization_role uor
                    WHERE uor.org_id = ${orgId} AND uor.role = 'admin'
                      AND uor.deleted_at IS NULL
                    ORDER BY uor.created_at LIMIT 1
                 )) AS assignee
            FROM technology_application_link tal
            JOIN technology_entry te
              ON te.id = tal.technology_id AND te.ring = 'hold'
            JOIN architecture_element ae ON ae.id = tal.element_id
           WHERE te.org_id = ${orgId}
             AND NOT EXISTS (
               SELECT 1 FROM task t
                WHERE t.org_id = ${orgId}
                  AND t.source_entity_type = 'technology_application_link'
                  AND t.source_entity_id = tal.id
                  AND t.deleted_at IS NULL
                  AND t.status IN ('open', 'in_progress', 'overdue')
             )
           ORDER BY te.name, ae.name
        `)) as unknown as Candidate[];

        const due = new Date(Date.now() + DUE_DAYS * 24 * 60 * 60 * 1000);
        for (const c of candidates) {
          if (!c.assignee) {
            // Nobody to give it to (no responsible, owner or admin).
            withoutAssignee += 1;
            continue;
          }
          await tx.insert(task).values({
            orgId,
            title: `Migrate ${c.application} off ${c.technology}`.slice(0, 500),
            description:
              `${c.technology} is on the HOLD ring of the technology radar, ` +
              `and ${c.application} still uses it. Plan the migration to a ` +
              `technology on the ADOPT or TRIAL ring, or record why it stays.`,
            status: "open",
            priority: "medium",
            assigneeId: c.assignee,
            createdBy: c.assignee,
            dueDate: due,
            sourceEntityType: "technology_application_link",
            sourceEntityId: c.link_id,
          });
          alertsCreated += 1;
        }
      });
    }

    return { holdTechnologies, alertsCreated, withoutAssignee };
  },
);
