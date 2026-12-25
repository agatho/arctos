// POST /api/v1/dpms/dsr/:id/collect  — Art. 15 / Art. 20: gather the data
//                                       held on the requesting person
// GET  /api/v1/dpms/dsr/:id/collect  — the result as a data access file
//
// ── ARCTOS-FULL-2026-08-31 · WP8 · S07-13 (Medium) ───────────────────
//
// Finding: The DSR module was pure case handling. `dsr` stored request
// type, status, deadline and handler; the eight state transition routes
// set the status and wrote an activity line ("Processing started — DPO
// collecting subject data"). A function that gathers data on a natural
// person across the 449 tables with personal data did not exist — `grep`
// for `subjectEmail` found only CRUD, Zod schema and state machine. The
// DPO would have had to search 544 person-reference and 418 free-text
// columns by hand, with a deadline of one month under Art. 12(3). The
// compliance checklist nevertheless reported Art. 15 and Art. 20 as
// fulfilled, with the evidence "+ Export-Format".
//
// The collection run itself lives in the database
// (`dsr_collect_subject_data()`, migration 0430), because it runs over a
// register of locations generated from the catalogue — a table added
// later is thereby covered automatically.
//
// Deliberate exception: the `wb_*` tables. A data access request under
// Art. 15 must not be the tool through which an accused person learns the
// identity of the whistleblower (Art. 15(4) GDPR, HinSchG §8). The
// response states this restriction explicitly instead of concealing it.
//
// The result is NOT stored in full text — a stored data access response
// would be a second copy of the same personal data.
// `dsr.collection_summary` only holds tables, row counts and timestamp.

import { db, dsr, dsrActivity } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { clientIpForAudit, logExportOrThrow } from "@/lib/export-audit";
import { z } from "zod";

type RouteParams = { params: Promise<{ id: string }> };

const collectBodySchema = z.object({
  /**
   * true → subset under Art. 20 (data provided by the person, without
   * logs and derived assessments).
   */
  portability: z.boolean().optional().default(false),
  rowLimit: z.number().int().min(1).max(5000).optional().default(500),
});

interface CollectionResult {
  totalRows: number;
  sources: {
    table: string;
    category: string;
    rowCount: number;
    rows: unknown[];
  }[];
  skipped: { table: string; error: string }[];
  excluded: unknown[];
  scope: string;
  generatedAt: string;
}

async function loadDsr(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(dsr)
    .where(and(eq(dsr.id, id), eq(dsr.orgId, orgId)));
  return row ?? null;
}

/**
 * Finds the user row of the requesting person, if they have one. A
 * request can also come from a person who has no account (stakeholder,
 * applicant, external contact) — then `userId` stays null and the run
 * works solely on name and e-mail.
 */
async function resolveSubjectUser(
  orgId: string,
  email: string | null,
  explicitId: string | null,
): Promise<string | null> {
  if (explicitId) return explicitId;
  if (!email) return null;
  const rows = await db.execute(sql`
    SELECT u.id
      FROM "user" u
      JOIN user_organization_role uor ON uor.user_id = u.id
     WHERE lower(u.email) = lower(${email})
       AND uor.org_id = ${orgId}::uuid
     LIMIT 1
  `);
  const list = (
    Array.isArray(rows)
      ? rows
      : ((rows as unknown as { rows?: unknown[] }).rows ?? [])
  ) as { id: string }[];
  return list[0]?.id ?? null;
}

