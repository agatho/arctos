import { db, evidenceRequest, control, audit, notification } from "@grc/db";
import { requireModule } from "@grc/auth";
import { createEvidenceRequestSchema } from "@grc/shared";
import { and, desc, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { withAuth, withAuditContext, paginate } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { catalogueNotification } from "@/lib/notification-text";
import { parseQueryParams } from "@/lib/query-schema";
import { checkOrgMember, checkOrgRefs } from "@/lib/org-refs";
import {
  isoToday,
  selectEvidenceRequests,
  toEvidenceRequestDto,
} from "@/lib/evidence-requests";

// [OP-472] /api/v1/evidence-requests — a reviewer asks a colleague for
// evidence on a control or an audit (table `evidence_request`).
//
// GET answers with the dashboard the page renders: the KPI counts over ALL
// requests of the organisation plus one page of requests.

const listQuerySchema = z.object({
  status: z
    .enum(["open", "overdue", "submitted", "accepted", "rejected", "cancelled"])
    .optional(),
  /** assigned: requests I must answer; requested: requests I raised. */
  scope: z.enum(["all", "assigned", "requested"]).default("all"),
  controlId: z.string().guid().optional(),
  auditId: z.string().guid().optional(),
});

const OPEN_STATUSES = ["open", "pending"];

// GET /api/v1/evidence-requests
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset, searchParams } = paginate(req);
  const q = parseQueryParams(listQuerySchema, searchParams);
  if (!q.ok) {
    return Response.json(
      { error: q.message, details: q.details },
      { status: 422 },
    );
  }

  const orgWhere = eq(evidenceRequest.orgId, ctx.orgId);
  const conditions: SQL[] = [orgWhere];
  if (q.data.scope === "assigned") {
    conditions.push(eq(evidenceRequest.requestedFrom, ctx.userId));
  } else if (q.data.scope === "requested") {
    conditions.push(eq(evidenceRequest.requestedBy, ctx.userId));
  }
  if (q.data.controlId) {
    conditions.push(eq(evidenceRequest.controlId, q.data.controlId));
  }
  if (q.data.auditId) {
    conditions.push(eq(evidenceRequest.auditId, q.data.auditId));
  }
  switch (q.data.status) {
    case undefined:
      break;
    case "open":
      conditions.push(inArray(evidenceRequest.status, OPEN_STATUSES));
      conditions.push(
        sql`(${evidenceRequest.dueDate} IS NULL OR ${evidenceRequest.dueDate} >= current_date)`,
      );
      break;
    case "overdue":
      conditions.push(inArray(evidenceRequest.status, OPEN_STATUSES));
      conditions.push(sql`${evidenceRequest.dueDate} < current_date`);
      break;
    case "submitted":
      conditions.push(
        or(
          eq(evidenceRequest.status, "submitted"),
          eq(evidenceRequest.status, "provided"),
        )!,
      );
      break;
    default:
      conditions.push(eq(evidenceRequest.status, q.data.status));
  }
  const where = and(...conditions);

  const isOpen = sql`${evidenceRequest.status} IN ('open', 'pending')`;
  const [rows, [totals], [kpis]] = await Promise.all([
    selectEvidenceRequests(where)
      .orderBy(desc(evidenceRequest.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(evidenceRequest)
      .where(where),
    db
      .select({
        open: sql<number>`(count(*) FILTER (WHERE ${isOpen} AND (${evidenceRequest.dueDate} IS NULL OR ${evidenceRequest.dueDate} >= current_date)))::int`,
        overdue: sql<number>`(count(*) FILTER (WHERE ${isOpen} AND ${evidenceRequest.dueDate} < current_date))::int`,
        answered: sql<number>`(count(*) FILTER (WHERE ${evidenceRequest.respondedAt} IS NOT NULL))::int`,
        avgResponseDays: sql<
          number | null
        >`round((avg(extract(epoch FROM (${evidenceRequest.respondedAt} - ${evidenceRequest.createdAt})) / 86400) FILTER (WHERE ${evidenceRequest.respondedAt} IS NOT NULL))::numeric, 1)::float8`,
      })
      .from(evidenceRequest)
      .where(orgWhere),
  ]);

  const today = isoToday();
  const total = totals?.total ?? 0;
  return Response.json({
    data: {
      open: kpis?.open ?? 0,
      overdue: kpis?.overdue ?? 0,
      answered: kpis?.answered ?? 0,
      avgResponseDays: kpis?.avgResponseDays ?? null,
      requests: rows.map((r) => toEvidenceRequestDto(r, today)),
    },
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

// POST /api/v1/evidence-requests — raise a request and notify the assignee
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(
    "admin",
    "auditor",
    "risk_manager",
    "control_owner",
    "compliance_officer",
    "ciso",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createEvidenceRequestSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const d = body.data;

  const memberError = await checkOrgMember(
    ctx.orgId,
    "requestedFrom",
    d.requestedFrom,
  );
  if (memberError) return memberError;
  const refError = await checkOrgRefs(ctx.orgId, [
    { field: "controlId", id: d.controlId, table: control },
    { field: "auditId", id: d.auditId, table: audit },
  ]);
  if (refError) return refError;

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(evidenceRequest)
      .values({
        orgId: ctx.orgId,
        title: d.title,
        description: d.description ?? null,
        requestedFrom: d.requestedFrom,
        requestedBy: ctx.userId,
        controlId: d.controlId ?? null,
        auditId: d.auditId ?? null,
        dueDate: d.dueDate ?? null,
        priority: d.priority,
        status: "open",
      })
      .returning();

    if (d.requestedFrom !== ctx.userId) {
      // [OP-497] A request without a due date has its own key instead of
      // "Due: -"; the stored text comes from the same catalogue entry.
      const text = d.dueDate
        ? catalogueNotification("evidence_request_assigned", {
            requestTitle: d.title,
            dueDate: d.dueDate,
          })
        : catalogueNotification("evidence_request_assigned_undated", {
            requestTitle: d.title,
          });
      await tx.insert(notification).values({
        userId: d.requestedFrom,
        orgId: ctx.orgId,
        type: "task_assigned",
        entityType: "evidence_request",
        entityId: row.id,
        title: text.title,
        message: text.message,
        channel: "both",
        templateKey: "evidence_request_assigned",
        templateData: {
          evidenceRequestId: row.id,
          requestTitle: d.title,
          dueDate: d.dueDate ?? null,
          priority: d.priority,
          // [OP-472] Resolved in the reader's language (app and mail).
          bodyKey: text.bodyKey,
          bodyParams: text.bodyParams,
        },
        createdBy: ctx.userId,
      });
    }
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
