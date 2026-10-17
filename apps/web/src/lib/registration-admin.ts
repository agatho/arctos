import { withAuth, withAuditContext, isPlatformAdmin } from "@/lib/api";
import type { ApiContext } from "@/lib/api";
import { writeAuditEntry } from "@/lib/audit-entry";

const PROBLEM_JSON = { "content-type": "application/problem+json" } as const;

export function problem(
  status: number,
  slug: string,
  title: string,
  detail: string,
): Response {
  return Response.json(
    {
      type: `https://arctos.charliehund.de/errors/${slug}`,
      title,
      status,
      detail,
    },
    { status, headers: PROBLEM_JSON },
  );
}

/**
 * Gate for the registration review endpoints. Reviewing is platform-level, not
 * org-level: registration_request has no org_id because the organisation is
 * what approval creates. Returns the context, or the Response to send back.
 */
export async function requireRegistrationReviewer(): Promise<
  ApiContext | Response
> {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  if (!(await isPlatformAdmin(ctx.userId))) {
    return problem(
      403,
      "registrations-platform-only",
      "Registration review is a platform-wide action",
      "Reviewing self-service registrations decides who joins the platform " +
        "and is reserved for platform administrators.",
    );
  }
  return ctx;
}

/** Writes one chained audit entry for an admission decision. */
export async function auditRegistration(
  ctx: ApiContext,
  registrationId: string,
  action: "approve" | "reject" | "update",
  metadata: Record<string, unknown>,
  actionDetail?: string,
): Promise<void> {
  await withAuditContext(ctx, async (tx) => {
    await writeAuditEntry(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      userEmail: ctx.session.user.email,
      userName: ctx.session.user.name,
      entityType: "registration_request",
      entityId: registrationId,
      action,
      actionDetail: actionDetail ?? null,
      metadata,
    });
  });
}
