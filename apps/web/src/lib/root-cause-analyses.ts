// [OP-472] Read model of `root_cause_analysis` shared by the routes under
// /api/v1/root-cause-analysis.

import { db, rootCauseAnalysis, user } from "@grc/db";
import { eq, type SQL } from "drizzle-orm";
import { checkOrgMember } from "@/lib/org-refs";

export function selectRootCauseAnalyses(where: SQL | undefined) {
  return db
    .select({
      id: rootCauseAnalysis.id,
      title: rootCauseAnalysis.title,
      description: rootCauseAnalysis.description,
      methodology: rootCauseAnalysis.methodology,
      status: rootCauseAnalysis.status,
      findingId: rootCauseAnalysis.findingId,
      incidentId: rootCauseAnalysis.incidentId,
      ownerId: rootCauseAnalysis.ownerId,
      ownerName: user.name,
      dueDate: rootCauseAnalysis.dueDate,
      rootCauses: rootCauseAnalysis.rootCauses,
      contributingFactors: rootCauseAnalysis.contributingFactors,
      correctiveActions: rootCauseAnalysis.correctiveActions,
      preventiveActions: rootCauseAnalysis.preventiveActions,
      completedAt: rootCauseAnalysis.completedAt,
      createdAt: rootCauseAnalysis.createdAt,
      updatedAt: rootCauseAnalysis.updatedAt,
      createdBy: rootCauseAnalysis.createdBy,
    })
    .from(rootCauseAnalysis)
    .leftJoin(user, eq(user.id, rootCauseAnalysis.ownerId))
    .where(where);
}

type RcaRow = Awaited<ReturnType<typeof selectRootCauseAnalyses>>[number];

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function toRootCauseAnalysisDto(row: RcaRow) {
  const rootCauses = list(row.rootCauses);
  return {
    ...row,
    rootCauses,
    contributingFactors: list(row.contributingFactors),
    correctiveActions: list(row.correctiveActions),
    preventiveActions: list(row.preventiveActions),
    rootCausesCount: rootCauses.length,
  };
}

/**
 * 422 unless the owner and every action owner are members of the
 * organisation. Each distinct user is looked up once.
 */
export async function checkRcaPeople(
  orgId: string,
  d: {
    ownerId?: string | null;
    correctiveActions?: Array<{ ownerId?: string }>;
    preventiveActions?: Array<{ ownerId?: string }>;
  },
): Promise<Response | null> {
  const people = new Map<string, string>();
  const add = (field: string, id: string | null | undefined) => {
    if (id && !people.has(id)) people.set(id, field);
  };
  add("ownerId", d.ownerId);
  d.correctiveActions?.forEach((a, i) =>
    add(`correctiveActions.${i}.ownerId`, a.ownerId),
  );
  d.preventiveActions?.forEach((a, i) =>
    add(`preventiveActions.${i}.ownerId`, a.ownerId),
  );
  for (const [id, field] of people) {
    const error = await checkOrgMember(orgId, field, id);
    if (error) return error;
  }
  return null;
}
