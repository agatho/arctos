// [OP-497] The signature certificate PDF
// (GET /api/v1/signature-requests/[requestId]/certificate) as a document
// model in the reader's language. Moved out of the route; the statements it
// makes (#S06-03/04/05/13/15/20/23/24) are unchanged, only their wording
// now comes from `serverOutput.documents.signatureCertificate`.

import type { PdfReport, PdfSection } from "@/lib/pdf";
import type { OutputLocale } from "@/lib/output-locale";
import { outputFormatter } from "@/lib/output-i18n";
import { documentText } from "@/lib/reports/document-i18n";
import type { SignatureVerificationReport } from "@/lib/documents/signature-provider";

export function buildSignatureCertificate(
  report: SignatureVerificationReport,
  verifyUrl: string,
  locale: OutputLocale,
  generatedAt: Date = new Date(),
  /** [OP-506] The organisation's zone for signing timestamps. */
  timeZone?: string,
): PdfReport {
  const t = documentText(locale, "signatureCertificate");
  const f = outputFormatter(locale, timeZone);
  const fmt = (iso: string | null) => (iso ? f.dateTime(iso) : "—");
  const lookup = (group: string, value: string | null | undefined) =>
    value && t.has(`${group}.${value}`) ? t(`${group}.${value}`) : null;
  const statusText = (s: string) => lookup("status", s) ?? s;

  const anyUntrustedIp = report.links.some(
    (l) => l.signedAt !== null && l.ipTrusted !== true,
  );
  const withoutTimestamp = report.links.filter(
    (l) => l.signedAt !== null && l.tsaStatus !== "granted",
  ).length;

  const sections: PdfSection[] = [
    {
      heading: t("document"),
      table: {
        headers: [t("field"), t("value")],
        rows: [
          [t("docTitle"), report.documentTitle ?? report.documentId],
          [t("version"), report.versionLabel ?? report.versionId],
          [t("shaFrozen"), report.frozenFileSha256],
          [t("shaDatabase"), report.currentFileSha256 ?? "—"],
          [t("shaRecomputed"), report.recomputedFileSha256 ?? t("unreadable")],
          [t("fileChecked"), fmt(report.fileCheckedAt)],
          [t("requestStatus"), statusText(report.requestStatus)],
        ],
      },
    },
    {
      // #S06-13: the requester was not on the certificate at all, so a
      // self-attestation (requester = only signer) was indistinguishable
      // from an independent one.
      heading: t("ceremony"),
      table: {
        headers: [t("field"), t("value")],
        rows: [
          [
            t("requestedBy"),
            report.requestedByName ?? report.requestedByUserId ?? "—",
          ],
          [
            t("requesterIsSigner"),
            report.creatorIsSigner ? t("yesUpper") : t("noLower"),
          ],
          [t("slots"), `${report.links.length}`],
        ],
      },
    },
    {
      heading: t("signatures"),
      table: {
        headers: [
          "#",
          t("signer"),
          t("decision"),
          t("time"),
          t("timestamp"),
          t("ipAddress"),
          t("chainHash"),
        ],
        rows: report.links.map((l) => [
          l.signOrder,
          l.signerName ?? l.signerUserId,
          statusText(l.status),
          fmt(l.signedAt),
          l.signedAt
            ? l.tsaStatus === "granted"
              ? `${t("tsa.granted")} ${fmt(l.tsaGenTime)}`
              : (lookup("tsa", l.tsaStatus) ?? t("noTimestamp"))
            : "—",
          l.signedAt
            ? `${l.ipAddress ?? "—"}${l.ipTrusted === true ? "" : ` (${t("selfDeclared")})`}`
            : "—",
          l.chainHash ? `${l.chainHash.slice(0, 20)}…` : "—",
        ]),
      },
    },
    {
      heading: t("verification"),
      kpis: [
        {
          label: t("hashChain"),
          value: report.chainValid ? t("valid") : t("broken"),
          trend: report.chainValid ? "ok" : "crit",
        },
        {
          label: t("fileIntegrity"),
          value:
            lookup("integrity", report.fileIntegrity) ?? report.fileIntegrity,
          trend:
            report.fileIntegrity === "verified_unchanged"
              ? "ok"
              : report.fileIntegrity === "unverifiable"
                ? "warn"
                : "crit",
        },
        {
          label: t("overall"),
          value: report.valid ? t("valid") : t("invalid"),
          trend: report.valid ? "ok" : "crit",
        },
      ],
      notes: [
        report.brokenAt !== null
          ? t("notes.brokenAt", { link: report.brokenAt + 1 })
          : t("notes.chainOk"),
        // #S06-15
        report.chainDefects.length > 0
          ? t("notes.defects", { defects: report.chainDefects.join(", ") })
          : t("notes.chainComplete"),
        t("notes.hashing"),
        // #S06-04 — say what was actually measured.
        report.fileIntegrity === "unverifiable"
          ? t("notes.unverifiable", {
              reason: report.fileIntegrityNote ?? t("notes.unknownReason"),
            })
          : t("notes.bytesChecked"),
        // #S06-05 — say what the timestamp is worth.
        withoutTimestamp === 0 && report.links.some((l) => l.signedAt !== null)
          ? t("notes.allTimestamped")
          : t("notes.notTimestamped", { count: withoutTimestamp }),
        // #S06-03 — say what the IP is worth.
        anyUntrustedIp ? t("notes.ipUntrusted") : t("notes.ipTrusted"),
        // #S06-13
        report.creatorIsSigner
          ? t("notes.creatorIsSigner")
          : t("notes.separatePersons"),
        // #S06-20 — correct citation.
        t("notes.eidas"),
        // #S06-24 — the certificate is not itself signed or anchored.
        t("notes.unsigned", { url: verifyUrl, requestId: report.requestId }),
        t("notes.createdOn", { date: f.dateTime(generatedAt) }),
      ],
    },
  ];

  return {
    locale,
    timeZone,
    title: t("title"),
    subtitle: report.documentTitle ?? undefined,
    generatedAt,
    sections,
  };
}
