// [OP-497] The management review minutes PDF (ISO 27001 9.3.3,
// GET /api/v1/isms/reviews/[id]/export/pdf) as a document model in the
// reader's language. Categories come from the protocol vocabulary of the
// management-review pages, statuses from the shared status vocabulary,
// dates in the locale's format.

import type { PdfReport, PdfSection } from "@/lib/pdf";
import type { OutputLocale } from "@/lib/output-locale";
import { outputFormatter, translatorFromTrees } from "@/lib/output-i18n";
import { documentText, vocabularyLabel } from "@/lib/reports/document-i18n";
import deReview from "../../../messages/de/management-review.json";
import enReview from "../../../messages/en/management-review.json";

interface ManagementReviewPdfInput {
  orgName: string | undefined;
  review: {
    title: string;
    reviewDate: string;
    status: string;
    description: string | null;
    minutes: string | null;
    periodStart: string | null;
    periodEnd: string | null;
    nextReviewDate: string | null;
    completedAt: Date | string | null;
  };
  chairName: string;
  participantNames: string[];
  items: Array<{
    category: string;
    content: string;
    decision: string | null;
    actionElementId: string | null;
    actionName: string | null;
    actionStatus: string | null;
  }>;
}

export function buildManagementReviewPdfReport(
  input: ManagementReviewPdfInput,
  locale: OutputLocale,
  /** [OP-506] The organisation's zone for timestamps. */
  timeZone?: string,
): PdfReport {
  const t = documentText(locale, "managementReview");
  const f = outputFormatter(locale, timeZone);
  const categories = translatorFromTrees(
    (locale === "en" ? enReview : deReview) as Record<string, unknown>,
    deReview as Record<string, unknown>,
    "protocol.categories",
  );
  const category = (c: string) => (categories.has(c) ? categories(c) : c);
  const status = (s: string | null) =>
    vocabularyLabel(locale, ["enums.status"], s, "");
  const { review, items, chairName, participantNames } = input;
  const day = (d: string | null) => (d ? f.day(d) : "—");

  const sections: PdfSection[] = [];
  sections.push({
    heading: t("frame"),
    kpis: [
      { label: t("reviewDate"), value: day(review.reviewDate) },
      { label: t("status"), value: status(review.status) },
      { label: t("items"), value: items.length },
      {
        label: t("decisions"),
        value: items.filter((i) => (i.decision ?? "").trim().length > 0).length,
      },
    ],
    table: {
      headers: [t("field"), t("value")],
      rows: [
        [t("chair"), chairName],
        [
          t("participants"),
          participantNames.length > 0 ? participantNames.join(", ") : "—",
        ],
        [
          t("period"),
          review.periodStart || review.periodEnd
            ? t("periodRange", {
                from: day(review.periodStart),
                to: day(review.periodEnd ?? review.reviewDate),
              })
            : t("sinceLast"),
        ],
        [t("nextReview"), day(review.nextReviewDate)],
        [
          t("completedAt"),
          review.completedAt ? f.dateTime(review.completedAt) : "—",
        ],
      ],
    },
  });

  if (review.description) {
    sections.push({ heading: t("description"), paragraph: review.description });
  }

  sections.push({
    heading: t("findingsHeading"),
    table: {
      headers: ["#", t("category"), t("finding"), t("decision"), t("action")],
      rows:
        items.length > 0
          ? items.map((item, i) => [
              i + 1,
              category(item.category),
              item.content,
              item.decision ?? "—",
              item.actionElementId
                ? `${item.actionElementId} ${item.actionName ?? ""} (${status(item.actionStatus)})`
                : "—",
            ])
          : [["—", "—", t("noItems"), "—", "—"]],
    },
  });

  if (review.minutes) {
    sections.push({ heading: t("minutes"), paragraph: review.minutes });
  }

  sections.push({
    heading: t("signatures"),
    paragraph: t("signaturesText"),
    notes: [
      `${t("placeDate")}: _______________________________`,
      `${t("chairSign", { name: chairName })}: _______________________________`,
      `${t("minuteTaker")}: _______________________________`,
    ],
  });

  return {
    locale,
    timeZone,
    title: t("title", { title: review.title }),
    subtitle: t("subtitle", { date: day(review.reviewDate) }),
    orgName: input.orgName,
    generatedAt: new Date(),
    sections,
  };
}
