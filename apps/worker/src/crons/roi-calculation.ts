// Cron Job: ROI/RONI Calculation (Monthly)
// Recalculates ROI and RONI values for all risk treatments and controls.
//
// [OP-479] The calculation itself lives in @grc/db (recomputeOrgRoi) and is
// the same one POST /api/v1/roi/recompute runs. This job used to compute its
// own variant: a treatment's planned cost was never used (the cost sum came
// back as the string '0', which is truthy), every control got "investment ×
// 2" as avoided penalties, and every run appended rows instead of replacing
// them.

import { db, organization, recomputeOrgRoi } from "@grc/db";
import { isNull } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { reportJobError } from "../lib/job-runtime";
import { withOrgContext } from "../lib/org-context";

interface RoiCalculationResult {
  processed: number;
  orgsProcessed: number;
  errors: number;
}

export const processRoiCalculation = withCronInstrumentation(
  "roi-calculation",
  async (): Promise<RoiCalculationResult> => {
    const now = new Date();

    let processed = 0;
    let errors = 0;

    const orgs = await db
      .select({ id: organization.id })
      .from(organization)
      .where(isNull(organization.deletedAt));

    for (const org of orgs) {
      try {
        // One org-scoped transaction per organisation: the delete-and-insert
        // of its rows is never seen half done.
        processed += await withOrgContext(org.id, (tx) =>
          recomputeOrgRoi(tx, org.id, now),
        );
      } catch (err) {
        // [WP9 · S10-11] was a silent catch — see lib/job-runtime.ts
        reportJobError({ job: "roi-calculation", scope: `org ${org.id}` }, err);
        errors++;
      }
    }

    return { processed, orgsProcessed: orgs.length, errors };
  },
);
