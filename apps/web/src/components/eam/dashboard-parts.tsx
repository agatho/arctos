"use client";

// [OP-390] Shared pieces of the EAM dashboard pages (risk management,
// vulnerability monitor, business and technical alignment). Those pages
// showed a fixed "visualization renders here" text and never called their
// routes.

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function useEamDashboard<T>(path: string) {
  return useQuery<T>({
    queryKey: ["eam", "dashboard", path],
    queryFn: async () => {
      const res = await fetch(`/api/v1/eam/dashboards/${path}`);
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()).data as T;
    },
  });
}

export function DashboardFrame({
  title,
  subtitle,
  isPending,
  isError,
  children,
}: {
  title: string;
  subtitle: string;
  isPending: boolean;
  isError: boolean;
  children: React.ReactNode;
}) {
  const t = useTranslations("eamDashboards.common");
  return (
    <div className="space-y-6">
      <ModuleTabNav />
      <div>
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
      </div>
      {isError ? (
        <p role="alert" className="text-sm text-red-700">
          {t("loadFailed")}
        </p>
      ) : isPending ? (
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      ) : (
        children
      )}
    </div>
  );
}

/** A figure; null means nothing was measured and shows as such. */
export function Kpi({
  label,
  value,
  suffix = "",
}: {
  label: string;
  value: number | null;
  suffix?: string;
}) {
  const t = useTranslations("eamDashboards.common");
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-2xl font-bold">
          {value === null ? (
            <span
              className="text-base font-normal text-muted-foreground"
              title={t("notMeasuredHint")}
            >
              {t("notMeasured")}
            </span>
          ) : (
            `${value}${suffix}`
          )}
        </p>
      </CardContent>
    </Card>
  );
}

export function SimpleTable({
  head,
  rows,
  empty,
}: {
  head: string[];
  rows: Array<{ key: string; cells: React.ReactNode[] }>;
  empty: string;
}) {
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">{empty}</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            {head.map((h) => (
              <th key={h} className="py-2 pr-4 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b last:border-0">
              {r.cells.map((c, i) => (
                <td key={i} className="py-2 pr-4">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
