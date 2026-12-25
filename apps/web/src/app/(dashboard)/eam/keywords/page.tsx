"use client";

// [OP-389] Showed "Loading..." forever next to a create button that did nothing; GET/POST /api/v1/eam/keywords existed.

import { useTranslations } from "next-intl";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { ModuleGate } from "@/components/module/module-gate";
import { EamRecordList } from "@/components/eam/record-list";
import { useHasOrgRole } from "@/hooks/use-has-org-role";

// [OP-531] Mirrors withAuth(...) of POST /api/v1/eam/keywords.
// Readers (viewer, auditor) see the list without the create form.
const CREATE_ROLES = ["admin", "risk_manager"] as const;

export default function KeywordsPage() {
  const canCreate = useHasOrgRole(CREATE_ROLES);
  const t = useTranslations("eamCatalog");
  return (
    <ModuleGate moduleKey="eam">
      <ModuleTabNav />
      <EamRecordList
        endpoint="/api/v1/eam/keywords"
        canCreate={canCreate}
        queryKey="keywords"
        labels={{
          title: t("keywords.title"),
          subtitle: t("keywords.subtitle"),
          empty: t("keywords.empty"),
          create: t("keywords.create"),
          loadFailed: t("list.loadFailed"),
          createFailed: t("list.createFailed"),
          none: t("list.none"),
        }}
        columns={[
          { key: "name", label: t("keywords.name") },
          { key: "usageCount", label: t("keywords.usageCount") },
        ]}
        fields={[
          {
            name: "name",
            label: t("keywords.name"),
            type: "text",
            required: true,
          },
        ]}
      />
    </ModuleGate>
  );
}
