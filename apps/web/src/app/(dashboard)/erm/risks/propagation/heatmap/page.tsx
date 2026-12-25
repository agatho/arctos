"use client";

// [OP-520] Propagation heatmap: the propagation page linked here, but the
// page did not exist. It renders `GET /api/v1/erm/propagation/heatmap` (the
// propagated score summed per affected organisation over the latest
// simulations) as a table whose score cells are shaded by intensity, with a
// legend and links to the source risks.

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { ArrowLeft, Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useDateFormat } from "@/lib/format-date";

interface HeatmapRisk {
  id: string;
  title: string;
}

interface HeatmapEntry {
  orgId: string;
  totalPropagatedScore: number;
  riskCount: number;
  risks?: HeatmapRisk[];
}

interface OrgInfo {
  id: string;
  name: string;
}

type Band = "low" | "moderate" | "high" | "veryHigh";

const BANDS: Band[] = ["low", "moderate", "high", "veryHigh"];

const BAND_CLASSES: Record<Band, string> = {
  low: "bg-green-100 text-green-950",
  moderate: "bg-yellow-100 text-yellow-950",
  high: "bg-orange-200 text-orange-950",
  veryHigh: "bg-red-300 text-red-950",
};

/** The intensity band of `score`, relative to the highest score shown. */
function bandOf(score: number, max: number): Band {
  if (max <= 0) return "low";
  const ratio = score / max;
  if (ratio > 0.75) return "veryHigh";
  if (ratio > 0.5) return "high";
  if (ratio > 0.25) return "moderate";
  return "low";
}

export default function PropagationHeatmapPage() {
  return (
    <ModuleGate moduleKey="erm">
      <PropagationHeatmapInner />
    </ModuleGate>
  );
}

function PropagationHeatmapInner() {
  const t = useTranslations("propagation");
  const { formatNumber } = useDateFormat();

  const {
    data: entries = [],
    isPending,
    isError,
  } = useQuery<HeatmapEntry[]>({
    queryKey: ["erm", "propagation", "heatmap"],
    queryFn: async () => {
      const res = await fetch("/api/v1/erm/propagation/heatmap");
      if (!res.ok) throw new Error(`heatmap ${res.status}`);
      const json = await res.json();
      return (json.data ?? []) as HeatmapEntry[];
    },
  });

  // Organisation names, best effort: the list is admin-only, so other roles
  // see the shortened id. Same cache key as the header's org switcher.
  const { data: orgs = [] } = useQuery<OrgInfo[]>({
    queryKey: ["organizations", "switcher"],
    queryFn: async () => {
      const res = await fetch(
        "/api/v1/organizations?" + new URLSearchParams({ limit: "100" }),
      );
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as OrgInfo[];
    },
  });
  const orgName = (id: string) =>
    orgs.find((o) => o.id === id)?.name ?? `${id.slice(0, 8)}…`;

  const max = entries.reduce((m, e) => Math.max(m, e.totalPropagatedScore), 0);

  return (
    <div className="space-y-6 p-6">
      <div>
        <Link
          href="/erm/risks/propagation"
          className="inline-flex items-center text-sm text-muted-foreground hover:underline"
        >
          <ArrowLeft className="mr-1 h-4 w-4" aria-hidden="true" />
          {t("heatmapPage.back")}
        </Link>
        <h1 className="mt-2 text-2xl font-bold">{t("heatmapPage.title")}</h1>
        <p className="text-muted-foreground">{t("heatmapPage.description")}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {t("heatmapPage.legend.title")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-wrap gap-3 text-sm">
            {BANDS.map((band) => (
              <li key={band} className="flex items-center gap-2">
                <span
                  className={`inline-block h-4 w-6 rounded border ${BAND_CLASSES[band]}`}
                  aria-hidden="true"
                />
                {t(`heatmapPage.legend.bands.${band}`)}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">
            {t("heatmapPage.legend.note")}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          {isPending ? (
            <div className="flex h-32 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : isError ? (
            <p role="alert" className="p-8 text-center text-destructive">
              {t("heatmapPage.loadFailed")}
            </p>
          ) : entries.length === 0 ? (
            <p className="p-8 text-center text-muted-foreground">
              {t("heatmapPage.empty")}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <caption className="sr-only">
                  {t("heatmapPage.caption")}
                </caption>
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th scope="col" className="p-3 text-left">
                      {t("heatmapPage.columns.organization")}
                    </th>
                    <th scope="col" className="p-3 text-right">
                      {t("heatmapPage.columns.score")}
                    </th>
                    <th scope="col" className="p-3 text-right">
                      {t("heatmapPage.columns.simulations")}
                    </th>
                    <th scope="col" className="p-3 text-left">
                      {t("heatmapPage.columns.risks")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => {
                    const band = bandOf(entry.totalPropagatedScore, max);
                    const risks = entry.risks ?? [];
                    return (
                      <tr key={entry.orgId} className="border-b">
                        <th scope="row" className="p-3 text-left font-medium">
                          {orgName(entry.orgId)}
                        </th>
                        <td
                          className={`p-3 text-right font-semibold ${BAND_CLASSES[band]}`}
                        >
                          {formatNumber(entry.totalPropagatedScore, {
                            maximumFractionDigits: 1,
                          })}
                          <span className="ml-2 text-xs font-normal">
                            ({t(`heatmapPage.legend.bands.${band}`)})
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          {formatNumber(entry.riskCount)}
                        </td>
                        <td className="p-3">
                          {risks.length === 0 ? (
                            <span className="text-muted-foreground">
                              {t("heatmapPage.noRisks")}
                            </span>
                          ) : (
                            <ul className="space-y-1">
                              {risks.map((r) => (
                                <li key={r.id}>
                                  <Link
                                    href={`/risks/${r.id}`}
                                    className="text-primary hover:underline"
                                  >
                                    {r.title}
                                  </Link>
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
