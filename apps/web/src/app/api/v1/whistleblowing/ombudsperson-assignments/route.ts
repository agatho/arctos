// [OP-399] Case assignments of the ombudsperson.
//
// GET  — the whistleblowing officer sees every assignment, an ombudsperson
//        their own active ones.
// POST — the whistleblowing officer assigns a case of the organisation to an
//        ombudsperson of the organisation, read-only or to handle, until a
//        date at most one year ahead.

import {
  db,
  user,
  userOrganizationRole,
  wbCase,
  wbOmbudspersonAssignment,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";
import { withAuditContext, withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { caseInOrg } from "@/lib/whistleblowing-access";

const MAX_DAYS = 366;

const createSchema = z.object({
  ombudspersonUserId: z.string().guid(),
  caseId: z.string().guid(),
  scope: z.enum(["read", "handle"]),
  expiresAt: z.coerce.date(),
});

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("whistleblowing_officer", "ombudsperson");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule(
    "whistleblowing",
    ctx.orgId,
    req.method,
  );
  if (moduleCheck) return moduleCheck;

  const officer = (ctx.roles ?? []).includes("whistleblowing_officer");
  const rows = await db
    .select({
      id: wbOmbudspersonAssignment.id,
      caseId: wbOmbudspersonAssignment.caseId,
      caseNumber: wbCase.caseNumber,
      ombudspersonUserId: wbOmbudspersonAssignment.ombudspersonUserId,
      ombudspersonName: user.name,
      scope: wbOmbudspersonAssignment.scope,
      assignedAt: wbOmbudspersonAssignment.assignedAt,
      expiresAt: wbOmbudspersonAssignment.expiresAt,
      isActive: wbOmbudspersonAssignment.isActive,
      revokedAt: wbOmbudspersonAssignment.revokedAt,
    })
    .from(wbOmbudspersonAssignment)
    .innerJoin(wbCase, eq(wbCase.id, wbOmbudspersonAssignment.caseId))
    .leftJoin(user, eq(user.id, wbOmbudspersonAssignment.ombudspersonUserId))
    .where(
      officer
        ? eq(wbOmbudspersonAssignment.orgId, ctx.orgId)
        : and(
            eq(wbOmbudspersonAssignment.orgId, ctx.orgId),
            eq(wbOmbudspersonAssignment.ombudspersonUserId, ctx.userId),
            eq(wbOmbudspersonAssignment.isActive, true),
            isNull(wbOmbudspersonAssignment.revokedAt),
            gt(wbOmbudspersonAssignment.expiresAt, new Date()),
          ),
    )
    .orderBy(desc(wbOmbudspersonAssignment.assignedAt));

  const now = Date.now();
  return Response.json({
    data: rows.map((r) => ({
      ...r,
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
  const ctx = await withAuth("whistleblowing_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule(
    "whistleblowing",
    ctx.orgId,
    req.method,
  );
  if (moduleCheck) return moduleCheck;

  const body = createSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const expires = body.data.expiresAt.getTime();
  if (expires <= Date.now() || expires > Date.now() + MAX_DAYS * 86_400_000) {
    return Response.json(
      {
        error: `expiresAt must lie in the future, at most ${MAX_DAYS} days ahead`,
      },
      { status: 422 },
    );
  }
  if (!(await caseInOrg(ctx.orgId, body.data.caseId))) {
    return Response.json({ error: "Case not found" }, { status: 404 });
  }
  const [member] = await db
    .select({ id: userOrganizationRole.userId })
    .from(userOrganizationRole)
    .where(
      and(
        eq(userOrganizationRole.userId, body.data.ombudspersonUserId),
        eq(userOrganizationRole.orgId, ctx.orgId),
        eq(userOrganizationRole.role, "ombudsperson"),
        isNull(userOrganizationRole.deletedAt),
      ),
    );
  if (!member) {
    return Response.json(
      {
        error: "ombudspersonUserId is not an ombudsperson of this organization",
      },
      { status: 422 },
    );
  }

  const row = await withAuditContext(ctx, async (tx) => {
    // One active assignment per ombudsperson and case: a new one replaces it.
    await tx
      .update(wbOmbudspersonAssignment)
      .set({ isActive: false, revokedAt: new Date() })
      .where(
        and(
          eq(wbOmbudspersonAssignment.orgId, ctx.orgId),
          eq(wbOmbudspersonAssignment.caseId, body.data.caseId),
          eq(
            wbOmbudspersonAssignment.ombudspersonUserId,
            body.data.ombudspersonUserId,
          ),
          isNull(wbOmbudspersonAssignment.revokedAt),
        ),
      );
    const [created] = await tx
      .insert(wbOmbudspersonAssignment)
      .values({
        orgId: ctx.orgId,
        ombudspersonUserId: body.data.ombudspersonUserId,
        caseId: body.data.caseId,
        scope: body.data.scope,
        assignedBy: ctx.userId,
        expiresAt: body.data.expiresAt,
      })
      .returning();
    return created;
  });
  return Response.json({ data: row }, { status: 201 });
});
