// Sprint 51: EAM Suggestion Compute Worker — Daily
// Rule-based, NO LLM needed — computes suggestions from EOL dates, risk counts, assessment gaps

import { db, eamObjectSuggestion } from "@grc/db";
import { sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";

interface SuggestionRow {
  entity_id: string;
  user_id: string;
  org_id: string;
}

// The table has no unique key, so "insert and ignore conflicts" stacked one
// more row per day for the same hint -- and brought a dismissed hint back.
// A hint that still applies keeps its row (and its dismissal) and only gets
// a fresh `computed_at`; a row is inserted only for a hint not yet there.
async function recordSuggestion(
  row: SuggestionRow,
  reason: string,
  priority: number,
): Promise<boolean> {
  const refreshed = await db.execute(sql`
    UPDATE eam_object_suggestion
    SET computed_at = NOW(), priority = ${priority}
    WHERE org_id = ${row.org_id}
      AND user_id = ${row.user_id}
      AND entity_id = ${row.entity_id}
      AND reason = ${reason}
    RETURNING id
  `);
  if ((refreshed as unknown as unknown[]).length > 0) return false;

  await db.insert(eamObjectSuggestion).values({
    orgId: row.org_id,
    userId: row.user_id,
    entityId: row.entity_id,
    entityType: "application",
    reason,
    priority,
  });
  return true;
}

export const processEamSuggestionCompute = withCronInstrumentation(
  "eam-suggestion-compute",
  async (): Promise<{ suggestionsCreated: number }> => {
    let suggestionsCreated = 0;

    // Rule 1: EOL approaching (within 12 months)
    const eolApproaching = await db.execute(sql`
    SELECT ae.id AS entity_id, ae.owner AS user_id, ae.org_id
    FROM application_portfolio ap
    JOIN architecture_element ae ON ap.element_id = ae.id
    WHERE ap.planned_eol IS NOT NULL
      AND ap.planned_eol <= CURRENT_DATE + INTERVAL '12 months'
      AND ap.planned_eol > CURRENT_DATE
      AND ap.lifecycle_status = 'active'
      AND ae.owner IS NOT NULL
  `);

    for (const row of eolApproaching as unknown as SuggestionRow[]) {
      if (await recordSuggestion(row, "eol_approaching", 8))
        suggestionsCreated++;
    }

    // Rule 2: Unassessed applications (no assessment in 12+ months)
    const unassessed = await db.execute(sql`
    SELECT ae.id AS entity_id, ae.owner AS user_id, ae.org_id
    FROM application_portfolio ap
    JOIN architecture_element ae ON ap.element_id = ae.id
    WHERE (ap.last_assessed_at IS NULL OR ap.last_assessed_at < NOW() - INTERVAL '12 months')
      AND ap.lifecycle_status = 'active'
      AND ae.owner IS NOT NULL
  `);

    for (const row of unassessed as unknown as SuggestionRow[]) {
      if (await recordSuggestion(row, "unassessed", 5)) suggestionsCreated++;
    }

    // A hint that no rule confirmed for a week no longer applies. This runs
    // after the rules, so a hint that still applies was refreshed above.
    await db.execute(
      sql`DELETE FROM eam_object_suggestion WHERE computed_at < NOW() - INTERVAL '7 days'`,
    );

    return { suggestionsCreated };
  },
);
