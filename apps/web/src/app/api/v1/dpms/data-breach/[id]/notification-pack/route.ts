// DPMS Overhaul: Authority-ready breach notification pack (ZIP).
// POST /api/v1/dpms/data-breach/[id]/notification-pack?lang=de|en

import JSZip from "jszip";
import { db, dataBreach, dataBreachNotification } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, isNull } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { organisationTimeZone, resolveOutputLocale } from "@/lib/output-locale";
import {
  outputEnumLabel,
  outputFormatter,
  outputTranslator,
} from "@/lib/output-i18n";

function csv(s: unknown): string {
  if (s == null) return "";
  const str = Array.isArray(s) ? s.join("; ") : String(s);
  if (/[",\n;]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "dpo", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const m = await requireModule("dpms", ctx.orgId, req.method);
  if (m) return m;

  const { id } = await params;
  const [b] = await db
    .select()
    .from(dataBreach)
    .where(
      and(
        eq(dataBreach.id, id),
        eq(dataBreach.orgId, ctx.orgId),
        isNull(dataBreach.deletedAt),
      ),
    );
  if (!b) return Response.json({ error: "Breach not found" }, { status: 404 });

  const notifications = await db
    .select()
    .from(dataBreachNotification)
    .where(eq(dataBreachNotification.dataBreachId, id));

  // [OP-497] The texts of the pack were English with a German Art. 33 form,
  // severity and status as stored codes and timestamps in ISO form. They
  // follow the requesting user's language now (`lang`, else the stored
  // language). File names and the CSV columns stay as they are: they are
  // the pack's structure, and the notification log is read by tools.
  const locale = await resolveOutputLocale(req, ctx);
  // [OP-506] Timestamps in the organisation's time zone.
  const timeZone = await organisationTimeZone(ctx.orgId);
  const t = outputTranslator(locale, "serverOutput.sentences.breachPack");
  const f = outputFormatter(locale, timeZone);
  const when = (v: Date | string | null | undefined) => f.dateTime(v) || "—";
  const none = t("none");

  const zip = new JSZip();

  zip.file(
    "README.txt",
    [
      t("readmeTitle"),
      `${t("generated")}: ${f.dateTime(new Date())}`,
      `${t("breach")}: ${b.title}`,
      `${t("severity")}: ${outputEnumLabel(locale, "severity", b.severity, "—")}`,
      `${t("status")}: ${outputEnumLabel(locale, "status", b.status, "—")}`,
      `${t("detectedAt")}: ${when(b.detectedAt)}`,
      `${t("dpaNotifiedAt")}: ${when(b.dpaNotifiedAt)}`,
      `${t("individualsNotifiedAt")}: ${when(b.individualsNotifiedAt)}`,
      `${t("estimatedRecords")}: ${b.estimatedRecordsAffected != null ? f.number(b.estimatedRecordsAffected) : "—"}`,
      ``,
      `${t("contents")}:`,
      `- ${t("contentsSummary")}`,
      `- ${t("contentsAuthority")}`,
      `- ${t("contentsCategories")}`,
      `- ${t("contentsLog")}`,
    ].join("\n"),
  );

  zip.file(
    "breach-summary.txt",
    [
      `${t("title")}: ${b.title}`,
      `${t("description")}:`,
      b.description ?? none,
      ``,
      `${t("containment")}:`,
      b.containmentMeasures ?? none,
      ``,
      `${t("remediation")}:`,
      b.remediationMeasures ?? none,
      ``,
      `${t("lessonsLearned")}:`,
      b.lessonsLearned ?? none,
    ].join("\n"),
  );

  zip.file(
    "authority-notification.txt",
    [
      t("authorityHeading"),
      t("authorityBasis"),
      ``,
      `${t("authorityController")}: <ORG_NAME>`,
      `${t("authorityDpo")}: <DPO_NAME, DPO_EMAIL>`,
      `${t("authorityDetected")}: ${when(b.detectedAt)}`,
      `${t("authorityKind")}: ${b.title}`,
      `${t("authorityDescription")}:`,
      `   ${b.description ?? ""}`,
      `${t("authorityCategories")}:`,
      `   ${(b.dataCategoriesAffected ?? []).join(", ")}`,
      `${t("authorityCount")}: ${b.estimatedRecordsAffected != null ? f.number(b.estimatedRecordsAffected) : "—"}`,
      `${t("authorityConsequences")}:`,
      `   <FILL_IN>`,
      `${t("authorityMeasures")}:`,
      `   ${b.containmentMeasures ?? ""}`,
      `   ${b.remediationMeasures ?? ""}`,
      `${t("authorityInTime")}: ${f.yesNo(Boolean(b.dpaNotifiedAt))}`,
      `    ${t("authorityDelay")}: <FILL_IN>`,
    ].join("\n"),
  );

  zip.file(
    "affected-data-categories.csv",
    `${t("categoryColumn")}\n` +
      (b.dataCategoriesAffected ?? []).map((c) => csv(c)).join("\n"),
  );

  zip.file(
    "notifications-log.csv",
    [
      // [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-076 → OP-181]
      // Four of the five columns did not exist in `data_breach_notification`:
      // `recipient`, `channel`, `notifiedAt` and `status` are not fields of
      // this table (they are called `recipient_email`, `sent_at`,
      // `response_status`; there is no `channel`). Under `(n: any)` each of
      // these accesses returned `undefined`, and `csv(undefined)` writes an
      // empty cell: the notification log in the GDPR notification pack
      // (Art. 33/34) had always been EMPTY except for the first column,
      // without anything failing. The header row now names the columns
      // that actually exist.
      "RecipientType,RecipientEmail,SentAt,ResponseStatus",
      ...notifications.map((n) =>
        [
          csv(n.recipientType),
          csv(n.recipientEmail),
          csv(n.sentAt),
          csv(n.responseStatus),
        ].join(","),
      ),
    ].join("\n"),
  );

  const buf = await zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
  });
  return new Response(
    new Blob([buf as BlobPart], { type: "application/zip" }),
    {
      status: 200,
      headers: {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="breach-pack-${id.slice(0, 8)}-${Date.now()}.zip"`,
      },
    },
  );
});
