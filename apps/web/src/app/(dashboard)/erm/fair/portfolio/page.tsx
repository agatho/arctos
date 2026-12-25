"use client";

import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import {
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  ZAxis,
} from "recharts";

import { ModuleGate } from "@/components/module/module-gate";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatCompactCurrency, formatCurrency } from "@/lib/format-date";
import { enumLabel } from "@/lib/enum-label";

interface TopRisk {
  riskId: string;
  riskTitle: string;
  riskCategory: string;
  status: string;
  ownerName?: string;
  aleP50: number;
  aleP95: number;
  aleMean: number;
  computedAt: string;
}

interface AggregateData {
  totalAleP50: number;
  totalAleP95: number;
  totalAleMean: number;
  riskCount: number;
  byCategory: Array<{
    category: string;
    aleP50: number;
    aleP95: number;
    count: number;
  }>;
}

const CATEGORY_COLORS: Record<string, string> = {
  strategic: "#8b5cf6",
  operational: "#3b82f6",
  financial: "#10b981",
  compliance: "#f59e0b",
  cyber: "#ef4444",
  reputational: "#ec4899",
  esg: "#06b6d4",
};

export default function FAIRPortfolioPage() {
  return (
    <ModuleGate moduleKey="erm">
      <FAIRPortfolioInner />
    </ModuleGate>
  );
}

