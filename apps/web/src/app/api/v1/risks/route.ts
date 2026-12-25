import {
  db,
  risk,
  workItem,
  user,
  userOrganizationRole,
  notification,
} from "@grc/db";
import { createRiskSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import {
  eq,
  and,
  isNull,
  count,
  desc,
  asc,
  inArray,
  ilike,
  gte,
  lte,
  or,
} from "drizzle-orm";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
} from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { emitEntityCreated } from "@/lib/entity-events";
import { log } from "@/lib/logger";
import type { SQL } from "drizzle-orm";

// POST /api/v1/risks — Create risk
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "control_owner",
    "process_owner",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  // #WAVE6-VAL-01: ZodError now bubbles to the wrapper which produces
  // RFC-7807 problem+json with field-level errors. Old shape
  // ({error, details: fieldErrors}) is gone; new shape has both
  // `errors` (RFC 7807 §3.2) AND `fieldErrors` (legacy extension)
  // so clients can pick whichever they parse.
  const parsed = createRiskSchema.parse(await req.json());
  const body = { data: parsed };

  // Validate owner is in same org
  if (body.data.ownerId) {
    const [ownerRole] = await db
      .select({ id: userOrganizationRole.userId })
      .from(userOrganizationRole)
      .where(
        and(
          eq(userOrganizationRole.userId, body.data.ownerId),
          eq(userOrganizationRole.orgId, ctx.orgId),
          isNull(userOrganizationRole.deletedAt),
        ),
      );
    if (!ownerRole) {
      return Response.json(
        { error: "Owner not found in this organization" },
        { status: 422 },
      );
    }
  }

  // Pre-compute scores from assessment input so the wizard's Step-2 values
  // survive the create round-trip. Risk-status follows the lifecycle: a risk
  // with both inherent dimensions filled is at least 'assessed' (ISO 31000).
  const inhL = body.data.inherentLikelihood;
  const inhI = body.data.inherentImpact;
  const resL = body.data.residualLikelihood;
  const resI = body.data.residualImpact;
  const inherentScore = inhL != null && inhI != null ? inhL * inhI : null;
  const residualScore = resL != null && resI != null ? resL * resI : null;
  const initialStatus: "identified" | "assessed" | "treated" =
    body.data.treatmentStrategy != null
      ? "treated"
      : inherentScore != null
        ? "assessed"
        : "identified";

  const logger = log.withContext({
    route: "POST /api/v1/risks",
    userId: ctx.userId,
    orgId: ctx.orgId,
  });

  try {
    const created = await withAuditContext(ctx, async (tx) => {
      // Create work item for the risk
      const [wi] = await tx
        .insert(workItem)
        .values({
          orgId: ctx.orgId,
          typeKey: "risk",
          name: body.data.title,
          status: "draft",
          responsibleId: body.data.ownerId,
          grcPerspective: ["erm"],
          createdBy: ctx.userId,
          updatedBy: ctx.userId,
        })
        .returning();

      // Create the risk
      const [row] = await tx
        .insert(risk)
        .values({
          orgId: ctx.orgId,
          workItemId: wi.id,
          title: body.data.title,
          description: body.data.description,
          riskCategory: body.data.riskCategory,
          riskSource: body.data.riskSource,
          status: initialStatus,
          ownerId: body.data.ownerId,
          department: body.data.department,
          reviewDate: body.data.reviewDate,
          inherentLikelihood: inhL,
          inherentImpact: inhI,
          residualLikelihood: resL,
          residualImpact: resI,
          riskScoreInherent: inherentScore,
          riskScoreResidual: residualScore,
          treatmentStrategy: body.data.treatmentStrategy,
          treatmentRationale: body.data.treatmentRationale,
          financialImpactMin: body.data.financialImpactMin?.toString(),
          financialImpactMax: body.data.financialImpactMax?.toString(),
          financialImpactExpected:
            body.data.financialImpactExpected?.toString(),
          catalogEntryId: body.data.catalogEntryId,
          catalogSource: body.data.catalogSource,
          createdBy: ctx.userId,
          updatedBy: ctx.userId,
        })
        .returning();

      // Send notification to owner
      if (body.data.ownerId && body.data.ownerId !== ctx.userId) {
        await tx.insert(notification).values({
          userId: body.data.ownerId,
          orgId: ctx.orgId,
          type: "task_assigned",
          entityType: "risk",
          entityId: row.id,
          title: `Risk assigned to you: ${body.data.title}`,
          message: body.data.description ?? null,
          channel: "both",
          templateKey: "risk_owner_assigned",
          templateData: {
            riskId: row.id,
            riskTitle: body.data.title,
            assignedBy: ctx.userId,
            // [OP-448] Resolved in the reader's language (app and mail).
            bodyKey: "risk_owner_assigned",
            bodyParams: {
              riskTitle: body.data.title,
              description: body.data.description ?? "",
            },
          },
          createdBy: ctx.userId,
        });
      }

      return { ...row, elementId: wi.elementId };
    });

    // Webhook fan-out (best-effort, after commit — never fails the request)
    emitEntityCreated({
      orgId: ctx.orgId,
      entityType: "risk",
      entityId: created.id,
      userId: ctx.userId,
      data: created,
    });

    return Response.json({ data: created }, { status: 201 });
  } catch (err) {
    // Surface the underlying DB error to logs (constraint name, column, etc.)
    // so a 500 has a real footprint instead of vanishing into the abyss.
    // The client still gets a generic message — never expose driver detail.
    const errObj = err as { code?: string; detail?: string; message?: string };
    logger.error("risk create failed", {
      pgCode: errObj.code,
      pgDetail: errObj.detail,
      message: errObj.message,
    });
    return Response.json(
      { error: "Failed to create risk", code: errObj.code ?? "internal" },
      { status: 500 },
    );
  }
});

