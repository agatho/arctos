"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { Plus, AlertTriangle, Globe } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { DataFlow } from "@grc/shared";

export default function DataFlowsPage() {
  return (
    <ModuleGate moduleKey="eam">
      <ModuleTabNav />
      <DataFlowsInner />
    </ModuleGate>
  );
}

function DataFlowsInner() {
  const t = useTranslations("eam");
  const label = useEnumLabel();
  const [filter, setFilter] = useState<"all" | "personal" | "crossBorder">(
    "all",
  );

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`); the filter is part of the key. A non-ok
  // response yields an empty list, as before, and is logged, as before.
  const { data: flows = [], isPending: loading } = useQuery<DataFlow[]>({
    queryKey: ["eam", "data-flows", filter],
    queryFn: async () => {
      // [ARCTOS-FULL-2026-08-31 · OP-050] like eam/applications: the route
      // clamps to 500 by itself and knows no `page`, so no 422 — but no
      // contract either. Switching the route over: track 1a.
      let url = "/api/v1/eam/data-flows?limit=200";
      if (filter === "personal") url += "&personalData=true";
      if (filter === "crossBorder") url += "&crossBorder=true";
      const res = await fetch(url);
      if (!res.ok) {
        console.error("eam/data-flows: data flows not loaded", res.status);
        return [];
      }
      const json = await res.json();
      return (json.data ?? []) as DataFlow[];
    },
  });

  const crossBorderCount = flows.filter((f) => f.crossesEuBorder).length;
  const personalCount = flows.filter((f) => f.containsPersonalData).length;
  const missingSafeguard = flows.filter(
    (f) => f.crossesEuBorder && f.schremsIiSafeguard === "none",
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("dataFlows.title")}</h1>
        <Button>
          <Plus className="h-4 w-4 mr-2" />
          {t("dataFlows.createFlow")}
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">
              {t("dataFlows.total")}
            </p>
            <p className="text-2xl font-bold">{flows.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">
              {t("dataFlows.personalData")}
            </p>
            <p className="text-2xl font-bold">{personalCount}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">
              {t("dataFlows.crossBorder")}
            </p>
            <p className="text-2xl font-bold">{crossBorderCount}</p>
          </CardContent>
        </Card>
        <Card className={missingSafeguard > 0 ? "border-red-200" : ""}>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">
              {t("dataFlows.missingSafeguards")}
            </p>
            <p
              className={`text-2xl font-bold ${missingSafeguard > 0 ? "text-red-600" : ""}`}
            >
              {missingSafeguard}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Filter */}
      <div className="flex gap-2">
        <Button
          variant={filter === "all" ? "default" : "outline"}
          size="sm"
          onClick={() => setFilter("all")}
        >
          {t("dataFlows.filterAll")}
        </Button>
        <Button
          variant={filter === "personal" ? "default" : "outline"}
          size="sm"
          onClick={() => setFilter("personal")}
        >
          {t("dataFlows.personalData")}
        </Button>
        <Button
          variant={filter === "crossBorder" ? "default" : "outline"}
          size="sm"
          onClick={() => setFilter("crossBorder")}
        >
          {t("dataFlows.crossBorder")}
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-32">
          <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
        </div>
      ) : (
        <div className="grid gap-3">
          {flows.map((flow) => (
            <Card key={flow.id}>
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="font-medium">{flow.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {enumLabel(
                      t,
                      "values.transferMechanism",
                      flow.transferMechanism,
                    )}{" "}
                    | {label("frequency", flow.frequency)} |{" "}
                    {flow.hostingSource ?? "?"} → {flow.hostingTarget ?? "?"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {flow.containsPersonalData && (
                    <Badge variant="destructive">
                      {t("dataFlows.personalData")}
                    </Badge>
                  )}
                  {flow.crossesEuBorder && (
                    <Badge
                      variant="outline"
                      className="border-red-300 text-red-700"
                    >
                      <Globe className="h-3 w-3 mr-1" />
                      {t("dataFlows.crossBorder")}
                    </Badge>
                  )}
                  {flow.crossesEuBorder &&
                    flow.schremsIiSafeguard === "none" && (
                      <Badge variant="destructive">
                        <AlertTriangle className="h-3 w-3 mr-1" />
                        {t("dataFlows.noSafeguard")}
                      </Badge>
                    )}
                  <Badge variant="outline">
                    {enumLabel(
                      t,
                      "values.encryption",
                      flow.encryptionInTransit,
                    )}
                  </Badge>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
