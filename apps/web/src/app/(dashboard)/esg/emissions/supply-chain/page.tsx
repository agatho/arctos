"use client";

// [OP-372] This page rendered two hardcoded arrays ("Demo data — would come
// from API in production") as real tCO2e figures per region and category,
// in German only. It now shows what the platform holds, from
// GET /api/v1/esg/supply-chain/hotspots: Scope 3 emissions of the year per
// GHG Protocol category, and supplier ESG risk per vendor country. There is
// no emissions-per-region figure, because activity data has no supplier.

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  AlertTriangle,
  ArrowLeft,
  Factory,
  Globe,
  Loader2,
} from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useDateFormat } from "@/lib/format-date";

interface Hotspots {
  year: number;
  totalScope3Tonnes: number;
  categories: Array<{
    category: number | null;
    tonnes: number;
    sources: number;
    sharePct: number;
  }>;
  countries: Array<{
    country: string | null;
    suppliers: number;
    avgScore: number | null;
    highRisk: number;
  }>;
}

export default function SupplyChainEmissionsPage() {
  return (
    <ModuleGate moduleKey="esg">
      <ModuleTabNav />
      <PageInner />
    </ModuleGate>
  );
}

function PageInner() {
  const t = useTranslations("esgAdvanced");
  const { formatNumber } = useDateFormat();
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);

  const { data, isPending, isError } = useQuery<Hotspots | null>({
    queryKey: ["esg", "supply-chain", "hotspots", year],
    queryFn: async () => {
      const res = await fetch(`/api/v1/esg/supply-chain/hotspots?year=${year}`);
      if (!res.ok) throw new Error(String(res.status));
      const json = await res.json();
      return (json.data ?? null) as Hotspots | null;
    },
  });

  const categories = data?.categories ?? [];
  const countries = data?.countries ?? [];
  const suppliers = countries.reduce((s, c) => s + c.suppliers, 0);
  const highRisk = countries.reduce((s, c) => s + c.highRisk, 0);
  const tonnes = (n: number) => formatNumber(n, { maximumFractionDigits: 1 });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link href="/esg/emissions" aria-label={t("supplyChain.back")}>
            <ArrowLeft
              size={18}
              className="text-gray-500 hover:text-gray-700"
            />
          </Link>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">
              {t("supplyChain.hotspotsTitle")}
            </h1>
            <p className="mt-1 text-sm text-gray-500">
              {t("supplyChain.hotspotsDescription")}
            </p>
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          {t("supplyChain.year")}
          <select
            className="rounded border px-2 py-1"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
          >
            {[thisYear, thisYear - 1, thisYear - 2, thisYear - 3].map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
      </div>

      {isError && (
        <p role="alert" className="text-sm text-red-700">
          {t("supplyChain.loadFailed")}
        </p>
      )}

      {isPending ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card>
              <CardContent className="flex items-center gap-3 p-4">
                <Factory size={20} className="text-gray-600" />
                <div>
                  <p className="text-xs text-gray-500">
                    {t("supplyChain.totalScope3")}
                  </p>
                  <p className="text-xl font-bold">
                    {tonnes(data?.totalScope3Tonnes ?? 0)} tCO₂e
                  </p>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center gap-3 p-4">
                <Globe size={20} className="text-blue-600" />
                <div>
                  <p className="text-xs text-gray-500">
                    {t("supplyChain.assessedSuppliers")}
                  </p>
                  <p className="text-xl font-bold">{formatNumber(suppliers)}</p>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center gap-3 p-4">
                <AlertTriangle size={20} className="text-orange-600" />
                <div>
                  <p className="text-xs text-gray-500">
                    {t("supplyChain.highRiskSuppliers")}
                  </p>
                  <p className="text-xl font-bold">{formatNumber(highRisk)}</p>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>{t("supplyChain.byCategory")}</CardTitle>
            </CardHeader>
            <CardContent>
              {categories.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t("supplyChain.noEmissions", { year })}
                </p>
              ) : (
                <ul className="space-y-2">
                  {categories.map((c) => (
                    <li
                      key={c.category ?? "none"}
                      className="grid grid-cols-[1fr_10rem_7rem] items-center gap-3 text-sm"
                    >
                      <span>
                        {c.category
                          ? t(`supplyChain.scope3Category.c${c.category}`)
                          : t("supplyChain.uncategorised")}
                      </span>
                      <div className="h-2 rounded bg-muted">
                        <div
                          className="h-2 rounded bg-primary"
                          style={{ width: `${Math.min(c.sharePct, 100)}%` }}
                        />
                      </div>
                      <span className="text-right tabular-nums">
                        {tonnes(c.tonnes)} t
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("supplyChain.byCountry")}</CardTitle>
            </CardHeader>
            <CardContent>
              {countries.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t("supplyChain.noAssessments")}
                </p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-2 pr-4 font-medium">
                        {t("supplyChain.country")}
                      </th>
                      <th className="py-2 pr-4 text-right font-medium">
                        {t("supplyChain.suppliers")}
                      </th>
                      <th className="py-2 pr-4 text-right font-medium">
                        {t("supplyChain.avgScore")}
                      </th>
                      <th className="py-2 text-right font-medium">
                        {t("supplyChain.highRisk")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {countries.map((c) => (
                      <tr
                        key={c.country ?? "none"}
                        className="border-b last:border-0"
                      >
                        <td className="py-2 pr-4">
                          {c.country ?? t("supplyChain.unknownCountry")}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {c.suppliers}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {c.avgScore ?? "—"}
                        </td>
                        <td className="py-2 text-right tabular-nums">
                          {c.highRisk}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
