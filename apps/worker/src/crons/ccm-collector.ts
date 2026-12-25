// [OP-483] Cron job: continuous-control-monitoring collection.
//
// Every 15 minutes: each active connector whose schedule is due (no run
// yet, or the last run longer ago than its interval — hourly, daily,
// weekly) is collected once, and the result is recorded as one immutable
// evidence row per target control (packages/db/src/ccm-run.ts). Until now
// nothing ran a connector, so the CCM dashboard could only ever be empty.
//
// The request runs outside any transaction; the recording runs in the
// connector's organisation context.

import { db, ccmConnector, collectForConnector, recordCcmRun } from "@grc/db";
import { isCcmConnectorDue } from "@grc/shared";
import { eq } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { createRunReport } from "../lib/job-runtime";
import { withOrgContext } from "../lib/org-context";

const JOB = "ccm-collector";

export const ccmCollectorCron = "*/15 * * * *";

export const processCcmCollector = withCronInstrumentation(JOB, async () => {
  const report = createRunReport(JOB);
  const now = new Date();
  let collected = 0;
  let evidence = 0;

  const connectors = await db
    .select()
    .from(ccmConnector)
    .where(eq(ccmConnector.isActive, true));

  for (const connector of connectors) {
    if (!isCcmConnectorDue(connector, now)) continue;
    try {
      const outcome = await collectForConnector(connector);
      evidence += await withOrgContext(connector.orgId, (tx) =>
        recordCcmRun(tx, connector, outcome, now),
      );
      collected += 1;
    } catch (err) {
      report.fail(`ccm connector ${connector.id}`, err);
    }
  }

  return report.toResult({
    processed: connectors.length,
    collected,
    evidence,
  });
});
