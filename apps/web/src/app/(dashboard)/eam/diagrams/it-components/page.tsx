"use client";

// [OP-392] Showed "Loading..." forever next to a create button that did
// nothing; GET /api/v1/eam/diagrams/it-components returns the tree.

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { ModuleGate } from "@/components/module/module-gate";
import { Card, CardContent } from "@/components/ui/card";

interface ComponentNode {
  id: string;
  name: string;
  type: string;
  cycle?: boolean;
  children: ComponentNode[];
}

function Node({ node }: { node: ComponentNode }) {
  const t = useTranslations("eamDataArchitecture");
  return (
    <li className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{node.name}</span>
        <span className="rounded bg-muted px-1.5 py-0.5 text-xs">
          {t(`diagrams.componentTypes.${node.type}`)}
        </span>
        {node.cycle && (
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">
            {t("diagrams.cycle")}
          </span>
        )}
      </div>
      {node.children.length > 0 && (
        <ul className="ml-5 space-y-1 border-l pl-3">
          {node.children.map((c, i) => (
            <Node key={`${c.id}-${i}`} node={c} />
          ))}
        </ul>
      )}
    </li>
  );
}

export default function EamItComponentDiagramPage() {
  const t = useTranslations("eamDataArchitecture");
  const q = useQuery<ComponentNode[]>({
    queryKey: ["eam", "diagrams", "it-components"],
    queryFn: async () => {
      const res = await fetch("/api/v1/eam/diagrams/it-components");
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()).data as ComponentNode[];
    },
  });

  return (
    <ModuleGate moduleKey="eam">
      <div className="space-y-6">
        <ModuleTabNav />
        <div>
          <h1 className="text-2xl font-bold">{t("diagrams.itComponents")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("diagrams.itComponentsSubtitle")}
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
                {t("diagrams.itComponentsEmpty")}
              </p>
            ) : (
              <ul className="space-y-2 text-sm">
                {q.data.map((n, i) => (
                  <Node key={`${n.id}-${i}`} node={n} />
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </ModuleGate>
  );
}
