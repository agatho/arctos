"use client";

// [OP-389] Showed "Loading..." forever next to a create button that did nothing; GET/POST /api/v1/eam/contexts existed.

import { useTranslations } from "next-intl";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { ModuleGate } from "@/components/module/module-gate";
import { EamRecordList } from "@/components/eam/record-list";
import { useHasOrgRole } from "@/hooks/use-has-org-role";

// [OP-531] Mirrors withAuth(...) of POST /api/v1/eam/contexts.
// Readers (viewer, auditor) see the list without the create form.
const CREATE_ROLES = ["admin"] as const;

export default function ContextsPage() {
  const canCreate = useHasOrgRole(CREATE_ROLES);
  const t = useTranslations("eamDataArchitecture");
  const types = ["as_is", "to_be", "scenario", "historical"] as const;
  return (
    <ModuleGate moduleKey="eam">
      <ModuleTabNav />
      <EamRecordList
        endpoint="/api/v1/eam/contexts"
        canCreate={canCreate}
        queryKey="contexts"
        labels={{
          title: t("contexts.title"),
          subtitle: t("contexts.subtitle"),
          empty: t("contexts.empty"),
          create: t("contexts.create"),
          loadFailed: t("list.loadFailed"),
          createFailed: t("list.createFailed"),
          none: t("list.none"),
        }}
        columns={[
          { key: "name", label: t("dataObjects.name") },
          {
            key: "contextType",
            label: t("contexts.type"),
            render: (r) => t(`contexts.types.${String(r.contextType)}`),
          },
          {
            key: "status",
            label: t("contexts.statusLabel"),
            render: (r) => t(`contexts.${String(r.status)}`),
          },
          { key: "validFrom", label: t("contexts.validFrom") },
          { key: "validTo", label: t("contexts.validTo") },
        ]}
        fields={[
          {
            name: "name",
            label: t("dataObjects.name"),
            type: "text",
            required: true,
          },
          {
            name: "contextType",
            label: t("contexts.type"),
            type: "select",
            required: true,
            options: types.map((v) => ({
              value: v,
              label: t(`contexts.types.${v}`),
            })),
          },
          { name: "validFrom", label: t("contexts.validFrom"), type: "date" },
          { name: "validTo", label: t("contexts.validTo"), type: "date" },
          {
            name: "description",
            label: t("contexts.description"),
            type: "text",
          },
        ]}
      />
    </ModuleGate>
  );
}
