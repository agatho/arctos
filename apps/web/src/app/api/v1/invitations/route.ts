import { db, invitation, organization, user } from "@grc/db";
import { createInvitationSchema } from "@grc/shared";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
} from "@/lib/api";
import { eq, and, count, desc, isNull } from "drizzle-orm";
import { sendAccountMail } from "@/lib/account-mail";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/invitations — Create invitation (admin only)
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const body = createInvitationSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  // Check if there's already a pending invitation for this email in this org
  const existing = await db
    .select()
    .from(invitation)
    .where(
      and(
        eq(invitation.orgId, ctx.orgId),
        eq(invitation.email, body.data.email),
        eq(invitation.status, "pending"),
        isNull(invitation.deletedAt),
      ),
    )
    .limit(1);

  if (existing.length > 0) {
    return Response.json(
      { error: "A pending invitation already exists for this email" },
      { status: 409 },
    );
  }

  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(invitation)
      .values({
        orgId: ctx.orgId,
        email: body.data.email,
        role: body.data.role,
        lineOfDefense: body.data.lineOfDefense,
        language: body.data.locale,
        status: "pending",
        invitedBy: ctx.userId,
        expiresAt,
        createdBy: ctx.userId,
        updatedBy: ctx.userId,
      })
      .returning();
    return row;
  });

  if (!created) {
    return Response.json({ error: "Invitation not created" }, { status: 500 });
  }

  // [OP-285] The invitation used to be a row and nothing else: no mail was
  // ever sent, so an admin had to copy the token out of the list endpoint by
  // hand. The credential link is issued here, and the plaintext token column
  // is gone (OP-288, migration 0488).
  //
  // A failure to enqueue must not undo a created invitation; the admin can
  // re-invite. `mailed` reports it so it is not silent. It carries no token.
  const [org] = await db
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, ctx.orgId))
    .limit(1);

  const mailed = await sendAccountMail({
    purpose: "password_set",
    templateKey: "user_invited",
    email: body.data.email,
    locale: body.data.locale,
    invitationId: created.id,
    path: "set-password",
    extraData: {
      orgName: org?.name ?? "",
      roleName: body.data.role,
      inviterName: ctx.session.user?.name ?? "",
    },
  });

  return Response.json({ data: created, mailed }, { status: 201 });
});
// GET /api/v1/invitations — List invitations for current org (admin only)
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset, searchParams } = paginate(req);
  const statusFilter = searchParams.get("status");

  const conditions = [
    eq(invitation.orgId, ctx.orgId),
    isNull(invitation.deletedAt),
  ];

  if (
    statusFilter &&
    ["pending", "accepted", "expired", "revoked"].includes(statusFilter)
  ) {
    conditions.push(
      eq(
        invitation.status,
        statusFilter as "pending" | "accepted" | "expired" | "revoked",
      ),
    );
  }

  const where = and(...conditions);

  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: invitation.id,
        orgId: invitation.orgId,
        email: invitation.email,
        role: invitation.role,
        lineOfDefense: invitation.lineOfDefense,
        status: invitation.status,
        invitedBy: invitation.invitedBy,
        invitedByName: user.name,
        expiresAt: invitation.expiresAt,
        acceptedAt: invitation.acceptedAt,
        createdAt: invitation.createdAt,
        updatedAt: invitation.updatedAt,
      })
      .from(invitation)
      .leftJoin(user, eq(invitation.invitedBy, user.id))
      .where(where)
      .orderBy(desc(invitation.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(invitation).where(where),
  ]);

  return paginatedResponse(rows, total, page, limit);
});
// PATCH /api/v1/invitations — Revoke invitation (admin only)
export const PATCH = withErrorHandler(async function PATCH(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const body = await req.json();
  const invitationId = body?.id;

  if (!invitationId || typeof invitationId !== "string") {
    return Response.json({ error: "Missing invitation id" }, { status: 400 });
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(invitation)
      .set({
        status: "revoked",
        updatedBy: ctx.userId,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(invitation.id, invitationId),
          eq(invitation.orgId, ctx.orgId),
          eq(invitation.status, "pending"),
        ),
      )
      .returning();
    return row;
  });

  if (!updated) {
    return Response.json(
      { error: "Invitation not found or not in pending status" },
      { status: 404 },
    );
  }

  return Response.json({ data: updated });
});