async function runCollection(
  orgId: string,
  subjectUserId: string | null,
  email: string | null,
  name: string | null,
  portability: boolean,
  rowLimit: number,
): Promise<CollectionResult> {
  const rows = await db.execute(sql`
    SELECT public.dsr_collect_subject_data(
      ${orgId}::uuid,
      ${subjectUserId}::uuid,
      ${email},
      ${name},
      ${portability},
      ${rowLimit}
    ) AS report
  `);
  const list = (
    Array.isArray(rows)
      ? rows
      : ((rows as unknown as { rows?: unknown[] }).rows ?? [])
  ) as { report: CollectionResult }[];
  return list[0]!.report;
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

  const body = collectBodySchema.safeParse(await req.json().catch(() => ({})));
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const row = await loadDsr(ctx.orgId, id);
  if (!row) return Response.json({ error: "DSR not found" }, { status: 404 });

  if (!row.subjectEmail && !row.subjectName && !row.subjectUserId) {
    return Response.json(
      {
        error:
          "The request carries no identifier (subject email, name or user id). Verify the requester's identity first.",
        detailCode: "identity_not_verified",
      },
      { status: 422 },
    );
  }

  // Art. 12(6) / Art. 15: no data access without identity verification.
  // The state machine knows `verified`; without it the data access itself
  // would be a disclosure risk.
  if (!row.verifiedAt) {
    return Response.json(
      {
        error:
          "The requester's identity has not been verified yet (POST /verify). Art. 12(6) GDPR requires verification before data is disclosed.",
        detailCode: "identity_not_verified",
      },
      { status: 409 },
    );
  }

  const subjectUserId = await resolveSubjectUser(
    ctx.orgId,
    row.subjectEmail,
    row.subjectUserId,
  );

  const report = await runCollection(
    ctx.orgId,
    subjectUserId,
    row.subjectEmail,
    row.subjectName,
    body.data.portability,
    body.data.rowLimit,
  );

  const summary = {
    generatedAt: report.generatedAt,
    scope: report.scope,
    totalRows: report.totalRows,
    tables: report.sources.map((s) => ({
      table: s.table,
      category: s.category,
      rowCount: s.rowCount,
    })),
    skipped: report.skipped,
    excluded: report.excluded,
  };

  await withAuditContext(ctx, async (tx) => {
    await tx
      .update(dsr)
      .set({
        subjectUserId: subjectUserId ?? undefined,
        collectedAt: new Date(),
        collectedBy: ctx.userId,
        collectionSummary: summary,
        updatedAt: new Date(),
      })
      .where(and(eq(dsr.id, id), eq(dsr.orgId, ctx.orgId)));

    await tx.insert(dsrActivity).values({
      dsrId: id,
      orgId: ctx.orgId,
      activityType: "data_collection",
      details:
        `Automated collection across ${summary.tables.length} tables ` +
        `(${summary.totalRows} rows, scope ${summary.scope})`,
      createdBy: ctx.userId,
    });
  });

  return Response.json({ data: summary });
});

export const GET = withErrorHandler<RouteParams>(async function GET(
  req: Request,
  { params },
) {
  const { id } = await params;
  const ctx = await withAuth("admin", "dpo");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("dpms", ctx.orgId, "GET");
  if (moduleCheck) return moduleCheck;

  const row = await loadDsr(ctx.orgId, id);
  if (!row) return Response.json({ error: "DSR not found" }, { status: 404 });
  if (!row.verifiedAt) {
    return Response.json(
      {
        error: "Identity not verified (Art. 12(6) GDPR).",
        detailCode: "identity_not_verified",
      },
      { status: 409 },
    );
  }

  const url = new URL(req.url);
  const portability =
    url.searchParams.get("scope") === "portability" ||
    row.requestType === "portability";

  const subjectUserId = await resolveSubjectUser(
    ctx.orgId,
    row.subjectEmail,
    row.subjectUserId,
  );

  const report = await runCollection(
    ctx.orgId,
    subjectUserId,
    row.subjectEmail,
    row.subjectName,
    portability,
    2000,
  );

  const fileName = `dsr-${id}-${portability ? "art20-portability" : "art15-access"}.json`;

  // A data access response is a data outflow and is recorded as such.
  await logExportOrThrow({
    orgId: ctx.orgId,
    userId: ctx.userId,
    exportType: "csv_export",
    entityType: "dsr",
    description: `Data subject ${portability ? "portability (Art. 20)" : "access (Art. 15)"} export for DSR ${id}`,
    recordCount: report.totalRows,
    containsPersonalData: true,
    fileName,
    ipAddress: clientIpForAudit(req),
  });

  // Art. 20 requires a "structured, commonly used and machine-readable
  // format" — JSON satisfies that; the file is at the same time the
  // annex of the data access response under Art. 15.
  return new Response(JSON.stringify(report, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName}"`,
    },
  });
});
