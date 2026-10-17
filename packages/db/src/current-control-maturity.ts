// [OP-345] The current maturity of each control, and nothing older.
//
// control_maturity holds one row per control AND assessment run
// (cm_control_run_uniq on control_id, assessment_run_id). Every reader that
// summed or averaged the table directly therefore mixed every assessment an
// organisation had ever run: a control that was weak last year and is strong
// now pulled today's figure down, and counted twice. Nine readers did that --
// the compliance score, the executive dashboard, the posture route and the
// nightly posture snapshot, the maturity gap analysis, radar, heatmap and AI
// roadmap, and the certification wizard. The gap analysis even kept the
// LARGEST gap per control while its comment said "latest".
//
// This subquery is the one definition all of them read instead: per control,
// the row with the newest assessed_at, then the newest created_at, then the id
// so the choice is deterministic. assessed_at is NOT NULL in the database;
// NULLS LAST only keeps the order right should that ever be relaxed.
//
// Built with the standalone QueryBuilder, so it needs no database client: the
// subquery is inlined into whatever query embeds it and runs on that query's
// connection -- with that connection's RLS context.

import { desc, eq, sql } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import { controlMaturity } from "./schema/isms";

const qb = new QueryBuilder();

export function currentControlMaturity(orgId: string) {
  return qb
    .selectDistinctOn([controlMaturity.controlId], {
      id: controlMaturity.id,
      orgId: controlMaturity.orgId,
      controlId: controlMaturity.controlId,
      assessmentRunId: controlMaturity.assessmentRunId,
      currentMaturity: controlMaturity.currentMaturity,
      targetMaturity: controlMaturity.targetMaturity,
      justification: controlMaturity.justification,
      assessedBy: controlMaturity.assessedBy,
      assessedAt: controlMaturity.assessedAt,
      createdAt: controlMaturity.createdAt,
    })
    .from(controlMaturity)
    .where(eq(controlMaturity.orgId, orgId))
    .orderBy(
      controlMaturity.controlId,
      sql`${controlMaturity.assessedAt} DESC NULLS LAST`,
      desc(controlMaturity.createdAt),
      desc(controlMaturity.id),
    )
    .as("current_control_maturity");
}
