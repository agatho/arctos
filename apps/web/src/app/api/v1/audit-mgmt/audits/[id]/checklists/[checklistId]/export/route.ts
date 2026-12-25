import { db, auditChecklist, auditChecklistItem, audit, user } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, asc } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { toCsvCell } from "@/lib/import-export/csv-sanitizer";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { organisationTimeZone, resolveOutputLocale } from "@/lib/output-locale";
import {
  outputFormatter,
  outputLabel,
  outputTranslator,
} from "@/lib/output-i18n";

type RouteParams = {
  params: Promise<{ id: string; checklistId: string }>;
};

// GET /api/v1/audit-mgmt/audits/[id]/checklists/[checklistId]/export
//
// Returns the complete checklist including all ISO 19011 working paper
// fields as a CSV download. Audit teams need this for report annexes,
// external certifiers and archiving according to ISO 17021-1 § 9.5.
//
// Format: UTF-8 BOM + CRLF (Excel-compatible), semicolon-separated, every
// field in quotes (double quotes escaped). methodEntries are serialised as
// a JSON string in one column — Excel opens it readably, and analysts can
// parse it further if needed.
//
// Query parameter: `format=csv` (default) or `format=json` for a
// machine-readable export.
//
// [OP-497] `lang=de|en`: the CSV (labels, result, risk rating, audit type
// and status, dates) is written in the requesting user's language; the JSON
// stays raw.
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: RouteParams,
) {
  const { id, checklistId } = await params;
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const format = url.searchParams.get("format") === "json" ? "json" : "csv";

  // 1. Checklist + Audit laden
  const [row] = await db
    .select({
      checklistId: auditChecklist.id,
      checklistName: auditChecklist.name,
      auditId: audit.id,
      auditTitle: audit.title,
      auditType: audit.auditType,
      auditStatus: audit.status,
      leadAuditor: user.name,
      plannedStart: audit.plannedStart,
      plannedEnd: audit.plannedEnd,
    })
    .from(auditChecklist)
    .leftJoin(audit, eq(auditChecklist.auditId, audit.id))
    .leftJoin(user, eq(audit.leadAuditorId, user.id))
    .where(
      and(
        eq(auditChecklist.id, checklistId),
        eq(auditChecklist.auditId, id),
        eq(auditChecklist.orgId, ctx.orgId),
      ),
    );

  if (!row) {
    return Response.json({ error: "Checklist not found" }, { status: 404 });
  }

  // 2. Items laden
  const items = await db
    .select()
    .from(auditChecklistItem)
    .where(
      and(
        eq(auditChecklistItem.checklistId, checklistId),
        eq(auditChecklistItem.orgId, ctx.orgId),
      ),
    )
    .orderBy(asc(auditChecklistItem.sortOrder));

  if (format === "json") {
    return Response.json({ data: { meta: row, items } });
  }

  // 3. CSV generieren
  // #S04-05 (ARCTOS-FULL-2026-08-31): the local escaper wrapped every value
  // in quotes but never neutralized the Excel formula triggers `= + - @`.
  // Auditor notes, criterion text and corrective-action proposals are free
  // text and land in a file that is opened by exactly the people this
  // attack targets. `toCsvCell` prefixes a dangerous leading character with
  // `'` and then quotes for the `;` delimiter used here.
  const csvEscape = (v: unknown): string => toCsvCell(v, ";");

  const locale = await resolveOutputLocale(url, ctx);
  // [OP-506] Timestamps in the organisation's time zone.
  const timeZone = await organisationTimeZone(ctx.orgId);
  const t = outputTranslator(locale, "serverOutput.exports.checklist");
  const f = outputFormatter(locale, timeZone);
  const headerCols = [
    t("number"),
    t("criterion"),
    t("question"),
    t("expectedEvidence"),
    t("result"),
    t("riskRating"),
    t("notes"),
    t("correctiveAction"),
    t("remediationDeadline"),
    t("methodEntries"),
    t("completedAt"),
  ];

  const lines: string[] = [];
  // Metadata header
  lines.push(
    csvEscape(`${t("audit")}: ${row.auditTitle ?? "?"}`) +
      ";" +
      csvEscape(
        `${t("type")}: ${outputLabel(locale, "auditMgmt.auditTypes", row.auditType)}`,
      ),
  );
  lines.push(
    csvEscape(`${t("checklistName")}: ${row.checklistName}`) +
      ";" +
      csvEscape(`${t("leadAuditor")}: ${row.leadAuditor ?? ""}`),
  );
  lines.push(
    csvEscape(
      `${t("planned")}: ${f.day(row.plannedStart)} – ${f.day(row.plannedEnd)}`,
    ) +
      ";" +
      csvEscape(
        `${t("status")}: ${outputLabel(locale, "auditMgmt.auditStatus", row.auditStatus)}`,
      ),
  );
  lines.push(""); // Leerzeile
  lines.push(headerCols.map(csvEscape).join(";"));

  for (const item of items) {
    const cells = [
      item.sortOrder ?? "",
      item.criterionReference ?? "",
      item.question,
      item.expectedEvidence ?? "",
      outputLabel(locale, "auditMgmt.results", item.result),
      outputLabel(locale, "auditMgmt.execution.riskRating", item.riskRating),
      item.notes ?? "",
      item.correctiveActionSuggestion ?? "",
      f.day(item.remediationDeadline),
      item.methodEntries ?? [],
      f.dateTime(item.completedAt),
    ];
    lines.push(cells.map(csvEscape).join(";"));
  }

  // UTF-8 BOM für Excel + CRLF
  const csv = "\uFEFF" + lines.join("\r\n") + "\r\n";

  const filename = `audit-${row.auditId}-checklist-${checklistId.slice(0, 8)}.csv`;
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
});
