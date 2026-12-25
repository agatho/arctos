import { db, contentRequest } from "@grc/db";
import { sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { todayIso } from "@/lib/admin-workflows";
import { contentRequestScope } from "@/lib/content-requests";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] GET /api/v1/content-requests/stats — the four figures of the
// content-request page, over the requests the caller may see:
//   open      pending / in progress and not past the deadline
//   overdue   pending / in progress and past the deadline
//   answered  completed
//   avgResponseTimeDays  mean of (responded_at − created_at) over the
//             answered ones, in days; 0 when none has been answered
export const GET = withErrorHandler(async function GET() {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const today = todayIso();
  const isOpen = sql`${contentRequest.status} IN ('pending', 'in_progress')`;
  const [row] = await db
    .select({
      open: sql<number>`(count(*) FILTER (WHERE ${isOpen} AND (${contentRequest.dueDate} IS NULL OR ${contentRequest.dueDate} >= ${today})))::int`,
      overdue: sql<number>`(count(*) FILTER (WHERE ${isOpen} AND ${contentRequest.dueDate} < ${today}))::int`,
      answered: sql<number>`(count(*) FILTER (WHERE ${contentRequest.status} = 'completed'))::int`,
      avgResponseTimeDays: sql<number>`coalesce(avg(extract(epoch FROM (${contentRequest.respondedAt} - ${contentRequest.createdAt})) / 86400) FILTER (WHERE ${contentRequest.status} = 'completed' AND ${contentRequest.respondedAt} IS NOT NULL), 0)::float8`,
    })
    .from(contentRequest)
    .where(contentRequestScope(ctx));

  return Response.json({
    data: {
      open: Number(row?.open ?? 0),
      overdue: Number(row?.overdue ?? 0),
      answered: Number(row?.answered ?? 0),
      avgResponseTimeDays: Number(row?.avgResponseTimeDays ?? 0),
    },
  });
});
