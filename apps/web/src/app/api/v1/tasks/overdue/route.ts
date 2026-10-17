// [OP-346] Data source of the catalogue widget `table_overdue_tasks`
// (migration 0030). The catalogue named this path and nothing served it.
//
// Visibility is the task list's own (api/v1/tasks): admin and risk_manager
// see every task of the organisation, everyone else only their own. A widget
// must not show more than the list it summarises.
import { db, userOrganizationRole } from "@grc/db";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { overdueTasks } from "@/lib/dashboard/widget-data";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";

export const GET = withErrorHandler(async function GET() {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const [privileged] = await db
    .select({ role: userOrganizationRole.role })
    .from(userOrganizationRole)
    .where(
      and(
        eq(userOrganizationRole.userId, ctx.userId),
        eq(userOrganizationRole.orgId, ctx.orgId),
        inArray(userOrganizationRole.role, ["admin", "risk_manager"]),
        isNull(userOrganizationRole.deletedAt),
      ),
    );

  return Response.json(
    await overdueTasks(ctx.orgId, privileged ? {} : { assigneeId: ctx.userId }),
  );
});
