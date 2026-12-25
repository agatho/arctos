// POST /api/v1/dpms/dsr/:id/erase — Art. 17: carry out erasure
//
// ── ARCTOS-FULL-2026-08-31 · WP8 · S07-04/-06/-13/-15/-28 ────────────
//
// Until now there were exactly two things for Art. 17: a case status and
// `POST /dpms/audit-log-tombstone`, which redacts EXACTLY ONE audit row by
// UUID. An erasure request typically affects hundreds of rows in dozens of
// tables that first have to be found — and none of it touched the business
// data itself.
//
// This route carries out the erasure request:
//   1. Anonymise business data in all registered tables
//   2. Destroy the person's credentials, delete sessions
//   3. Redact the audit trail instead of deleting it — the chain still
//      verifies afterwards, because WP4's content commitment (v4) is kept
//   4. Record in `gdpr_erasure_log`
//
// Excluded: `wb_*` (HinSchG §8/§11(5) — own retention period, no erasure
// request by third parties) and the log tables that are handled by
// retention. Both are stated in the response, so that the restriction is
// documented in the case and does not remain unspoken.
//
// `dryRun` is the normal case before execution: the DPO sees what will
// happen before it is irreversible.
//
// Legal caveat: whether in an individual case a retention obligation
// (§ 147 AO, § 257 HGB) or litigation takes precedence over erasure is
// decided by the controller. The route implements what was decided; it
// does not decide.

import { db, dsr, dsrActivity } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { z } from "zod";

type RouteParams = { params: Promise<{ id: string }> };

const eraseBodySchema = z.object({
  dryRun: z.boolean().optional().default(true),
  reason: z
    .enum([
      "gdpr_art_17",
      "person_deceased",
      "contract_end",
      "legal_hold_expired",
      "data_minimisation",
    ])
    .optional()
    .default("gdpr_art_17"),
  /** Mandatory for the real execution — the deliberate confirmation. */
  confirm: z.literal(true).optional(),
});

interface EraseReport {
  dryRun: boolean;
  businessRows: number;
  auditRows: number;
  tables: { table: string; rows: number; action?: string; error?: string }[];
  excluded: unknown[];
  keyId: string;
}

export const POST = withErrorHandler<RouteParams>(async function POST(
  req: Request,
  { params },
) {
  const { id } = await params;
  const ctx = await withAuth("admin", "dpo");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("dpms", ctx.orgId, "POST");
  if (moduleCheck) return moduleCheck;

  const body = eraseBodySchema.safeParse(await req.json().catch(() => ({})));
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [row] = await db
    .select()
    .from(dsr)
    .where(and(eq(dsr.id, id), eq(dsr.orgId, ctx.orgId)));
  if (!row) return Response.json({ error: "DSR not found" }, { status: 404 });

  if (row.requestType !== "erasure") {
    return Response.json(
      {
        error: `This request is of type "${row.requestType}". Only erasure requests can be executed here.`,
        detailCode: "dsr_not_erasure",
      },
      { status: 409 },
    );
  }

  if (!row.verifiedAt) {
    return Response.json(
      {
        error:
          "The requester's identity has not been verified (Art. 12(6) GDPR). Erasing on an unverified request is itself a data-protection incident.",
        detailCode: "identity_not_verified",
      },
      { status: 409 },
    );
  }

  const dryRun = body.data.dryRun;
  if (!dryRun && body.data.confirm !== true) {
    return Response.json(
      {
        error:
          "An irreversible erasure requires `confirm: true` alongside `dryRun: false`.",
        detailCode: "confirmation_required",
      },
      { status: 428 },
    );
  }

  const result = await withAuditContext(ctx, async (tx) => {
    const rows = await tx.execute(sql`
      SELECT public.gdpr_erase_subject(
        ${ctx.orgId}::uuid,
        ${row.subjectUserId}::uuid,
        ${row.subjectEmail},
        ${row.subjectName},
        ${body.data.reason},
        ${id}::uuid,
        ${dryRun}
      ) AS report
    `);
    const list = (
      Array.isArray(rows)
        ? rows
        : ((rows as unknown as { rows?: unknown[] }).rows ?? [])
    ) as { report: EraseReport }[];
    const report = list[0]!.report;

    if (!dryRun) {
      await tx.insert(dsrActivity).values({
        dsrId: id,
        orgId: ctx.orgId,
        activityType: "erasure_executed",
        details:
          `Art. 17 erasure executed: ${report.businessRows} business rows anonymised, ` +
          `${report.auditRows} audit entries redacted (pseudonymisation key ${report.keyId})`,
        createdBy: ctx.userId,
      });
    }

    return report;
  });

  return Response.json({ data: result });
});
