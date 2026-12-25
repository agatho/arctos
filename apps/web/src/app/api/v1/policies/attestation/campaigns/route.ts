import { db, attestationCampaign, attestationResponse } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  createAttestationCampaignSchema,
  listAttestationCampaignsQuerySchema,
} from "@grc/shared";
import { withAuth, withAuditContext, paginate } from "@/lib/api";
import { parseQueryParams } from "@/lib/query-schema";
import {
  checkCampaignReferences,
  listedCampaign,
  presentCampaignForList,
} from "@/lib/policy-attestation";
import { readJsonBody, validationFailed } from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-474] Attestation campaigns — a set of users confirms a statement by a
// due date. Launching (…/status) creates one response per user and notifies
// the users. [OP-487] Training, rights recertification and access reviews;
// policies go through policy distributions.

// GET /api/v1/policies/attestation/campaigns
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("dms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset, searchParams } = paginate(req);
  const q = parseQueryParams(listAttestationCampaignsQuerySchema, searchParams);
  if (!q.ok)
    return Response.json(
      { error: q.message, details: q.details },
      { status: 422 },
    );

  const conditions = [eq(attestationCampaign.orgId, ctx.orgId), listedCampaign];
  if (q.data.status)
    conditions.push(eq(attestationCampaign.status, q.data.status));

  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(attestationCampaign)
      .where(and(...conditions))
      .orderBy(desc(attestationCampaign.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(attestationCampaign)
      .where(and(...conditions)),
  ]);

  const ids = rows.map((r) => r.id);
  const tallies =
    ids.length === 0
      ? []
      : await db
          .select({
            campaignId: attestationResponse.campaignId,
            total: sql<number>`count(*)::int`,
            confirmed: sql<number>`count(*) FILTER (WHERE ${attestationResponse.response} = ${"acknowledged"})::int`,
          })
          .from(attestationResponse)
          .where(inArray(attestationResponse.campaignId, ids))
          .groupBy(attestationResponse.campaignId);
  const byCampaign = new Map(tallies.map((t) => [t.campaignId, t]));
  const today = new Date().toISOString().slice(0, 10);

  return Response.json({
    data: rows.map((r) =>
      presentCampaignForList(
        r,
        byCampaign.get(r.id) ?? { total: 0, confirmed: 0 },
        today,
      ),
    ),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

// POST /api/v1/policies/attestation/campaigns — creates a draft.
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "dpo",
    "compliance_officer",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("dms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createAttestationCampaignSchema.safeParse(
    await readJsonBody(req),
  );
  if (!body.success) return validationFailed(body.error);
  const d = body.data;

  const controlIds = [...new Set(d.controlIds)];
  const targetUsers = [...new Set(d.targetUsers)];
  const refError = await checkCampaignReferences(
    ctx.orgId,
    controlIds,
    targetUsers,
  );
  // [OP-506] Every refusal of checkCampaignReferences names a record outside the organisation.
  if (refError)
    return Response.json(
      { error: refError, detailCode: "related_not_in_org" },
      { status: 422 },
    );

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(attestationCampaign)
      .values({
        orgId: ctx.orgId,
        name: d.name,
        description: d.description,
        campaignType: d.campaignType,
        targetRole: d.targetRole ?? null,
        targetUsers,
        controlIds,
        dueDate: d.dueDate,
        reminderDays: d.reminderDays,
        status: "draft",
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });

  return Response.json(
    {
      data: presentCampaignForList(
        created,
        { total: 0, confirmed: 0 },
        new Date().toISOString().slice(0, 10),
      ),
    },
    { status: 201 },
  );
});
