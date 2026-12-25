"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CheckCircle2, Download, Loader2 } from "lucide-react";

interface CompletionData {
  vendorName: string;
  contactName: string;
  templateName: string;
  submittedAt: string;
  totalQuestions: number;
  answeredQuestions: number;
  evidenceCount: number;
  contactEmail: string;
  orgName: string;
  sections: number;
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-070] The completion page of the
 * due diligence portal was — like `dd/expired` — hard-wired to ENGLISH,
 * even though the questionnaire before it is bilingual. All the core
 * sentences already lived under `portal.*` in both catalogues; only the six
 * field labels of the summary have been added.
 *
 * Two pitfalls when switching over, both avoided:
 *
 * 1. `toLocaleString()` without an argument takes the locale of the
 *    BROWSER, not that of the UI. A supplier with an English operating
 *    system and a German UI got an American date in a German sentence. The
 *    locale is now passed explicitly.
 * 2. Numbers in ICU placeholders are passed as strings — a bare
 *    `{answered}` with a numeric value would run through `Intl.NumberFormat`
 *    and produce thousands separators in a count for four-digit values.
 */
export default function DdCompletePage() {
  const t = useTranslations("portal");
  const locale = useLocale();
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [data, setData] = useState<CompletionData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      // Keeps the spinner while the page navigates away.
      let leaving = false;
      try {
        // [OP-475] `GET /portal/dd/:token` serves the editable questionnaire
        // and refuses a submitted session; the summary has its own route.
        const res = await fetch(`/api/v1/portal/dd/${token}/summary`);
        // [OP-507] This page confirmed a submission for any answer, also for
        // a replaced link and for a questionnaire reopened for clarification.
        if (res.status === 401) {
          leaving = true;
          router.replace("/dd/invalid");
          return;
        }
        if (res.status === 403 || res.status === 404 || res.status === 410) {
          leaving = true;
          router.replace("/dd/expired");
          return;
        }
        if (res.ok) {
          const json = await res.json();
          if (json.data?.status && json.data.status !== "submitted") {
            leaving = true;
            router.replace(`/dd/${token}`);
            return;
          }
          setData({
            // [OP-491] The vendor's name; the invited contact separately
            // (the route used to answer the contact as the vendor).
            vendorName: json.data?.vendorName ?? "",
            contactName: json.data?.contactName ?? "",
            templateName: json.data?.templateName ?? "",
            submittedAt: json.data?.submittedAt ?? new Date().toISOString(),
            totalQuestions: json.data?.totalQuestions ?? 0,
            answeredQuestions: json.data?.answeredQuestions ?? 0,
            evidenceCount: json.data?.evidenceCount ?? 0,
            contactEmail: json.data?.contactEmail ?? "",
            orgName: json.data?.orgName ?? "",
            sections: json.data?.sectionCount ?? 0,
          });
        }
      } catch {
        // Show default completion page
      } finally {
        if (!leaving) setLoading(false);
      }
    }
    void load();
  }, [token, router]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      {/* Success icon */}
      <div className="rounded-full bg-green-50 p-4 mb-6">
        <CheckCircle2 size={48} className="text-green-500" />
      </div>

      <h1 className="text-2xl font-bold text-gray-900 mb-2">{t("complete")}</h1>

      <p className="text-gray-600 mb-8 max-w-md">{t("completeThanks")}</p>

      {/* Summary card */}
      {data && (
        <div className="w-full max-w-md rounded-lg border border-gray-200 bg-white p-6 mb-6 text-left">
          <h3 className="text-sm font-semibold text-gray-900 mb-4">
            {t("completeSubmissionSummary")}
          </h3>
          <dl className="space-y-3">
            <SummaryRow
              label={t("fieldQuestionnaire")}
              value={data.templateName}
            />
            {data.vendorName && (
              <SummaryRow label={t("fieldVendor")} value={data.vendorName} />
            )}
            {data.contactName && (
              <SummaryRow label={t("fieldContact")} value={data.contactName} />
            )}
            <SummaryRow
              label={t("fieldSubmitted")}
              value={new Date(data.submittedAt).toLocaleString(locale)}
            />
            <SummaryRow
              label={t("fieldQuestionsAnswered")}
              value={`${data.answeredQuestions} / ${data.totalQuestions}`}
            />
            <SummaryRow label={t("sections")} value={String(data.sections)} />
            <SummaryRow
              label={t("fieldEvidenceFiles")}
              value={String(data.evidenceCount)}
            />
          </dl>
        </div>
      )}

      {/* Download button */}
      <button
        type="button"
        className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50 transition-colors mb-8"
        onClick={() => {
          window.open(
            `/api/v1/portal/dd/${token}/pdf?lang=${locale === "en" ? "en" : "de"}`,
            "_blank",
          );
        }}
      >
        <Download size={16} aria-hidden="true" />
        {t("downloadSummary")}
      </button>

      {/* Contact info */}
      <p className="text-sm text-gray-500 max-w-md">
        {data?.contactEmail
          ? // `t.rich` instead of `t`, so that the contact address stays a
            // clickable `mailto:` link. The original version had the link in
            // the markup; reducing it to plain text when switching over
            // would have been a silent change for the worse.
            t.rich("completeClose", {
              email: data.contactEmail,
              mail: (chunks) => (
                <a
                  href={`mailto:${data.contactEmail}`}
                  className="text-blue-600 hover:underline"
                >
                  {chunks}
                </a>
              ),
            })
          : t("completeCloseNoContact")}
      </p>
    </div>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-sm text-gray-500">{label}</dt>
      <dd className="text-sm font-medium text-gray-900">{value}</dd>
    </div>
  );
}
