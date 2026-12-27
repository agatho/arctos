// [OP-401] Records shared with external auditors.
//
// GET  — admin, internal audit and compliance see every share of the
//        organisation; an external auditor sees the active shares made to
//        them, each with the title of the record.
// POST — admin, internal audit or compliance share one record (control,
//        risk, finding, document, evidence) of the organisation with an
//        external auditor of the organisation, read-only, until a date at
//        most one year ahead.

import { db, externalAuditorShare, user, userOrganizationRole } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";
import { withAuditContext, withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import {
  SHARABLE_TYPES,
  entityTitles,
  isSharableType,
} from "@/lib/external-audit-share";

const MAX_DAYS = 366;
const SHARE_ROLES = ["admin", "auditor", "compliance_officer"] as const;

const createSchema = z.object({
  externalUserId: z.string().guid(),
  entityType: z.enum(SHARABLE_TYPES as [string, ...string[]]),
  entityId: z.string().guid(),
  expiresAt: z.coerce.date(),
});

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth(...SHARE_ROLES, "external_auditor");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const sharer = (ctx.roles ?? []).some((r) =>
    (SHARE_ROLES as readonly string[]).includes(r),
  );
  const rows = await db
    .select({
      id: externalAuditorShare.id,
      externalUserId: externalAuditorShare.externalUserId,
      externalUserName: user.name,
      entityType: externalAuditorShare.entityType,
      entityId: externalAuditorShare.entityId,
      accessLevel: externalAuditorShare.accessLevel,
      expiresAt: externalAuditorShare.expiresAt,
      sharedAt: externalAuditorShare.sharedAt,
      isActive: externalAuditorShare.isActive,
      revokedAt: externalAuditorShare.revokedAt,
    })
    .from(externalAuditorShare)
    .leftJoin(user, eq(user.id, externalAuditorShare.externalUserId))
    .where(
      sharer
        ? eq(externalAuditorShare.orgId, ctx.orgId)
        : and(
            eq(externalAuditorShare.orgId, ctx.orgId),
            eq(externalAuditorShare.externalUserId, ctx.userId),
            eq(externalAuditorShare.isActive, true),
            isNull(externalAuditorShare.revokedAt),
            gt(externalAuditorShare.expiresAt, new Date()),
          ),
    )
    .orderBy(desc(externalAuditorShare.sharedAt));

  const titles = new Map<string, string>();
  for (const type of SHARABLE_TYPES) {
    const ids = rows
      .filter((r) => r.entityType === type)
      .map((r) => r.entityId);
    for (const [id, title] of await entityTitles(ctx.orgId, type, ids)) {
      titles.set(`${type}:${id}`, title);
    }
  }
  const now = Date.now();
  return Response.json({
    data: rows.map((r) => ({
      ...r,
      entityTitle: titles.get(`${r.entityType}:${r.entityId}`) ?? null,
      state: r.revokedAt
        ? "revoked"
        : r.expiresAt.getTime() <= now
          ? "expired"
          : r.isActive
            ? "active"
            : "inactive",
    })),
  });
});

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(...SHARE_ROLES);
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const { externalUserId, entityType, entityId, expiresAt } = body.data;
  const expires = expiresAt.getTime();
  if (expires <= Date.now() || expires > Date.now() + MAX_DAYS * 86_400_000) {
    return Response.json(
      {
        error: `expiresAt must lie in the future, at most ${MAX_DAYS} days ahead`,
      },
      { status: 422 },
    );
  }
  if (!isSharableType(entityType)) {
    return Response.json({ error: "Unknown entityType" }, { status: 422 });
  }
  const titles = await entityTitles(ctx.orgId, entityType, [entityId]);
  if (!titles.has(entityId)) {
    return Response.json(
      {
        error: "entityId does not refer to a record of this organization",
        detailCode: "related_not_in_org",
      },
      { status: 422 },
    );
  }
  const [member] = await db
    .select({ id: userOrganizationRole.userId })
    .from(userOrganizationRole)
    .where(
      and(
        eq(userOrganizationRole.userId, externalUserId),
        eq(userOrganizationRole.orgId, ctx.orgId),
        eq(userOrganizationRole.role, "external_auditor"),
        isNull(userOrganizationRole.deletedAt),
      ),
    );
  if (!member) {
    return Response.json(
      {
        error: "externalUserId is not an external auditor of this organization",
        detailCode: "not_external_auditor",
      },
      { status: 422 },
    );
  }

  const row = await withAuditContext(ctx, async (tx) => {
    // One active share per auditor and record: a new one replaces it. A
    // share that has already expired is left alone -- marking it revoked
    // would rewrite how it ended.
    await tx
      .update(externalAuditorShare)
      .set({ isActive: false, revokedAt: new Date() })
      .where(
        and(
          eq(externalAuditorShare.orgId, ctx.orgId),
          eq(externalAuditorShare.externalUserId, externalUserId),
          eq(externalAuditorShare.entityType, entityType),
          eq(externalAuditorShare.entityId, entityId),
          isNull(externalAuditorShare.revokedAt),
          gt(externalAuditorShare.expiresAt, new Date()),
        ),
      );
    const [created] = await tx
      .insert(externalAuditorShare)
      .values({
        orgId: ctx.orgId,
        externalUserId,
        entityType,
        entityId,
        accessLevel: "read",
        expiresAt,
        sharedBy: ctx.userId,
      })
      .returning();
    return created;
  });
  return Response.json({ data: row }, { status: 201 });
});
