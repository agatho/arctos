import { db } from "@grc/db";
import { sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// DELETE /api/v1/notifications/scheduled/:id — Cancel a scheduled notification (admin only)
// Only cancellable if no email_delivery row for it has reached status='sent'.
// Performs soft delete.
export const DELETE = withErrorHandler(async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const { id } = await params;

  // [Whole-branch review, Important 4] `email_sent_at IS NULL` used to gate
  // both the pre-check below AND the UPDATE's WHERE clause. That column is
  // never written by this branch's code any more (see the GET handler's
  // comment in ../route.ts for why), so it was permanently NULL and this
  // gate ALWAYS let the cancellation through — an operator could "cancel" a
  // notification whose mail had already gone out and believe they had
  // stopped it. The ledger (`email_delivery.status = 'sent'`) is the only
  // thing that still knows whether it actually went out.
  const existing = await db.execute(sql`
    SELECT n.id, n.scheduled_for,
           EXISTS (
             SELECT 1 FROM email_delivery ed
              WHERE ed.notification_id = n.id AND ed.status = 'sent'
           ) AS already_sent
    FROM notification n
    WHERE n.id = ${id}
      AND n.org_id = ${ctx.orgId}
      AND n.deleted_at IS NULL
  `);

  if (!existing[0]) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const record = existing[0] as Record<string, unknown>;

  if (!record.scheduled_for) {
    return Response.json(
      { error: "This notification is not a scheduled notification" },
      { status: 422 },
    );
  }

  if (record.already_sent) {
    return Response.json(
      { error: "Cannot cancel a notification that has already been sent" },
      { status: 422 },
    );
  }

  const deleted = await withAuditContext(ctx, async (tx) => {
    const rows = await tx.execute(sql`
      UPDATE notification
      SET deleted_at = now(),
          deleted_by = ${ctx.userId},
          updated_by = ${ctx.userId}
      WHERE id = ${id}
        AND org_id = ${ctx.orgId}
        AND deleted_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM email_delivery ed
           WHERE ed.notification_id = notification.id AND ed.status = 'sent'
        )
      RETURNING id
    `);
    return rows[0];
  });

  if (!deleted) {
    return Response.json(
      { error: "Not found or already sent" },
      { status: 404 },
    );
  }

  return Response.json({ data: { id, cancelled: true } });
});
