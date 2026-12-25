"use client";

// [OP-373] Was a "Coming Soon" page with a list of planned features. KPI
// measurements could not be recorded at all; now they can
// (POST /api/v1/bpm/kpis/measurements, status computed from the KPI's
// thresholds), and this page shows every active KPI with its latest value
// (GET /api/v1/bpm/kpis/overview). KPIs are defined per process.

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useDateFormat } from "@/lib/format-date";

interface KpiOverview {
  id: string;
  name: string;
  metricType: string;
  unit: string;
  targetValue: number | null;
  measurementPeriod: string;
  processId: string;
  processName: string;
  latest: {
    actualValue: number | null;
    status: string;
    periodStart: string;
    periodEnd: string;
  } | null;
  measurements: number;
}

const STATUS_STYLE: Record<string, string> = {
  green: "bg-green-100 text-green-800 border-green-200",
  yellow: "bg-yellow-100 text-yellow-800 border-yellow-200",
  red: "bg-red-100 text-red-800 border-red-200",
};

export default function Page() {
  return (
    <ModuleGate moduleKey="bpm">
      <ModuleTabNav />
      <PageInner />
    </ModuleGate>
  );
}

function PageInner() {
  const t = useTranslations("bpmAdvanced");
  const { formatNumber, formatDate } = useDateFormat();
  const [kpiId, setKpiId] = useState("");
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const { data, isPending, isError, refetch } = useQuery<KpiOverview[]>({
    queryKey: ["bpm", "kpis", "overview"],
    queryFn: async () => {
      const res = await fetch("/api/v1/bpm/kpis/overview");
      if (!res.ok) throw new Error(String(res.status));
      const json = await res.json();
      return (json.data ?? []) as KpiOverview[];
    },
  });

  async function record(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/bpm/kpis/measurements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kpiDefinitionId: kpiId,
          periodStart,
          periodEnd,
          actualValue: Number(value),
        }),
      });
      if (!res.ok) {
        setMessage(t("kpi.recordFailed"));
        return;
      }
      setValue("");
      setMessage(t("kpi.recorded"));
      await refetch();
    } finally {
      setSaving(false);
    }
  }

  if (isPending) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const kpis = data ?? [];
  const canSubmit =
    kpiId !== "" &&
    periodStart !== "" &&
    periodEnd !== "" &&
    value.trim() !== "" &&
    !Number.isNaN(Number(value));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("kpi.title")}</h1>
        <p className="mt-1 text-sm text-gray-500">{t("kpi.description")}</p>
      </div>

      {isError && (
        <p role="alert" className="text-sm text-red-700">
          {t("kpi.loadFailed")}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("kpi.dashboard")}</CardTitle>
        </CardHeader>
        <CardContent>
          {kpis.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("kpi.empty")}{" "}
              <Link href="/processes" className="underline underline-offset-2">
                {t("kpi.toProcesses")}
              </Link>
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">
                    {t("kpi.definition")}
                  </th>
                  <th className="py-2 pr-4 font-medium">{t("kpi.process")}</th>
                  <th className="py-2 pr-4 text-right font-medium">
                    {t("kpi.target")}
                  </th>
                  <th className="py-2 pr-4 text-right font-medium">
                    {t("kpi.actual")}
                  </th>
                  <th className="py-2 pr-4 font-medium">{t("kpi.period")}</th>
                  <th className="py-2 font-medium">{t("kpi.statusLabel")}</th>
                </tr>
              </thead>
              <tbody>
                {kpis.map((k) => (
                  <tr key={k.id} className="border-b last:border-0">
                    <td className="py-2 pr-4">
                      <div>{k.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {t(`kpi.metricType.${k.metricType}`)}
                      </div>
                    </td>
                    <td className="py-2 pr-4">
                      <Link
                        href={`/processes/${k.processId}`}
                        className="underline underline-offset-2"
                      >
                        {k.processName}
                      </Link>
                    </td>
                    <td className="py-2 pr-4 text-right tabular-nums">
                      {formatNumber(k.targetValue)} {k.unit}
                    </td>
                    <td className="py-2 pr-4 text-right tabular-nums">
                      {k.latest
                        ? `${formatNumber(k.latest.actualValue)} ${k.unit}`
                        : "—"}
                    </td>
                    <td className="py-2 pr-4 text-xs text-muted-foreground">
                      {k.latest
                        ? `${formatDate(k.latest.periodStart)} – ${formatDate(k.latest.periodEnd)}`
                        : t("kpi.notMeasured")}
                    </td>
                    <td className="py-2">
                      {k.latest ? (
                        <Badge
                          variant="outline"
                          className={STATUS_STYLE[k.latest.status] ?? ""}
                        >
                          {t(`kpi.status.${k.latest.status}`)}
                        </Badge>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {kpis.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t("kpi.recordTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={record}
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
            >
              <label className="flex flex-col gap-1 text-sm lg:col-span-2">
                {t("kpi.definition")}
                <select
                  className="rounded border px-2 py-1.5"
                  value={kpiId}
                  onChange={(e) => setKpiId(e.target.value)}
                  required
                >
                  <option value="">{t("kpi.chooseKpi")}</option>
                  {kpis.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.processName}: {k.name} ({k.unit})
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("kpi.periodStart")}
                <input
                  type="date"
                  className="rounded border px-2 py-1.5"
                  value={periodStart}
                  onChange={(e) => setPeriodStart(e.target.value)}
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("kpi.periodEnd")}
                <input
                  type="date"
                  className="rounded border px-2 py-1.5"
                  value={periodEnd}
                  onChange={(e) => setPeriodEnd(e.target.value)}
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("kpi.actual")}
                <input
                  type="number"
                  step="any"
                  className="rounded border px-2 py-1.5"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  required
                />
              </label>
              <div className="flex items-center gap-3 lg:col-span-5">
                <Button type="submit" size="sm" disabled={!canSubmit || saving}>
                  {t("kpi.record")}
                </Button>
                {message && (
                  <span role="status" className="text-sm text-muted-foreground">
                    {message}
                  </span>
                )}
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
