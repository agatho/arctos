import { db, dataBreach } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { apiError } from "@/lib/route-responses";
import { z } from "zod";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-523] A breach is closed from remediation, or straight from the
// assessment with a written reason (Art. 33(5) GDPR).
const bodySchema = z
  .object({ closureReason: z.string().max(5000).optional() })
  .default({});

// POST /api/v1/dpms/breaches/:id/close — Close breach
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "dpo");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("dpms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;

  const [existing] = await db
    .select()
    .from(dataBreach)
    .where(
      and(
        eq(dataBreach.id, id),
        eq(dataBreach.orgId, ctx.orgId),
        isNull(dataBreach.deletedAt),
      ),
    );

  if (!existing) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const raw = await req.text();
  let json: unknown = undefined;
  try {
    json = raw ? JSON.parse(raw) : undefined;
  } catch {
    json = null;
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 },
    );
  }
  const closureReason = parsed.data.closureReason?.trim() ?? "";

  if (existing.status === "assessing" && closureReason === "") {
    return apiError(
      422,
      "breach_closure_reason_required",
      "Closing a breach from the assessment needs a written reason",
    );
  }

  if (existing.status !== "remediation" && existing.status !== "assessing") {
    return Response.json(
      {
        error: "Breach must be in remediation status to close",
        detailCode: "status_precondition",
      },
      { status: 422 },
    );
  }

  const now = new Date();

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(dataBreach)
      .set({
        status: "closed",
        closedAt: now,
        updatedAt: now,
        ...(existing.status === "assessing" ? { closureReason } : {}),
      })
      .where(eq(dataBreach.id, id))
      .returning();
    return row;
  });

  return Response.json({ data: updated });
});
