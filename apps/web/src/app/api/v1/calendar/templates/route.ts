// [OP-501] GET /api/v1/calendar/templates — the compliance calendar templates
// (platform catalog c1040000-…, migration 0519) with their schedule, the
// first due date from today, whether the template's module is switched on for
// the organisation, and the first dates of events already created from it.
//
// The calendar itself has no module key (manual events are always shown, see
// calendar-aggregation.ts), so there is no route-level requireModule; each
// template is checked against its own module (module_scope) instead, here
// for display and in .../apply for writing.

import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { listCalendarTemplates } from "@/lib/services/calendar-templates";

export const GET = withErrorHandler(async function GET() {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const today = new Date().toISOString().slice(0, 10);
  const data = await listCalendarTemplates(ctx.orgId, today);
  return Response.json({ data, total: data.length });
});
