"use client";

// [OP-392] Showed "Loading..." forever next to a create button that did
// nothing; GET /api/v1/eam/diagrams/data-objects returns the tree.

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { ModuleGate } from "@/components/module/module-gate";
import { Card, CardContent } from "@/components/ui/card";

interface DataObjectNode {
  id: string;
  name: string;
  dataCategory: string | null;
  classification: string | null;
  children: DataObjectNode[];
  crudApps: Array<{
    applicationId: string;
    applicationName: string | null;
    canCreate: boolean;
    canRead: boolean;
    canUpdate: boolean;
    canDelete: boolean;
  }>;
}

function crud(a: DataObjectNode["crudApps"][number]): string {
  return [
    a.canCreate && "C",
    a.canRead && "R",
    a.canUpdate && "U",
    a.canDelete && "D",
  ]
    .filter(Boolean)
    .join("");
}

function Node({ node }: { node: DataObjectNode }) {
  const t = useTranslations("eamDataArchitecture");
  return (
    <li className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{node.name}</span>
        {node.dataCategory && (
          <span className="rounded bg-muted px-1.5 py-0.5 text-xs">
            {t(`dataObjects.categories.${node.dataCategory}`)}
          </span>
        )}
        {node.classification && (
          <span className="rounded bg-muted px-1.5 py-0.5 text-xs">
            {t(`dataObjects.classifications.${node.classification}`)}
          </span>
        )}
        {node.crudApps.map((a) => (
          <span
            key={a.applicationId}
            className="rounded border px-1.5 py-0.5 text-xs"
            title={t("diagrams.crudHint")}
          >
            {a.applicationName ?? t("list.none")}: {crud(a) || "–"}
          </span>
        ))}
      </div>
      {node.children.length > 0 && (
        <ul className="ml-5 space-y-1 border-l pl-3">
          {node.children.map((c) => (
            <Node key={c.id} node={c} />
          ))}
        </ul>
      )}
    </li>
  );
}

export default function EamDataObjectDiagramPage() {
  const t = useTranslations("eamDataArchitecture");
  const q = useQuery<DataObjectNode[]>({
    queryKey: ["eam", "diagrams", "data-objects"],
    queryFn: async () => {
      const res = await fetch("/api/v1/eam/diagrams/data-objects");
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()).data as DataObjectNode[];
    },
  });

  return (
    <ModuleGate moduleKey="eam">
      <div className="space-y-6">
        <ModuleTabNav />
        <div>
          <h1 className="text-2xl font-bold">{t("diagrams.dataObjects")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("diagrams.dataObjectsSubtitle")}
          </p>
        </div>
        <Card>
          <CardContent className="pt-6">
            {q.isError ? (
              <p role="alert" className="text-sm text-red-700">
                {t("list.loadFailed")}
              </p>
            ) : q.isPending ? (
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            ) : q.data.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t("dataObjects.empty")}
              </p>
            ) : (
              <ul className="space-y-2 text-sm">
                {q.data.map((n) => (
                  <Node key={n.id} node={n} />
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </ModuleGate>
  );
}
