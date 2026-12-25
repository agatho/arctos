// Cron Job: SoA → Programme Cockpit Backfill
//
// Iterates over all orgs with an active ISO 27001 journey AND a
// non-empty SoA table and calls the sync engine per SoA entry.
// The sync helper is idempotent (matched by metadata.soaEntryId), so
// it does not matter if the cron runs daily — new or changed entries
// are projected, all others are a no-op.
//
// Frequency: daily 06:30 (after the deadline monitor at 06:00).
//
// Purpose:
//   - Ensures that historical SoA entries eventually also appear in the
//     implementation wave subtask list (backfill for orgs that populated
//     their SoA before the sync feature existed).
//   - Heals drift cases in which a forward hook failed (e.g.
//     because the web pod was restarting during the SoA update).

import {
  db,
  programmeJourney,
  soaEntry,
  syncAllSoaEntriesToProgramme,
} from "@grc/db";
import { and, eq, isNull, sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { reportJobError } from "../lib/job-runtime";

interface SoaBackfillResult {
  orgsScanned: number;
  orgsWithJourney: number;
  totalEntries: number;
  created: number;
  updated: number;
  skipped: number;
  errors: number;
}

export const processSoaProgrammeBackfill = withCronInstrumentation(
  "soa-programme-backfill",
  async (): Promise<SoaBackfillResult> => {
    // Find orgs that have a non-archived ISO 27001 journey AND at least one
    // SoA entry. Doing this in one query avoids scanning idle orgs.
    const orgRows = await db
      .selectDistinct({ orgId: programmeJourney.orgId })
      .from(programmeJourney)
      .where(
        and(
          eq(programmeJourney.templateCode, "iso27001-2022"),
          isNull(programmeJourney.deletedAt),
          sql`${programmeJourney.status} != 'archived'`,
        ),
      );

    let totalEntries = 0;
    let created = 0;
    let updated = 0;
    let skipped = 0;
    let errors = 0;
    let orgsWithJourney = 0;

    for (const { orgId } of orgRows) {
      // Skip orgs without any SoA entries — saves a sync round-trip.
      const [{ count }] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(soaEntry)
        .where(eq(soaEntry.orgId, orgId));
      if (count === 0) continue;

      orgsWithJourney++;
      try {
        const r = await syncAllSoaEntriesToProgramme(db, orgId, null);
        totalEntries += r.total;
        created += r.created;
        updated += r.updated;
        skipped += r.skipped;
      } catch (err) {
        // [WP9 · S10-11] was a silent catch — see lib/job-runtime.ts
        reportJobError(
          {
            job: "soa-programme-backfill",
            scope: "Skip orgs without any SoA entries  saves a s",
          },
          err,
        );
        errors++;
      }
    }

    return {
      orgsScanned: orgRows.length,
      orgsWithJourney,
      totalEntries,
      created,
      updated,
      skipped,
      errors,
    };
  },
);
