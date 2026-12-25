"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useDateFormat } from "@/lib/format-date";
import { useTranslations } from "next-intl";
import { enumLabel } from "@/lib/enum-label";
import Link from "next/link";
import { Plus } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { UnvalidatedJson } from "@/lib/unvalidated-json";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import { PortfolioQuadrantView } from "@/components/eam/portfolio-quadrant-view";
import { LifecycleTimelineView } from "@/components/eam/lifecycle-timeline-view";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";

// [OP-531] Applications are registered through the portfolio import
// (POST /api/v1/eam/applications/import, admin); the button led nowhere.
const REGISTER_ROLES = ["admin"] as const;

const LIFECYCLE_COLORS: Record<string, string> = {
  planned: "bg-blue-100 text-blue-900",
  active: "bg-green-100 text-green-900",
  phase_out: "bg-yellow-100 text-yellow-900",
  end_of_life: "bg-red-100 text-red-900",
  retired: "bg-gray-100 text-gray-500",
};

const TIME_COLORS: Record<string, string> = {
  tolerate: "bg-blue-100 text-blue-900",
  invest: "bg-green-100 text-green-900",
  migrate: "bg-yellow-100 text-yellow-900",
  eliminate: "bg-red-100 text-red-900",
};

export default function ApplicationsPage() {
  return (
    <ModuleGate moduleKey="eam">
      <ModuleTabNav />
      <ApplicationsInner />
    </ModuleGate>
  );
}

function ApplicationsInner() {
  // [ARCTOS-FULL-2026-08-31 · OP-070] Amounts were hard-wired to the German
  // number format, even though the page is translated.
  const { locale: numberLocale } = useDateFormat();
  const t = useTranslations("eam");
  const apiErrorMessage = useApiErrorMessage();
  const canRegister = useHasOrgRole(REGISTER_ROLES);
  const [view, setView] = useState<"list" | "quadrant" | "timeline">("list");

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`).
  // [OP-531] A failed load shows an error instead of an empty list.
  const {
    data: apps = [],
    isPending: loading,
    error,
  } = useQuery<UnvalidatedJson[]>({
    queryKey: ["eam", "applications"],
    queryFn: async () => {
      // [ARCTOS-FULL-2026-08-31 · OP-050] `limit=200` stays here deliberately
      // and is still a finding: `GET /api/v1/eam/applications` does NOT use
      // `paginate()`, but clamps by itself
      // (`Math.min(parseInt(limit ?? "100"), 500)`) and knows no `page`.
      // So this call site works today — it breaks the moment the route is
      // switched over to the contract. The guard in
      // `src/__tests__/lib/client-pagination-contract.test.ts` checks exactly
      // this pairing and turns red as soon as the route uses `paginate()`.
      // Switching the route over belongs to track 1a (see UMSETZUNG-WELLE-1B.md).
      const res = await fetch("/api/v1/eam/applications?limit=200");
      if (!res.ok) throw await apiErrorFromResponse(res);
      const json = await res.json();
      return (json.data ?? []) as UnvalidatedJson[];
    },
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("portfolio.title")}</h1>
        <div className="flex gap-2">
          <Button
            variant={view === "list" ? "default" : "outline"}
            size="sm"
            aria-pressed={view === "list"}
            onClick={() => setView("list")}
          >
            {t("portfolio.listView")}
          </Button>
          <Button
            variant={view === "quadrant" ? "default" : "outline"}
            size="sm"
            aria-pressed={view === "quadrant"}
            onClick={() => setView("quadrant")}
          >
            {t("portfolio.quadrantView")}
          </Button>
          <Button
            variant={view === "timeline" ? "default" : "outline"}
            size="sm"
            aria-pressed={view === "timeline"}
            onClick={() => setView("timeline")}
          >
            {t("portfolio.timelineView")}
          </Button>
          {canRegister && (
            <Button asChild>
              <Link href="/eam/import">
                <Plus className="h-4 w-4 mr-2" />
                {t("portfolio.registerApp")}
              </Link>
            </Button>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-700">
          {apiErrorMessage(error, t("portfolio.loadFailed"))}
        </p>
      )}

      {/* [OP-531] The view buttons switched a state nothing read. */}
      {view === "quadrant" && (
        <PortfolioQuadrantView totalApplications={apps.length} />
      )}
      {view === "timeline" && <LifecycleTimelineView />}
      {view === "list" && (
        <div className="grid gap-3">
          {apps.map((app) => (
            <Link
              key={app.element?.id ?? app.id}
              href={`/eam/applications/${app.element?.id ?? app.id}`}
            >
              <Card className="hover:shadow-md transition-shadow cursor-pointer">
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="font-medium">{app.element?.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {app.portfolio?.vendorName ?? "-"} | v
                      {app.portfolio?.version ?? "-"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {app.portfolio?.licenseType && (
                      <Badge variant="outline">
                        {enumLabel(
                          t,
                          "values.licenseType",
                          app.portfolio.licenseType,
                        )}
                      </Badge>
                    )}
                    {app.portfolio?.lifecycleStatus && (
                      <Badge
                        className={
                          LIFECYCLE_COLORS[app.portfolio.lifecycleStatus] ?? ""
                        }
                      >
                        {enumLabel(
                          t,
                          "values.lifecycleStatus",
                          app.portfolio.lifecycleStatus,
                        )}
                      </Badge>
                    )}
                    {app.portfolio?.timeClassification && (
                      <Badge
                        className={
                          TIME_COLORS[app.portfolio.timeClassification] ?? ""
                        }
                      >
                        {t(
                          `portfolio.${app.portfolio.timeClassification}` as Parameters<
                            typeof t
                          >[0],
                        )}
                      </Badge>
                    )}
                    {app.portfolio?.annualCost && (
                      <span className="text-sm font-medium">
                        {Number(app.portfolio.annualCost).toLocaleString(
                          numberLocale,
                          { style: "currency", currency: "EUR" },
                        )}
                      </span>
                    )}
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
