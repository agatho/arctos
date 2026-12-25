import {
  db,
  esgMaterialityAssessment,
  esgMaterialityTopic,
  esgMaterialityVote,
  user,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, desc, eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/esg/materiality/topics/[id]/votes — [OP-473] the stakeholder
// votes on one materiality topic, newest first, with the voter's account
// where the vote was cast by a signed-in user, plus the aggregated scores
// (overall and per stakeholder group).
//
// Votes are written by POST /esg/materiality/[year]/vote. A topic has no
// org_id of its own; it belongs to the org through its assessment, which is
// what the existence check joins on.

interface VoteGroupSummary {
  voterType: string;
  voteCount: number;
  avgImpactScore: number;
  avgFinancialScore: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const topicId = requireUuidParam((await params).id, "id");

  const [topic] = await db
    .select({
      id: esgMaterialityTopic.id,
      assessmentId: esgMaterialityTopic.assessmentId,
      esrsStandard: esgMaterialityTopic.esrsStandard,
      topicName: esgMaterialityTopic.topicName,
      reportingYear: esgMaterialityAssessment.reportingYear,
    })
    .from(esgMaterialityTopic)
    .innerJoin(
      esgMaterialityAssessment,
      eq(esgMaterialityTopic.assessmentId, esgMaterialityAssessment.id),
    )
    .where(
      and(
        eq(esgMaterialityTopic.id, topicId),
        eq(esgMaterialityAssessment.orgId, ctx.orgId),
      ),
    );

  if (!topic) {
    return Response.json({ error: "Topic not found" }, { status: 404 });
  }

  const rows = await db
    .select({
      id: esgMaterialityVote.id,
      topicId: esgMaterialityVote.topicId,
      voterId: esgMaterialityVote.voterId,
      voterName: esgMaterialityVote.voterName,
      voterType: esgMaterialityVote.voterType,
      impactScore: esgMaterialityVote.impactScore,
      financialScore: esgMaterialityVote.financialScore,
      comment: esgMaterialityVote.comment,
      votedAt: esgMaterialityVote.votedAt,
      voterUserName: user.name,
    })
    .from(esgMaterialityVote)
    .leftJoin(user, eq(esgMaterialityVote.voterId, user.id))
    .where(eq(esgMaterialityVote.topicId, topic.id))
    .orderBy(desc(esgMaterialityVote.votedAt));

  const votes = rows.map((r) => ({
    id: r.id,
    topicId: r.topicId,
    voterId: r.voterId,
    voterName: r.voterName ?? r.voterUserName ?? null,
    voterType: r.voterType,
    impactScore: Number(r.impactScore),
    financialScore: Number(r.financialScore),
    comment: r.comment,
    votedAt: r.votedAt,
  }));

  const groups = new Map<string, { n: number; impact: number; fin: number }>();
  let impactSum = 0;
  let financialSum = 0;
  for (const v of votes) {
    impactSum += v.impactScore;
    financialSum += v.financialScore;
    const g = groups.get(v.voterType) ?? { n: 0, impact: 0, fin: 0 };
    g.n += 1;
    g.impact += v.impactScore;
    g.fin += v.financialScore;
    groups.set(v.voterType, g);
  }

  const byVoterType: VoteGroupSummary[] = [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([voterType, g]) => ({
      voterType,
      voteCount: g.n,
      avgImpactScore: round2(g.impact / g.n),
      avgFinancialScore: round2(g.fin / g.n),
    }));

  return Response.json({
    data: votes,
    summary: {
      topic,
      voteCount: votes.length,
      avgImpactScore: votes.length ? round2(impactSum / votes.length) : null,
      avgFinancialScore: votes.length
        ? round2(financialSum / votes.length)
        : null,
      byVoterType,
    },
  });
});
