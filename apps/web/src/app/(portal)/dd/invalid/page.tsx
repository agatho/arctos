"use client";

import { useTranslations } from "next-intl";
import { Link2Off } from "lucide-react";

/**
 * [OP-507] A portal link whose token the server does not know. The common
 * cause is a clarification request: it rotates the token and mails a new
 * link, so the vendor's old link stops working. Before this page the portal
 * showed only "the questionnaire could not be loaded", and the expiry page
 * would have blamed a deadline that had not passed.
 */
export default function DdInvalidLinkPage() {
  const t = useTranslations("portal");
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <div className="rounded-full bg-amber-50 p-4 mb-6">
        <Link2Off size={40} className="text-amber-600" aria-hidden="true" />
      </div>

      <h1 className="text-2xl font-bold text-gray-900 mb-3">
        {t("linkInvalid")}
      </h1>

      <p className="text-gray-600 max-w-md mb-6">{t("linkInvalidMessage")}</p>

      <div className="rounded-lg border border-gray-200 bg-gray-50 p-6 max-w-md">
        <p className="text-sm text-gray-600">{t("linkInvalidHint")}</p>
      </div>
    </div>
  );
}
