"use client";

// [OP-389] Showed "Loading..." forever next to a create button that did nothing; GET/POST /api/v1/eam/data-objects existed.

import { useTranslations } from "next-intl";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { ModuleGate } from "@/components/module/module-gate";
import { EamRecordList } from "@/components/eam/record-list";
import { useHasOrgRole } from "@/hooks/use-has-org-role";

// [OP-531] Mirrors withAuth(...) of POST /api/v1/eam/data-objects.
// Readers (viewer, auditor) see the list without the create form.
const CREATE_ROLES = ["admin", "risk_manager"] as const;

export default function DataObjectsPage() {
  const canCreate = useHasOrgRole(CREATE_ROLES);
  const t = useTranslations("eamDataArchitecture");
  const categories = [
    "master_data",
    "transaction_data",
    "reference_data",
    "analytical_data",
  ] as const;
  const classes = ["public", "internal", "confidential", "restricted"] as const;
  return (
    <ModuleGate moduleKey="eam">
      <ModuleTabNav />
      <EamRecordList
        endpoint="/api/v1/eam/data-objects?flat=true"
        canCreate={canCreate}
        queryKey="data-objects"
        labels={{
          title: t("dataObjects.title"),
          subtitle: t("dataObjects.subtitle"),
          empty: t("dataObjects.empty"),
          create: t("dataObjects.create"),
          loadFailed: t("list.loadFailed"),
          createFailed: t("list.createFailed"),
          none: t("list.none"),
        }}
        columns={[
          { key: "name", label: t("dataObjects.name") },
          {
            key: "dataCategory",
            label: t("dataObjects.category"),
            render: (r) =>
              t(`dataObjects.categories.${String(r.dataCategory)}`),
          },
          {
            key: "classification",
            label: t("dataObjects.classification"),
            render: (r) =>
              t(`dataObjects.classifications.${String(r.classification)}`),
          },
          { key: "qualityScore", label: t("dataObjects.qualityScore") },
        ]}
        fields={[
          {
            name: "name",
            label: t("dataObjects.name"),
            type: "text",
            required: true,
          },
          {
            name: "dataCategory",
            label: t("dataObjects.category"),
            type: "select",
            required: true,
            options: categories.map((v) => ({
              value: v,
              label: t(`dataObjects.categories.${v}`),
            })),
          },
          {
            name: "classification",
            label: t("dataObjects.classification"),
            type: "select",
            options: classes.map((v) => ({
              value: v,
              label: t(`dataObjects.classifications.${v}`),
            })),
          },
          {
            name: "qualityScore",
            label: t("dataObjects.qualityScore"),
            type: "number",
          },
        ]}
      />
    </ModuleGate>
  );
}
