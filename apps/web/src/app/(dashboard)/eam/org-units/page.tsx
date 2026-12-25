"use client";

// [OP-389] Showed "Loading..." forever next to a create button that did nothing; GET/POST /api/v1/eam/org-units existed.

import { useTranslations } from "next-intl";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { ModuleGate } from "@/components/module/module-gate";
import { EamRecordList } from "@/components/eam/record-list";
import { useHasOrgRole } from "@/hooks/use-has-org-role";

// [OP-531] Mirrors withAuth(...) of POST /api/v1/eam/org-units.
// Readers (viewer, auditor) see the list without the create form.
const CREATE_ROLES = ["admin"] as const;

export default function OrgUnitsPage() {
  const canCreate = useHasOrgRole(CREATE_ROLES);
  const t = useTranslations("eamDataArchitecture");
  return (
    <ModuleGate moduleKey="eam">
      <ModuleTabNav />
      <EamRecordList
        endpoint="/api/v1/eam/org-units"
        canCreate={canCreate}
        queryKey="org-units"
        labels={{
          title: t("orgUnits.title"),
          subtitle: t("orgUnits.subtitle"),
          empty: t("orgUnits.empty"),
          create: t("orgUnits.create"),
          loadFailed: t("list.loadFailed"),
          createFailed: t("list.createFailed"),
          none: t("list.none"),
        }}
        columns={[
          { key: "name", label: t("dataObjects.name") },
          { key: "abbreviation", label: t("orgUnits.abbreviation") },
          { key: "location", label: t("orgUnits.location") },
          { key: "headCount", label: t("orgUnits.headCount") },
        ]}
        fields={[
          {
            name: "name",
            label: t("dataObjects.name"),
            type: "text",
            required: true,
          },
          {
            name: "abbreviation",
            label: t("orgUnits.abbreviation"),
            type: "text",
          },
          { name: "location", label: t("orgUnits.location"), type: "text" },
          { name: "headCount", label: t("orgUnits.headCount"), type: "number" },
        ]}
      />
    </ModuleGate>
  );
}
