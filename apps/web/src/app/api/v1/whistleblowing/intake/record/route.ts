// [OP-400] POST /api/v1/whistleblowing/intake/record — the reporting office
// records a report it received by telephone, post or in person (HinSchG
// section 16 requires those channels besides the web form), or an
// ombudsperson passes one on. Same encrypted intake as the web form; the
// reporting person receives the mailbox token to follow the case.
//
// GET — reports per channel, this year and in total (officer only).

import { db, wbReport } from "@grc/db";
import { requireModule } from "@grc/auth";
import { submitReportSchema } from "@grc/shared";
import { count, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { recordWhistleblowingReport } from "@/lib/whistleblowing-intake";
import { recordOmbudspersonActivity } from "@/lib/whistleblowing-access";

const recordSchema = submitReportSchema.extend({
  channel: z.enum(["telephone", "postal", "walk_in", "ombudsperson"]),
});

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("whistleblowing_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule(
    "whistleblowing",
    ctx.orgId,
    req.method,
  );
  if (moduleCheck) return moduleCheck;

  const rows = await db
    .select({
      channel: wbReport.channel,
      total: count(),
      thisYear: sql<number>`count(*) FILTER (WHERE extract(year FROM ${wbReport.submittedAt}) = extract(year FROM now()))::int`,
    })
    .from(wbReport)
    .where(eq(wbReport.orgId, ctx.orgId))
    .groupBy(wbReport.channel);
  return Response.json({ data: rows });
});

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("whistleblowing_officer", "ombudsperson");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule(
    "whistleblowing",
    ctx.orgId,
    req.method,
  );
  if (moduleCheck) return moduleCheck;

  const body = recordSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const officer = (ctx.roles ?? []).includes("whistleblowing_officer");
  if (!officer && body.data.channel !== "ombudsperson") {
    return Response.json(
      { error: "An ombudsperson records reports with channel 'ombudsperson'" },
      { status: 403 },
    );
  }

  const { channel, ...report } = body.data;
  const result = await recordWhistleblowingReport(ctx.orgId, report, channel);
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: result.status });
  }
  await recordOmbudspersonActivity(ctx, "record_report", null, {
    caseNumber: result.caseNumber,
  });
  return Response.json(
    {
      data: {
        caseNumber: result.caseNumber,
        mailboxToken: result.mailboxToken,
        tokenExpiresAt: result.tokenExpiresAt.toISOString(),
        acknowledgeDeadline: result.acknowledgeDeadline.toISOString(),
      },
    },
    { status: 201 },
  );
});