function FAIRPortfolioInner() {
  const t = useTranslations("fair");
  const riskT = useTranslations("risk");
  const locale = useLocale();

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). The two fetches always ran together and
  // are read together — hence one query. Non-ok responses yield an empty
  // list or `null` respectively, as before; a network error ends up in the
  // query's error state (display stays: empty page).
  const { data: bundle, isPending: loading } = useQuery<{
    topRisks: TopRisk[];
    aggregate: AggregateData | null;
  }>({
    queryKey: ["erm", "fair", "portfolio"],
    queryFn: async () => {
      const [topRes, aggRes] = await Promise.all([
        fetch("/api/v1/erm/fair/top-risks?limit=50"),
        fetch("/api/v1/erm/fair/aggregate"),
      ]);

      let topRisks: TopRisk[] = [];
      let aggregate: AggregateData | null = null;
      if (topRes.ok) {
        const data = await topRes.json();
        topRisks = (data.data ?? []) as TopRisk[];
      }
      if (aggRes.ok) {
        const data = await aggRes.json();
        aggregate = (data.data ?? null) as AggregateData | null;
      }
      return { topRisks, aggregate };
    },
  });
  const topRisks = bundle?.topRisks ?? [];
  const aggregate = bundle?.aggregate ?? null;

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // Scatter data: x=frequency proxy (aleP50/lm est), y=magnitude proxy (aleP95-aleP50), size=aleP50
  const scatterData = topRisks.map((r) => ({
    x: r.aleMean > 0 ? r.aleP50 / r.aleMean : 1,
    y: r.aleP95 - r.aleP50,
    z: r.aleP50,
    name: r.riskTitle,
    category: r.riskCategory,
    color: CATEGORY_COLORS[r.riskCategory] ?? "#6b7280",
  }));

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("portfolioTitle")}</h1>
        <p className="text-muted-foreground">{t("portfolioSubtitle")}</p>
      </div>

      {/* Aggregate KPIs */}
      {aggregate && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card className="p-4 border-l-4 border-l-blue-500">
            <p className="text-sm text-muted-foreground">{t("totalALE")}</p>
            <p className="text-2xl font-bold">
              {formatEUR(locale, aggregate.totalAleP50)}
            </p>
            <p className="text-xs text-muted-foreground">
              P50 {t("aggregate")}
            </p>
          </Card>
          <Card className="p-4 border-l-4 border-l-red-500">
            <p className="text-sm text-muted-foreground">{t("totalVaR")}</p>
            <p className="text-2xl font-bold text-red-700">
              {formatEUR(locale, aggregate.totalAleP95)}
            </p>
            <p className="text-xs text-muted-foreground">
              P95 {t("aggregate")}
            </p>
          </Card>
          <Card className="p-4 border-l-4 border-l-green-500">
            <p className="text-sm text-muted-foreground">
              {t("quantifiedRisks")}
            </p>
            <p className="text-2xl font-bold">{aggregate.riskCount}</p>
          </Card>
          <Card className="p-4 border-l-4 border-l-purple-500">
            <p className="text-sm text-muted-foreground">{t("avgALE")}</p>
            <p className="text-2xl font-bold">
              {aggregate.riskCount > 0
                ? formatEUR(locale, aggregate.totalAleP50 / aggregate.riskCount)
                : "-"}
            </p>
          </Card>
        </div>
      )}

      {/* Portfolio Scatter */}
      {topRisks.length > 0 && (
        <Card className="p-6">
          <h3 className="text-lg font-semibold mb-4">{t("riskScatter")}</h3>
          <p className="text-sm text-muted-foreground mb-4">
            {t("riskScatterDesc")}
          </p>
          <div className="h-96">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis
                  type="number"
                  dataKey="x"
                  name={t("relativeFrequency")}
                  label={{
                    value: t("relativeFrequency"),
                    position: "bottom",
                    offset: -5,
                  }}
                  fontSize={11}
                />
                <YAxis
                  type="number"
                  dataKey="y"
                  name={t("tailRisk")}
                  tickFormatter={(v: number) =>
                    formatCompactCurrency(locale, v, "EUR")
                  }
                  label={{
                    value: t("tailRisk"),
                    angle: -90,
                    position: "insideLeft",
                  }}
                  fontSize={11}
                />
                <ZAxis type="number" dataKey="z" range={[100, 1000]} />
                <RechartsTooltip
                  content={({ payload }) => {
                    if (!payload || payload.length === 0) return null;
                    const d = payload[0].payload;
                    return (
                      <div className="bg-white border rounded-lg p-3 shadow-lg text-sm">
                        <p className="font-semibold">{d.name}</p>
                        <p>
                          {t("category")}:{" "}
                          {enumLabel(riskT, "category", d.category)}
                        </p>
                        <p>ALE P50: {formatEUR(locale, d.z)}</p>
                        <p>
                          {t("tailRisk")}: {formatEUR(locale, d.y)}
                        </p>
                      </div>
                    );
                  }}
                />
                <Scatter data={scatterData} fill="#3b82f6" />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap gap-3 mt-4">
            {Object.entries(CATEGORY_COLORS).map(([cat, color]) => (
              <div key={cat} className="flex items-center gap-1 text-xs">
                <div
                  className="w-3 h-3 rounded-full"
                  style={{ backgroundColor: color }}
                />
                <span>{cat}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Category Breakdown */}
      {aggregate && aggregate.byCategory.length > 0 && (
        <Card className="p-6">
          <h3 className="text-lg font-semibold mb-4">
            {t("categoryBreakdown")}
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b">
                  <th className="text-left p-2">{t("category")}</th>
                  <th className="text-right p-2">{t("riskCount")}</th>
                  <th className="text-right p-2">ALE P50</th>
                  <th className="text-right p-2">ALE P95</th>
                  <th className="text-right p-2">{t("percentOfTotal")}</th>
                </tr>
              </thead>
              <tbody>
                {aggregate.byCategory.map((cat) => (
                  <tr key={cat.category} className="border-b last:border-0">
                    <td className="p-2">
                      <div className="flex items-center gap-2">
                        <div
                          className="w-3 h-3 rounded-full"
                          style={{
                            backgroundColor:
                              CATEGORY_COLORS[cat.category] ?? "#6b7280",
                          }}
                        />
                        <Badge variant="outline">
                          {enumLabel(riskT, "category", cat.category)}
                        </Badge>
                      </div>
                    </td>
                    <td className="p-2 text-right">{cat.count}</td>
                    <td className="p-2 text-right font-mono">
                      {formatEUR(locale, cat.aleP50)}
                    </td>
                    <td className="p-2 text-right font-mono">
                      {formatEUR(locale, cat.aleP95)}
                    </td>
                    <td className="p-2 text-right">
                      {aggregate.totalAleP50 > 0
                        ? `${((cat.aleP50 / aggregate.totalAleP50) * 100).toFixed(1)}%`
                        : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Top Risks Ranking */}
      <Card className="p-6">
        <h3 className="text-lg font-semibold mb-4">{t("topRisksRanking")}</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b">
                <th className="text-left p-2">#</th>
                <th className="text-left p-2">{t("riskName")}</th>
                <th className="text-left p-2">{t("category")}</th>
                <th className="text-right p-2">ALE P50</th>
                <th className="text-right p-2">ALE P95</th>
                <th className="text-left p-2">{t("owner")}</th>
              </tr>
            </thead>
            <tbody>
              {topRisks.slice(0, 10).map((r, idx) => (
                <tr key={r.riskId} className="border-b last:border-0">
                  <td className="p-2 font-medium">{idx + 1}</td>
                  <td className="p-2 font-medium">{r.riskTitle}</td>
                  <td className="p-2">
                    <Badge variant="outline">
                      {enumLabel(riskT, "category", r.riskCategory)}
                    </Badge>
                  </td>
                  <td className="p-2 text-right font-mono">
                    {formatEUR(locale, r.aleP50)}
                  </td>
                  <td className="p-2 text-right font-mono text-red-600">
                    {formatEUR(locale, r.aleP95)}
                  </td>
                  <td className="p-2 text-muted-foreground">
                    {r.ownerName ?? "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-203, Wave 8b] Lives outside the component
 * and cannot read a hook — so the locale comes in as a parameter.
 * Before: `new Intl.NumberFormat("de-DE", { style: "currency" })`, i.e.
 * German currency amounts on a page read in English.
 */
function formatEUR(locale: string, value: number): string {
  return formatCurrency(locale, value, "EUR", { maximumFractionDigits: 0 });
}
