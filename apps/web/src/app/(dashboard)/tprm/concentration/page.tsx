"use client";

// [OP-370] Was a placeholder: a 100 ms fake load and one card with "--".
// GET /api/v1/tprm/concentration has computed the spend concentration (HHI
// over active contract values per vendor) all along; POST stores it as a
// dated snapshot. This page shows both.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2, RefreshCcw } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useDateFormat } from "@/lib/format-date";

interface ConcentrationVendor {
  vendorId: string | null;
  vendorName: string;
  annualSpend: number;
}

interface Concentration {
  analysisType: string;
  analysisDate?: string;
  source: "live" | "snapshot";
  hhiScore: number | null;
  riskLevel: string | null;
  results: {
    vendors: ConcentrationVendor[];
    totalSpend: number;
    vendorCount?: number;
  };
}

const LEVEL_STYLE: Record<string, string> = {
  low: "bg-green-100 text-green-800 border-green-200",
  moderate: "bg-yellow-100 text-yellow-800 border-yellow-200",
  high: "bg-red-100 text-red-800 border-red-200",
};

export default function Page() {
  return (
    <ModuleGate moduleKey="tprm">
      <ModuleTabNav />
      <PageInner />
    </ModuleGate>
  );
}

function PageInner() {
  const t = useTranslations("tprmAdvanced");
  const { formatCurrency, formatNumber, formatDate } = useDateFormat();
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);

  const { data, isPending, isError, refetch } = useQuery<Concentration | null>({
    queryKey: ["tprm", "concentration", "spend"],
    queryFn: async () => {
      const res = await fetch("/api/v1/tprm/concentration?type=spend");
      if (!res.ok) throw new Error(String(res.status));
      const json = await res.json();
      return (json.data ?? null) as Concentration | null;
    },
  });

  async function runAnalysis() {
    setRunning(true);
    setRunError(null);
    try {
      const res = await fetch("/api/v1/tprm/concentration", {
        method: "POST",
      });
      if (!res.ok) {
        setRunError(t("concentration.runFailed"));
        return;
      }
      await refetch();
    } finally {
      setRunning(false);
    }
  }

  if (isPending) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const vendors = data?.results.vendors ?? [];
  const total = data?.results.totalSpend ?? 0;
  const level = data?.riskLevel ?? "low";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">{t("concentration.title")}</h1>
          <p className="text-sm text-muted-foreground">
            {data?.source === "snapshot" && data.analysisDate
              ? t("concentration.sourceSnapshot", {
                  date: formatDate(data.analysisDate),
                })
              : t("concentration.sourceLive")}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={runAnalysis}
          disabled={running}
        >
          <RefreshCcw size={14} className={running ? "animate-spin" : ""} />
          {t("concentration.analyze")}
        </Button>
      </div>

      {runError && (
        <p role="alert" className="text-sm text-red-700">
          {runError}
        </p>
      )}
      {isError && (
        <p role="alert" className="text-sm text-red-700">
          {t("concentration.loadFailed")}
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {t("concentration.hhi")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <p className="text-2xl font-bold">
              {formatNumber(data?.hhiScore ?? 0)}
            </p>
            <Badge variant="outline" className={LEVEL_STYLE[level] ?? ""}>
              {t(`concentration.hhiLevel.${level}`)}
            </Badge>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {t("concentration.totalSpend")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">
              {formatCurrency(total, "EUR", { maximumFractionDigits: 0 })}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {t("concentration.vendorCount")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">
              {formatNumber(data?.results.vendorCount ?? vendors.length)}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("concentration.spend")}</CardTitle>
        </CardHeader>
        <CardContent>
          {vendors.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("concentration.empty")}
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">
                    {t("concentration.vendor")}
                  </th>
                  <th className="py-2 pr-4 text-right font-medium">
                    {t("concentration.annualSpend")}
                  </th>
                  <th className="py-2 font-medium">
                    {t("concentration.share")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {vendors.map((v) => {
                  const share = total > 0 ? (v.annualSpend / total) * 100 : 0;
                  return (
                    <tr
                      key={v.vendorId ?? v.vendorName}
                      className="border-b last:border-0"
                    >
                      <td className="py-2 pr-4">{v.vendorName}</td>
                      <td className="py-2 pr-4 text-right tabular-nums">
                        {formatCurrency(v.annualSpend, "EUR", {
                          maximumFractionDigits: 0,
                        })}
                      </td>
                      <td className="py-2">
                        <div className="flex items-center gap-2">
                          <div className="h-2 w-32 rounded bg-muted">
                            <div
                              className="h-2 rounded bg-primary"
                              style={{ width: `${Math.min(share, 100)}%` }}
                            />
                          </div>
                          <span className="tabular-nums">
                            {formatNumber(share, {
                              maximumFractionDigits: 1,
                            })}{" "}
                            %
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