// GET /api/v1/risks — List risks with filters
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  // #NIGHT-060: strict allow-list — anything outside this set throws
  // PaginationError → 422. Catches both common typos AND completely
  // unknown params (?xyz=abc, ?unknown=true) that previously silently
  // returned page 1 with no filter applied.
  const { page, limit, offset, searchParams } = paginate(req, {
    allowedParams: [
      "status",
      "category",
      "ownerId",
      "department",
      "appetiteExceeded",
      "scoreMin",
      "scoreMax",
      "search",
      "sort",
      "sortDir",
    ],
  });

  const conditions: SQL[] = [eq(risk.orgId, ctx.orgId), isNull(risk.deletedAt)];

  // Status filter (multi-value)
  const statusParam = searchParams.get("status");
  if (statusParam) {
    const statuses = statusParam.split(",") as Array<
      "identified" | "assessed" | "treated" | "accepted" | "closed"
    >;
    conditions.push(inArray(risk.status, statuses));
  }

  // Category filter (multi-value)
  const categoryParam = searchParams.get("category");
  if (categoryParam) {
    const categories = categoryParam.split(",") as Array<
      | "strategic"
      | "operational"
      | "financial"
      | "compliance"
      | "cyber"
      | "reputational"
      | "esg"
    >;
    conditions.push(inArray(risk.riskCategory, categories));
  }

  // Owner filter
  const ownerId = searchParams.get("ownerId");
  if (ownerId) {
    conditions.push(eq(risk.ownerId, ownerId));
  }

  // Department filter
  const department = searchParams.get("department");
  if (department) {
    conditions.push(eq(risk.department, department));
  }

  // Appetite exceeded filter
  const appetiteExceeded = searchParams.get("appetiteExceeded");
  if (appetiteExceeded === "true") {
    conditions.push(eq(risk.riskAppetiteExceeded, true));
  } else if (appetiteExceeded === "false") {
    conditions.push(eq(risk.riskAppetiteExceeded, false));
  }

  // Score range filters
  const scoreMin = searchParams.get("scoreMin");
  if (scoreMin) {
    conditions.push(gte(risk.riskScoreResidual, Number(scoreMin)));
  }

  const scoreMax = searchParams.get("scoreMax");
  if (scoreMax) {
    conditions.push(lte(risk.riskScoreResidual, Number(scoreMax)));
  }

  // Search (ILIKE on title + description)
  const search = searchParams.get("search");
  if (search) {
    const pattern = `%${search}%`;
    conditions.push(
      or(ilike(risk.title, pattern), ilike(risk.description, pattern))!,
    );
  }

  const where = and(...conditions);

  // #WAVE6-PAG-01: every sort key MUST be paired with `id ASC` as a
  // tiebreaker — otherwise rows that share the primary sort value
  // (e.g. two risks with the same residual score, two controls
  // updated within the same millisecond) shuffle between page boundaries
  // and the same id appears on adjacent pages while another is silently
  // dropped. id ASC is deterministic and the column already has an index.
  // #WAVE16-P0-A: also accept the natural-name aliases the UI sends.
  // `sortBy=riskScoreResidual` / `severity` / `inherentScore` etc all
  // route to the matching column. Unknown sort values fall through to
  // the residual-score default rather than erroring — that's
  // intentional, since most UI mistakes are typos on a column the user
  // just wants sorted descending anyway.
  const sortParam = searchParams.get("sort");
  const sortDir = searchParams.get("sortDir") === "asc" ? asc : desc;
  let primaryOrderBy;
  switch (sortParam) {
    case "title":
      primaryOrderBy = sortDir(risk.title);
      break;
    case "status":
      primaryOrderBy = sortDir(risk.status);
      break;
    case "category":
      primaryOrderBy = sortDir(risk.riskCategory);
      break;
    case "riskScoreInherent":
    case "inherentScore":
      primaryOrderBy = sortDir(risk.riskScoreInherent);
      break;
    case "riskScoreResidual":
    case "residualScore":
    case "severity":
      // "severity" is a finding/incident column, but the closest analog
      // on risk is residual score — the UI's intent is "high-impact at
      // the top," so we honor it rather than 422.
      primaryOrderBy = sortDir(risk.riskScoreResidual);
      break;
    case "createdAt":
      primaryOrderBy = sortDir(risk.createdAt);
      break;
    case "updatedAt":
      primaryOrderBy = sortDir(risk.updatedAt);
      break;
    default:
      primaryOrderBy = desc(risk.riskScoreResidual);
  }
  const orderBy = [primaryOrderBy, asc(risk.id)];

  const [items, [{ value: total }]] = await Promise.all([
    db
      .select({
        id: risk.id,
        orgId: risk.orgId,
        workItemId: risk.workItemId,
        elementId: workItem.elementId,
        title: risk.title,
        description: risk.description,
        riskCategory: risk.riskCategory,
        riskSource: risk.riskSource,
        status: risk.status,
        ownerId: risk.ownerId,
        ownerName: user.name,
        ownerEmail: user.email,
        department: risk.department,
        inherentLikelihood: risk.inherentLikelihood,
        inherentImpact: risk.inherentImpact,
        residualLikelihood: risk.residualLikelihood,
        residualImpact: risk.residualImpact,
        riskScoreInherent: risk.riskScoreInherent,
        riskScoreResidual: risk.riskScoreResidual,
        treatmentStrategy: risk.treatmentStrategy,
        riskAppetiteExceeded: risk.riskAppetiteExceeded,
        reviewDate: risk.reviewDate,
        createdAt: risk.createdAt,
        updatedAt: risk.updatedAt,
      })
      .from(risk)
      .leftJoin(workItem, eq(risk.workItemId, workItem.id))
      .leftJoin(user, eq(risk.ownerId, user.id))
      .where(where)
      .orderBy(...orderBy)
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(risk).where(where),
  ]);

  return paginatedResponse(items, total, page, limit);
});
