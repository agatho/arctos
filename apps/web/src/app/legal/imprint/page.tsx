// Imprint (Impressum) under § 5 DDG (formerly TMG) — public, no auth required.
//
// Data comes from server-side env vars via lib/legal.ts. If the setup is
// not configured, a "[please configure]" placeholder is rendered with a
// clear notice banner for the operator.

import type { ReactNode } from "react";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import {
  getImprintData,
  isImprintConfigured,
  withPlaceholderText,
} from "@/lib/legal";
import { formatDate } from "@/lib/format";

// [OP-502] The page text lives in the catalogue (`legalPages.imprint`); the
// date follows the request locale instead of a fixed "de".
export async function generateMetadata() {
  const t = await getTranslations("legalPages");
  return { title: t("imprint.metaTitle") };
}

const ODR_URL = "https://ec.europa.eu/consumers/odr/";

const richTags = {
  strong: (chunks: ReactNode) => <strong>{chunks}</strong>,
  code: (chunks: ReactNode) => <code>{chunks}</code>,
};

export const dynamic = "force-dynamic";

function Row({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return (
    <div className="grid grid-cols-1 gap-1 sm:grid-cols-3">
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd className="sm:col-span-2">{value}</dd>
    </div>
  );
}

export default async function ImprintPage() {
  const t = await getTranslations("legalPages");
  const locale = await getLocale();
  const i = withPlaceholderText(getImprintData(), t("imprint.notConfigured"));
  const configured = isImprintConfigured();

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <Link href="/" className="text-sm text-slate-500 hover:underline">
        ← {t("backHome")}
      </Link>

      <header>
        <h1 className="text-3xl font-semibold">{t("imprint.title")}</h1>
        <p className="mt-1 text-sm text-slate-500">{t("imprint.subtitle")}</p>
      </header>

      {!configured && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          {t.rich("imprint.configNotice", richTags)}
          <br />
          <em>{t("imprint.configNoticeHint")}</em>
        </div>
      )}

      <section className="space-y-4 rounded-md border border-slate-200 p-6 dark:border-slate-800">
        <h2 className="text-lg font-semibold">{t("imprint.provider")}</h2>
        <dl className="space-y-2">
          <Row
            label={t("imprint.company")}
            value={
              i.legalForm ? `${i.companyName} ${i.legalForm}` : i.companyName
            }
          />
          <Row label={t("imprint.address")} value={i.street} />
          <Row label={t("imprint.city")} value={`${i.city}, ${i.country}`} />
          {i.managingDirectors && (
            <Row
              label={t("imprint.representatives")}
              value={i.managingDirectors}
            />
          )}
        </dl>
      </section>

      <section className="space-y-4 rounded-md border border-slate-200 p-6 dark:border-slate-800">
        <h2 className="text-lg font-semibold">{t("imprint.contact")}</h2>
        <dl className="space-y-2">
          <Row label={t("imprint.email")} value={i.email} />
          {i.phone && <Row label={t("imprint.phone")} value={i.phone} />}
        </dl>
      </section>

      {(i.registerCourt || i.registerNumber || i.vatId || i.businessId) && (
        <section className="space-y-4 rounded-md border border-slate-200 p-6 dark:border-slate-800">
          <h2 className="text-lg font-semibold">
            {t("imprint.registerAndTax")}
          </h2>
          <dl className="space-y-2">
            <Row label={t("imprint.registerCourt")} value={i.registerCourt} />
            <Row label={t("imprint.registerNumber")} value={i.registerNumber} />
            <Row label={t("imprint.vatId")} value={i.vatId} />
            <Row label={t("imprint.businessId")} value={i.businessId} />
          </dl>
        </section>
      )}

      {(i.supervisoryAuthority || i.professionalTitle) && (
        <section className="space-y-4 rounded-md border border-slate-200 p-6 dark:border-slate-800">
          <h2 className="text-lg font-semibold">
            {t("imprint.regulatedProfession")}
          </h2>
          <dl className="space-y-2">
            <Row
              label={t("imprint.supervisoryAuthority")}
              value={i.supervisoryAuthority}
            />
            <Row
              label={t("imprint.professionalTitle")}
              value={i.professionalTitle}
            />
          </dl>
        </section>
      )}

      {i.responsibleForContent && (
        <section className="space-y-4 rounded-md border border-slate-200 p-6 dark:border-slate-800">
          <h2 className="text-lg font-semibold">
            {t("imprint.responsibleForContent")}
          </h2>
          <p className="text-sm text-slate-500">
            {t("imprint.responsibleForContentBasis")}
          </p>
          <p>{i.responsibleForContent}</p>
        </section>
      )}

      {i.showEuDisputeResolutionNotice && (
        <section className="space-y-4 rounded-md border border-slate-200 p-6 dark:border-slate-800">
          <h2 className="text-lg font-semibold">
            {t("imprint.disputeResolution")}
          </h2>
          <p className="text-sm">
            {t.rich("imprint.disputeResolutionPlatform", {
              url: ODR_URL,
              link: (chunks) => (
                <a
                  href={ODR_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 hover:underline"
                >
                  {chunks}
                </a>
              ),
            })}
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {t("imprint.disputeResolutionDeclined")}
          </p>
        </section>
      )}

      {i.additionalText && (
        <section className="space-y-4 rounded-md border border-slate-200 p-6 dark:border-slate-800">
          <h2 className="text-lg font-semibold">
            {t("imprint.additionalNotes")}
          </h2>
          <p className="whitespace-pre-wrap">{i.additionalText}</p>
        </section>
      )}

      <section className="space-y-4 rounded-md border border-slate-200 p-6 dark:border-slate-800">
        <h2 className="text-lg font-semibold">{t("imprint.disclaimer")}</h2>
        <h3 className="text-sm font-semibold">
          {t("imprint.disclaimerContentTitle")}
        </h3>
        <p className="text-sm text-slate-700 dark:text-slate-500">
          {t("imprint.disclaimerContent")}
        </p>

        <h3 className="text-sm font-semibold">
          {t("imprint.disclaimerLinksTitle")}
        </h3>
        <p className="text-sm text-slate-700 dark:text-slate-500">
          {t("imprint.disclaimerLinks")}
        </p>

        <h3 className="text-sm font-semibold">{t("imprint.copyrightTitle")}</h3>
        <p className="text-sm text-slate-700 dark:text-slate-500">
          {t("imprint.copyright")}
        </p>
      </section>

      <p className="pt-4 text-xs text-slate-500">
        {t("asOf", { date: formatDate(new Date(), locale) })} ·{" "}
        <Link href="/legal/privacy" className="hover:underline">
          {t("imprint.privacyLink")}
        </Link>
      </p>
    </div>
  );
}
