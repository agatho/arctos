// POST /api/v1/export/bulk — Multi-entity export
//
// ── ARCTOS-FULL-2026-08-31 · WP8 · S07-14, also S02-07 (WP3) ─────────
//
// Before: `withAuth()` without a role list — every authenticated role,
// including `viewer`, was allowed to export the organisation's complete
// data inventory. No four-eyes principle, no volume limit in the data
// protection sense, a fixed empty filter
// (`exportEntities(entityType, "csv", {}, orgId)` = everything), a wrong
// PII flag and logging that was swallowed in the `catch`. So the export
// succeeded even when `data_export_log` could not be written.
//
// WP3 built the decision function `decideBulkExport()` (role, number of
// entity types, four-eyes, row limit) and handed the integration over to
// WP8, because this file belongs to WP8. Here it is — plus the two parts
// that a pure decision function cannot provide: resolving the approval by
// a second human (`export_approval_consume`, migration 0432) and the
// mandatory logging.

import { db } from "@grc/db";
import { sql } from "drizzle-orm";
import { bulkExportSchema } from "@grc/shared";
import { decideBulkExport } from "@grc/auth";
import { withAuth } from "@/lib/api";
import { exportEntities } from "@/lib/import-export/export-engine";
import { resolveOutputLocale } from "@/lib/output-locale";
import {
  anyExportContainsPersonalData,
  clientIpForAudit,
  logExportOrThrow,
  ExportNotLoggedError,
} from "@/lib/export-audit";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { log } from "@/lib/logger";

const PROBLEM_BASE = "https://arctos.charliehund.de/errors";

function forbidden(reason: string, detail: string): Response {
  return Response.json(
    {
      type: `${PROBLEM_BASE}/${reason.replace(/_/g, "-")}`,
      title: "Forbidden",
      status: 403,
      detail,
    },
    { status: 403, headers: { "Content-Type": "application/problem+json" } },
  );
}

/**
 * Resolves `approvalId` against `export_approval` and CONSUMES the
 * approval in the same step. The DB-side CHECK ensures that the approver
 * is not the requester; the function additionally checks expiry, status
 * and coverage of the entity types.
 */
async function approvalIsValid(
  approvalId: string | null | undefined,
  orgId: string,
  userId: string,
  entityTypes: string[],
): Promise<boolean> {
  if (!approvalId) return false;
  try {
    const rows = (await db.execute(sql`
      SELECT public.export_approval_consume(
        ${approvalId}::uuid, ${orgId}::uuid, ${userId}::uuid, ${entityTypes}::text[]
      ) AS ok
    `)) as unknown as { ok: boolean }[];
    const list = (
      Array.isArray(rows)
        ? rows
        : ((rows as unknown as { rows?: unknown[] }).rows ?? [])
    ) as { ok: boolean }[];
    return list[0]?.ok === true;
  } catch (err) {
    log.error("[export/bulk] approval check failed", { err });
    return false;
  }
}

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const body = bulkExportSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const entityTypes = body.data.entityTypes as string[];
  const approvalId =
    (body.data as { approvalId?: string | null }).approvalId ?? null;

  // Role and volume limit are decided without database access. The
  // four-eyes question is only asked if the export touches personal data
  // at all — otherwise every approval would be consumed before the role
  // check applies.
  const preDecision = decideBulkExport(
    { entityTypes, approvalId },
    ctx.roles ?? [],
    false,
  );
  if (!preDecision.allowed && preDecision.reason !== "four_eyes_required") {
    return forbidden(
      preDecision.reason ?? "forbidden",
      preDecision.detail ?? "",
    );
  }

  const decision = preDecision.allowed
    ? preDecision
    : decideBulkExport(
        { entityTypes, approvalId },
        ctx.roles ?? [],
        await approvalIsValid(approvalId, ctx.orgId, ctx.userId, entityTypes),
      );

  if (!decision.allowed) {
    return forbidden(decision.reason ?? "forbidden", decision.detail ?? "");
  }

  try {
    const results: { entityType: string; data: string; rowCount: number }[] =
      [];
    let totalRecords = 0;

    // [OP-497] Headers, values and dates in the requesting user's language.
    const locale = await resolveOutputLocale(req, ctx);
    for (const entityType of entityTypes) {
      const result = await exportEntities(
        entityType,
        "csv",
        {},
        ctx.orgId,
        locale,
      );

      // `decision.maxRows` is the upper limit across the ENTIRE operation.
      // The engine limits per entity type; without this check five types
      // add up to a multiple of the limit.
      if (totalRecords + result.rowCount > decision.maxRows) {
        return Response.json(
          {
            type: `${PROBLEM_BASE}/export-limit-exceeded`,
            title: "Export limit exceeded",
            status: 413,
            detail:
              `This export would return more than ${decision.maxRows} rows. ` +
              "Narrow the selection or request the data set through the data-export process.",
          },
          {
            status: 413,
            headers: { "Content-Type": "application/problem+json" },
          },
        );
      }

      totalRecords += result.rowCount;
      results.push({
        entityType,
        data: result.data.toString("utf-8"),
        rowCount: result.rowCount,
      });
    }

    // The record is written BEFORE delivery and is not optional.
    await logExportOrThrow({
      orgId: ctx.orgId,
      userId: ctx.userId,
      exportType: "bulk_export",
      entityType: entityTypes.join(","),
      description:
        `Bulk export (${entityTypes.length} types, ${totalRecords} total records)` +
        (approvalId ? `, approval ${approvalId}` : ""),
      recordCount: totalRecords,
      containsPersonalData: anyExportContainsPersonalData(entityTypes),
      fileName: `bulk-export-${new Date().toISOString().slice(0, 10)}.zip`,
      ipAddress: clientIpForAudit(req),
    });

    return Response.json({
      exports: results.map((r) => ({
        entityType: r.entityType,
        rowCount: r.rowCount,
        csvData: r.data,
      })),
      totalRecords,
      containsPersonalData: decision.containsPersonalData,
    });
  } catch (err) {
    if (err instanceof ExportNotLoggedError) {
      return Response.json(
        {
          type: `${PROBLEM_BASE}/export-not-recorded`,
          title: "Export not recorded",
          status: 503,
          detail:
            "The export could not be recorded in the tamper-evident export log and was therefore not delivered.",
        },
        {
          status: 503,
          headers: { "Content-Type": "application/problem+json" },
        },
      );
    }
    // #SEC-LEAK-FIX: don't echo err.message back to the client.
    log.error("[export/bulk] failed", { err });
    return Response.json({ error: "Bulk export failed" }, { status: 500 });
  }
});
