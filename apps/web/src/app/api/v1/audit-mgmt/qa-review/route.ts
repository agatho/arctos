import {
  db,
  audit,
  auditQaReview,
  auditQaChecklistItem,
  auditResourceAllocation,
  auditorProfile,
  userOrganizationRole,
  user,
} from "@grc/db";
import { createQaReviewSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { eq, and, isNull, desc, sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// IIA Standards 2024 aligned QA checklist items
const QA_CHECKLIST_TEMPLATE = [
  // Planning (5 items)
  {
    section: "planning",
    itemNumber: 1,
    itemText:
      "Audit objectives clearly defined and aligned with risk assessment (Standard 2201)",
    weight: 4,
  },
  {
    section: "planning",
    itemNumber: 2,
    itemText: "Scope appropriately established and documented (Standard 2210)",
    weight: 3,
  },
  {
    section: "planning",
    itemNumber: 3,
    itemText:
      "Risk-based approach applied to determine audit priorities (Standard 2010)",
    weight: 4,
  },
  {
    section: "planning",
    itemNumber: 4,
    itemText:
      "Resource requirements identified and allocated appropriately (Standard 2030)",
    weight: 3,
  },
  {
    section: "planning",
    itemNumber: 5,
    itemText: "Engagement work program developed and approved (Standard 2240)",
    weight: 3,
  },
  // Fieldwork (5 items)
  {
    section: "fieldwork",
    itemNumber: 1,
    itemText:
      "Sufficient, reliable, relevant evidence collected (Standard 2310)",
    weight: 5,
  },
  {
    section: "fieldwork",
    itemNumber: 2,
    itemText:
      "Analysis and evaluation support engagement conclusions (Standard 2320)",
    weight: 4,
  },
  {
    section: "fieldwork",
    itemNumber: 3,
    itemText: "Testing methodology appropriate for objectives (Standard 2300)",
    weight: 4,
  },
  {
    section: "fieldwork",
    itemNumber: 4,
    itemText: "Sampling methodology sound and documented (Standard 2310)",
    weight: 3,
  },
  {
    section: "fieldwork",
    itemNumber: 5,
    itemText:
      "Control testing covers design and operating effectiveness (Standard 2130)",
    weight: 4,
  },
  // Reporting (5 items)
  {
    section: "reporting",
    itemNumber: 1,
    itemText:
      "Findings clearly state criteria, condition, cause, and effect (Standard 2410)",
    weight: 5,
  },
  {
    section: "reporting",
    itemNumber: 2,
    itemText:
      "Recommendations are actionable and risk-proportionate (Standard 2410)",
    weight: 4,
  },
  {
    section: "reporting",
    itemNumber: 3,
    itemText: "Report accurately reflects engagement results (Standard 2420)",
    weight: 5,
  },
  {
    section: "reporting",
    itemNumber: 4,
    itemText:
      "Overall opinion supported by sufficient evidence (Standard 2450)",
    weight: 4,
  },
  {
    section: "reporting",
    itemNumber: 5,
    itemText:
      "Significant findings elevated to appropriate management level (Standard 2060)",
    weight: 3,
  },
  // Communication (5 items)
  {
    section: "communication",
    itemNumber: 1,
    itemText:
      "Engagement milestones met within planned timeline (Standard 2500)",
    weight: 3,
  },
  {
    section: "communication",
    itemNumber: 2,
    itemText:
      "Interim findings communicated to auditees promptly (Standard 2440)",
    weight: 3,
  },
  {
    section: "communication",
    itemNumber: 3,
    itemText:
      "Draft report reviewed with management before issuance (Standard 2440)",
    weight: 3,
  },
  {
    section: "communication",
    itemNumber: 4,
    itemText: "Final report distributed to intended recipients (Standard 2440)",
    weight: 3,
  },
  {
    section: "communication",
    itemNumber: 5,
    itemText:
      "Follow-up process established for corrective actions (Standard 2500)",
    weight: 4,
  },
  // Documentation (5 items)
  {
    section: "documentation",
    itemNumber: 1,
    itemText:
      "Working papers support engagement objectives and conclusions (Standard 2330)",
    weight: 5,
  },
  {
    section: "documentation",
    itemNumber: 2,
    itemText:
      "Evidence trail from finding to source documentation complete (Standard 2330)",
    weight: 4,
  },
  {
    section: "documentation",
    itemNumber: 3,
    itemText:
      "Review notes addressed and closed before report issuance (Standard 2340)",
    weight: 4,
  },
  {
    section: "documentation",
    itemNumber: 4,
    itemText:
      "Working paper cross-references accurate and complete (Standard 2330)",
    weight: 3,
  },
  {
    section: "documentation",
    itemNumber: 5,
    itemText:
      "Engagement records retained per org retention policy (Standard 2330)",
    weight: 2,
  },
];

// POST /api/v1/audit-mgmt/qa-review?auditId=...
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const auditId = url.searchParams.get("auditId");
  if (!auditId)
    return Response.json({ error: "auditId required" }, { status: 400 });

  const body = createQaReviewSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  // [ARCTOS-FULL-2026-08-31 / Wave 4b-4 · OP-177]
  //
  // Independence of the QA reviewer (IIA 1130 / 2340): whoever performed
  // the audit must not assess its quality themselves. Until now, under
  // exactly this heading there was a query whose result nobody read; the
  // check did not take place.
  //
  // The original author left the resolution `auditor_profile` → `user`
  // open ("need to resolve auditor profiles"). It is unambiguous in the
  // schema and was looked up, not invented:
  //   audit_qa_review.reviewer_id        → "user"(id)
  //   audit_resource_allocation.auditor_id → auditor_profile(id)
  //   auditor_profile.user_id            → "user"(id), UNIQUE (ap_user_idx)
  // The unique index makes the profile↔user mapping 1:1; so a user cannot
  // be attached to the same engagement via two profiles.
  //
  // The check covers the three ways in which a user demonstrably belongs to
  // the audit team of THIS engagement:
  //   (a) `audit.lead_auditor_id` — the engagement lead points directly to
  //       `"user"(id)`, comparable without a detour;
  //   (b) `audit.auditor_ids` (uuid[]) — the team list that the UI sets
  //       under "Auditors" from the users of the organisation
  //       (`audit/executions/[id]`); also user identifiers;
  //   (c) a resource allocation `audit_resource_allocation` — the path the
  //       original heading names, via `auditor_profile`.
  // (a) and (b) are needed because an engagement can do without resource
  // planning: (c) alone would leave the most frequent staffing unchecked.
  // `audit.auditee_id` is NOT checked: the audited unit is a different kind
  // of conflict than team membership, and what role it should play in QA
  // is stated by neither schema nor code. That remains open.

  // The independence check can only say something if engagement and
  // reviewer belong to THIS organisation at all: an engagement of another
  // organisation would have no allocation rows under `ctx.orgId`, and the
  // check would pass vacuously.
  const [auditRow] = await db
    .select({
      id: audit.id,
      leadAuditorId: audit.leadAuditorId,
      auditorIds: audit.auditorIds,
    })
    .from(audit)
    .where(and(eq(audit.id, auditId), eq(audit.orgId, ctx.orgId)));
  if (!auditRow) {
    return Response.json({ error: "Audit not found" }, { status: 404 });
  }

  const [reviewerMembership] = await db
    .select({ userId: userOrganizationRole.userId })
    .from(userOrganizationRole)
    .where(
      and(
        eq(userOrganizationRole.userId, body.data.reviewerId),
        eq(userOrganizationRole.orgId, ctx.orgId),
        isNull(userOrganizationRole.deletedAt),
      ),
    );
  if (!reviewerMembership) {
    return Response.json(
      { error: "Reviewer not found in this organization" },
      { status: 422 },
    );
  }

  if (auditRow.leadAuditorId === body.data.reviewerId) {
    return Response.json(
      {
        error:
          "QA reviewer must be independent of the engagement team (IIA 1130): the reviewer leads this audit.",
        detailCode: "qa_reviewer_not_independent",
        code: "qa_reviewer_not_independent",
        conflict: "lead_auditor",
      },
      { status: 422 },
    );
  }

  if ((auditRow.auditorIds ?? []).includes(body.data.reviewerId)) {
    return Response.json(
      {
        error:
          "QA reviewer must be independent of the engagement team (IIA 1130): the reviewer is on the audit team.",
        detailCode: "qa_reviewer_not_independent",
        code: "qa_reviewer_not_independent",
        conflict: "audit_team",
      },
      { status: 422 },
    );
  }

  const [allocation] = await db
    .select({ role: auditResourceAllocation.role })
    .from(auditResourceAllocation)
    .innerJoin(
      auditorProfile,
      eq(auditorProfile.id, auditResourceAllocation.auditorId),
    )
    .where(
      and(
        eq(auditResourceAllocation.orgId, ctx.orgId),
        eq(auditResourceAllocation.auditId, auditId),
        eq(auditorProfile.orgId, ctx.orgId),
        eq(auditorProfile.userId, body.data.reviewerId),
      ),
    )
    .limit(1);
  if (allocation) {
    return Response.json(
      {
        error:
          "QA reviewer must be independent of the engagement team (IIA 1130): the reviewer is allocated to this audit.",
        detailCode: "qa_reviewer_not_independent",
        code: "qa_reviewer_not_independent",
        conflict: "resource_allocation",
        allocatedRole: allocation.role,
      },
      { status: 422 },
    );
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [review] = await tx
      .insert(auditQaReview)
      .values({
        orgId: ctx.orgId,
        auditId,
        reviewerId: body.data.reviewerId,
        createdBy: ctx.userId,
      })
      .returning();

    // Create checklist items from template
    const items = QA_CHECKLIST_TEMPLATE.map((t) => ({
      qaReviewId: review.id,
      section: t.section,
      itemNumber: t.itemNumber,
      itemText: t.itemText,
      weight: t.weight,
    }));

    await tx.insert(auditQaChecklistItem).values(items);

    return review;
  });

  return Response.json({ data: created }, { status: 201 });
});
// GET /api/v1/audit-mgmt/qa-review?auditId=...
//
// [OP-374] Without auditId: every QA review of the organisation with its
// audit, reviewer and how many checklist items are assessed, for the QA
// review page. With auditId: the review of that audit with its checklist.
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "auditor", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const auditId = url.searchParams.get("auditId");
  if (!auditId) {
    const rows = await db
      .select({
        id: auditQaReview.id,
        auditId: auditQaReview.auditId,
        auditTitle: audit.title,
        reviewerId: auditQaReview.reviewerId,
        reviewerName: user.name,
        status: auditQaReview.status,
        overallScore: auditQaReview.overallScore,
        rating: auditQaReview.rating,
        assignedAt: auditQaReview.assignedAt,
        completedAt: auditQaReview.completedAt,
        assessed: sql<number>`(
          SELECT count(*)::int FROM audit_qa_checklist_item i
           WHERE i.qa_review_id = ${auditQaReview.id} AND i.compliance IS NOT NULL)`,
        total: sql<number>`(
          SELECT count(*)::int FROM audit_qa_checklist_item i
           WHERE i.qa_review_id = ${auditQaReview.id})`,
      })
      .from(auditQaReview)
      .innerJoin(audit, eq(audit.id, auditQaReview.auditId))
      .innerJoin(user, eq(user.id, auditQaReview.reviewerId))
      .where(eq(auditQaReview.orgId, ctx.orgId))
      .orderBy(desc(auditQaReview.assignedAt));
    return Response.json({
      data: rows.map((r) => ({
        ...r,
        assessed: Number(r.assessed),
        total: Number(r.total),
      })),
    });
  }

  const [review] = await db
    .select()
    .from(auditQaReview)
    .where(
      and(
        eq(auditQaReview.orgId, ctx.orgId),
        eq(auditQaReview.auditId, auditId),
      ),
    );

  if (!review)
    return Response.json({ error: "QA review not found" }, { status: 404 });

  const items = await db
    .select()
    .from(auditQaChecklistItem)
    .where(eq(auditQaChecklistItem.qaReviewId, review.id));

  return Response.json({ data: { ...review, checklistItems: items } });
});
