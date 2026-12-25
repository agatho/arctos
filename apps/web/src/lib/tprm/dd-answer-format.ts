// [OP-491] A supplier's answer as the reviewer reads it. The results page
// showed raw stored values: option keys ("iso_27001") instead of their
// labels, "true"/"false" for yes/no questions, and long text cut off after
// one line. This turns an answer into readable text in the viewer's
// language; the labels for yes/no come from the message catalogue.

import type { DdAnswer } from "@/lib/portal/dd-submission-gaps";
import { LOCALE_INTL_TAGS } from "@grc/shared/locales";
import {
  pickBilingual,
  type PortalLanguage,
} from "@/lib/portal/bilingual-text";

interface DdAnswerQuestion {
  questionType: string;
  options: Array<{ value: string; labelDe: string; labelEn: string }>;
}

interface DdAnswerFormatOptions {
  lang: PortalLanguage;
  /** Catalogue texts for a yes/no answer. */
  yes: string;
  no: string;
  /** Locale-aware date formatter of the page (useDateFormat). */
  formatDate: (value: string) => string;
}

/** The answer as text, or null when the question was not answered. */
export function formatDdAnswer(
  question: DdAnswerQuestion,
  answer: DdAnswer | null | undefined,
  opts: DdAnswerFormatOptions,
): string | null {
  if (!answer) return null;
  if (answer.answerChoice && answer.answerChoice.length > 0) {
    return answer.answerChoice
      .map((value) => {
        const opt = question.options.find((o) => o.value === value);
        return (
          (opt && pickBilingual(opts.lang, opt.labelDe, opt.labelEn)) ?? value
        );
      })
      .join(", ");
  }
  if (answer.answerBoolean !== undefined && answer.answerBoolean !== null) {
    return answer.answerBoolean ? opts.yes : opts.no;
  }
  if (answer.answerText !== undefined && answer.answerText.trim() !== "") {
    return answer.answerText;
  }
  if (answer.answerNumber !== undefined && answer.answerNumber !== "") {
    const n = Number(answer.answerNumber);
    return Number.isFinite(n)
      ? new Intl.NumberFormat(
          LOCALE_INTL_TAGS[opts.lang === "en" ? "en" : "de"],
        ).format(n)
      : answer.answerNumber;
  }
  if (answer.answerDate !== undefined && answer.answerDate !== "") {
    return opts.formatDate(answer.answerDate);
  }
  return null;
}
