// Privacy notice under Art. 13/14 GDPR — public, no auth required.
//
// Standard text for a self-hosted B2B GRC system. The operating tenant sets
// controller, DPO and hosting provider/location via PRIVACY_* environment
// variables; unset fields show a "not configured" marker. Have the text
// reviewed by counsel before production use — it is a starting point, not a
// substitute for legal review.

import type { ReactNode } from "react";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { getPrivacyData, withPlaceholderText } from "@/lib/legal";
import { formatDate } from "@/lib/format";

// [OP-502] The page text lives in the catalogue (`legalPages.privacy`); the
// date follows the request locale instead of a fixed "de".
export async function generateMetadata() {
  const t = await getTranslations("legalPages");
  return { title: t("privacy.metaTitle") };
}

export const dynamic = "force-dynamic";

const richTags = {
  strong: (chunks: ReactNode) => <strong>{chunks}</strong>,
  code: (chunks: ReactNode) => <code>{chunks}</code>,
};

export default async function PrivacyPage() {
  const t = await getTranslations("legalPages");
  const locale = await getLocale();
  const p = withPlaceholderText(getPrivacyData(), t("imprint.notConfigured"));

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <Link href="/" className="text-sm text-slate-500 hover:underline">
        ← {t("backHome")}
      </Link>

      <header>
        <h1 className="text-3xl font-semibold">{t("privacy.title")}</h1>
        <p className="mt-1 text-sm text-slate-500">{t("privacy.subtitle")}</p>
      </header>

      <section className="space-y-3 rounded-md border border-slate-200 p-6 text-sm dark:border-slate-800">
        <h2 className="text-lg font-semibold">
          {t("privacy.controllerTitle")}
        </h2>
        <p>{t("privacy.controllerIntro")}</p>
        <p className="rounded bg-slate-50 p-3 font-mono text-xs dark:bg-slate-900">
          {p.controllerName}
          <br />
          {p.controllerAddress}
        </p>
        <p>
          {t.rich("privacy.controllerImprintRef", {
            link: (chunks) => (
              <Link
                href="/legal/imprint"
                className="text-blue-600 hover:underline"
              >
                {chunks}
              </Link>
            ),
          })}
        </p>
      </section>

      {(p.dpoName || p.dpoEmail) && (
        <section className="space-y-3 rounded-md border border-slate-200 p-6 text-sm dark:border-slate-800">
          <h2 className="text-lg font-semibold">{t("privacy.dpoTitle")}</h2>
          {p.dpoName && <p>{p.dpoName}</p>}
          {p.dpoEmail && (
            <p>
              {t("privacy.dpoEmail")}{" "}
              <a
                href={`mailto:${p.dpoEmail}`}
                className="text-blue-600 hover:underline"
              >
                {p.dpoEmail}
              </a>
            </p>
          )}
        </section>
      )}

      <section className="space-y-3 rounded-md border border-slate-200 p-6 text-sm dark:border-slate-800">
        <h2 className="text-lg font-semibold">
          {t("privacy.processingTitle")}
        </h2>
        <p>{t("privacy.processingIntro")}</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>{t.rich("privacy.processingAccount", richTags)}</li>
          <li>{t.rich("privacy.processingContent", richTags)}</li>
          <li>{t.rich("privacy.processingTechnical", richTags)}</li>
          <li>{t.rich("privacy.processingAuditTrail", richTags)}</li>
        </ul>
        <p>{t.rich("privacy.processingLegalBasis", richTags)}</p>
      </section>

      <section className="space-y-3 rounded-md border border-slate-200 p-6 text-sm dark:border-slate-800">
        <h2 className="text-lg font-semibold">{t("privacy.hostingTitle")}</h2>
        <p>
          {t.rich("privacy.hostingLocation", {
            ...richTags,
            location: p.hostingLocation,
          })}
        </p>
        <p>{t.rich("privacy.hostingThirdCountry", richTags)}</p>
        <p>{t("privacy.hostingProcessorAgreement")}</p>
      </section>

      <section className="space-y-3 rounded-md border border-slate-200 p-6 text-sm dark:border-slate-800">
        <h2 className="text-lg font-semibold">{t("privacy.storageTitle")}</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>{t.rich("privacy.storageAccount", richTags)}</li>
          <li>{t.rich("privacy.storageAuditLogs", richTags)}</li>
          <li>{t.rich("privacy.storageContent", richTags)}</li>
        </ul>
      </section>

      <section className="space-y-3 rounded-md border border-slate-200 p-6 text-sm dark:border-slate-800">
        <h2 className="text-lg font-semibold">
          {t("privacy.recipientsTitle")}
        </h2>
        <p>{t("privacy.recipientsIntro")}</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>{t.rich("privacy.recipientsHosting", richTags)}</li>
          <li>{t.rich("privacy.recipientsEmail", richTags)}</li>
          <li>
            {t.rich("privacy.recipientsAiProviders", richTags)}
            <br />
            {t.rich("privacy.recipientsAiPolicy", richTags)}
            <br />
            {t.rich("privacy.recipientsAiTransparency", richTags)}
          </li>
          <li>{t("privacy.recipientsAuthorities")}</li>
        </ul>
      </section>

      <section className="space-y-3 rounded-md border border-slate-200 p-6 text-sm dark:border-slate-800">
        <h2 className="text-lg font-semibold">{t("privacy.rightsTitle")}</h2>
        <p>{t("privacy.rightsIntro")}</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>{t.rich("privacy.rightsAccess", richTags)}</li>
          <li>{t.rich("privacy.rightsRectification", richTags)}</li>
          <li>{t.rich("privacy.rightsErasure", richTags)}</li>
          <li>{t.rich("privacy.rightsRestriction", richTags)}</li>
          <li>{t.rich("privacy.rightsPortability", richTags)}</li>
          <li>{t.rich("privacy.rightsObjection", richTags)}</li>
          <li>{t.rich("privacy.rightsComplaint", richTags)}</li>
        </ul>
        <p>{t("privacy.rightsRequests")}</p>
      </section>

      <section className="space-y-3 rounded-md border border-slate-200 p-6 text-sm dark:border-slate-800">
        <h2 className="text-lg font-semibold">{t("privacy.authorityTitle")}</h2>
        <p>
          {t("privacy.authorityIntro")}
          <br />
          {p.supervisoryAuthority}
        </p>
      </section>

      <section className="space-y-3 rounded-md border border-slate-200 p-6 text-sm dark:border-slate-800">
        <h2 className="text-lg font-semibold">{t("privacy.cookiesTitle")}</h2>
        <p>{t("privacy.cookiesBody")}</p>
      </section>

      <section className="space-y-3 rounded-md border border-slate-200 p-6 text-sm dark:border-slate-800">
        <h2 className="text-lg font-semibold">{t("privacy.securityTitle")}</h2>
        <p>{t("privacy.securityIntro")}</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>{t("privacy.securityTls")}</li>
          <li>{t("privacy.securityPasswords")}</li>
          <li>{t("privacy.securityTenantIsolation")}</li>
          <li>{t("privacy.securityAuditTrail")}</li>
          <li>{t("privacy.securityBackups")}</li>
          <li>{t("privacy.securitySelfHosted")}</li>
          <li>{t("privacy.securityAiDisabled")}</li>
        </ul>
      </section>

      <section className="space-y-3 rounded-md border border-slate-200 p-6 text-sm dark:border-slate-800">
        <h2 className="text-lg font-semibold">{t("privacy.aiTitle")}</h2>
        <p>{t("privacy.aiSuggestions")}</p>
        <p>{t("privacy.aiException")}</p>
        <p>{t.rich("privacy.aiRegister", richTags)}</p>
      </section>

      {p.additionalText && (
        <section className="space-y-3 rounded-md border border-slate-200 p-6 text-sm dark:border-slate-800">
          <h2 className="text-lg font-semibold">
            {t("privacy.additionalTitle")}
          </h2>
          <p className="whitespace-pre-wrap">{p.additionalText}</p>
        </section>
      )}

      <p className="pt-4 text-xs text-slate-500">
        {t("asOf", { date: formatDate(new Date(), locale) })} ·{" "}
        <Link href="/legal/imprint" className="hover:underline">
          {t("privacy.imprintLink")}
        </Link>
      </p>
    </div>
  );
}
