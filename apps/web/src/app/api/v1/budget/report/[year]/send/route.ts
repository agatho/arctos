import { randomUUID } from "node:crypto";
import { db, organization, user } from "@grc/db";
import { enqueueEmail, MAIL_PRIORITY } from "@grc/mail";
import type { EnqueueResult } from "@grc/mail";
import { budgetReportSendSchema } from "@grc/shared";
import { eq, inArray, sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { problem } from "@/lib/api-errors";
import { budgetIdParam } from "@/lib/budget/year-budget";
import {
  buildBudgetYearReport,
  money,
  parseReportYear,
} from "@/lib/budget/year-report";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see the other budget routes).
import { withErrorHandler } from "@/lib/api-wrapper";

/** Why a mail was not queued ([OP-507] also a reserved or blocked domain). */
type EnqueueRefusal = Extract<EnqueueResult, { enqueued: false }>["reason"];

// POST /api/v1/budget/report/:year/send — { recipients?: string[], budgetId? }
//
// [OP-471] "Send via email" on budget/report/[year]. Queues one mail per
// recipient in the outbox (@grc/mail enqueueEmail; the worker delivers it).
// Without recipients -- the page sends none -- the report goes to the
// requesting user. The mail carries the report's key figures, formatted in
// the recipient's language (a recipient who is a platform user gets their
// own language, anyone else the sender's), and the link to the full report,
// which offers the PDF. The outbox has no attachments, so the PDF itself is
// not attached.
//
// Each send gets its own idempotency key: sending the report again on
// purpose must not be swallowed as a duplicate of the last send.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ year: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const requestId = req.headers.get("x-request-id") ?? "";

  const year = parseReportYear((await params).year);
  const raw = await req.text();
  let json: unknown = {};
  try {
    json = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    json = null;
  }
  const body = budgetReportSendSchema.safeParse(json);
  if (year === null || !body.success) {
    return problem.validation({
      requestId,
      instance: req.url,
      errors: [
        ...(year === null
          ? [{ path: "year", message: "must be an integer 2020-2099" }]
          : []),
        ...(body.success
          ? []
          : body.error.issues.map((i) => ({
              path: i.path.map(String).join("."),
              message: i.message,
            }))),
      ],
    });
  }

  const senderEmail = ctx.session.user.email ?? "";
  const recipients = [
    ...new Set(
      (body.data.recipients ?? [senderEmail])
        .map((r) => r.trim())
        .filter((r) => r.length > 0),
    ),
  ];
  if (recipients.length === 0) {
    return problem.validation({
      requestId,
      instance: req.url,
      errors: [
        {
          path: "recipients",
          message: "no recipients given and the sender has no email address",
        },
      ],
    });
  }

  const report = await buildBudgetYearReport(
    ctx.orgId,
    year,
    body.data.budgetId ?? budgetIdParam(req),
  );
  if (!report) {
    return problem.notFound({
      requestId,
      instance: req.url,
      detail: `No budget for ${year}`,
    });
  }

  const lower = recipients.map((r) => r.toLowerCase());
  const [users, [sender], [org]] = await Promise.all([
    db
      .select({ email: user.email, language: user.language })
      .from(user)
      .where(inArray(sql`lower(${user.email})`, lower)),
    db
      .select({ name: user.name, language: user.language })
      .from(user)
      .where(eq(user.id, ctx.userId))
      .limit(1),
    db
      .select({ name: organization.name })
      .from(organization)
      .where(eq(organization.id, ctx.orgId))
      .limit(1),
  ]);
  const langOf = (v: string | null | undefined): "de" | "en" =>
    v === "en" ? "en" : "de";
  const languageByAddress = new Map(
    users.map((u) => [u.email.toLowerCase(), langOf(u.language)]),
  );
  const senderLanguage = langOf(sender?.language);
  const senderName = sender?.name || ctx.session.user.name || senderEmail;

  const base = (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.AUTH_URL ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");
  const sendId = randomUUID();

  const results: Array<{
    to: string;
    status: "queued" | EnqueueRefusal;
  }> = [];
  for (const to of recipients) {
    const locale = languageByAddress.get(to.toLowerCase()) ?? senderLanguage;
    const m = (v: number) => money(v, report.currency, locale);
    const result = await enqueueEmail({
      to,
      templateKey: "budget_report_shared",
      priority: MAIL_PRIORITY.operational,
      locale,
      orgId: ctx.orgId,
      userId: ctx.userId,
      idempotencyKey: `budget-report:${report.budgetId}:${year}:${sendId}:${to.toLowerCase()}`,
      data: {
        title: `${year} — ${report.budgetName}`,
        bodyKey: "budget_report_shared",
        bodyParams: {
          year,
          budgetName: report.budgetName,
          senderName,
          totalBudget: m(report.totalBudget),
          totalActual: m(report.totalActual),
          totalForecast: m(report.totalForecast),
          delta: `${report.delta > 0 ? "+" : ""}${m(report.delta)}`,
        },
        actionUrl: `${base}/budget/report/${year}`,
        orgName: org?.name,
      },
    });
    results.push({
      to,
      status: result.enqueued ? "queued" : result.reason,
    });
  }

  return Response.json(
    {
      data: {
        year,
        budgetId: report.budgetId,
        queued: results.filter((r) => r.status === "queued").length,
        recipients: results,
      },
    },
    { status: 202 },
  );
});
