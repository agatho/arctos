"use client";

// [OP-377] Was a placeholder: one card showing "--" after a fake 100 ms
// spinner. It now shows every active SLA of every vendor with its latest
// measurement and the breaches of the last twelve months, breached ones
// first, and records a measurement; whether it is met and how severe a
// breach is the server computes from the SLA's target.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useDateFormat } from "@/lib/format-date";

interface SlaRow {
  id: string;
  vendorId: string;
  vendorName: string;
  metricName: string;
  metricType: string;
  targetValue: number;
  unit: string;
  measurementPeriod: string;
  latest: {
    periodEnd: string;
    actualValue: number;
    isMet: boolean | null;
    breachSeverity: string | null;
  } | null;
  measured12m: number;
  breaches12m: number;
}

const BREACH_STYLE: Record<string, string> = {
  minor: "bg-yellow-100 text-yellow-800 border-yellow-200",
  major: "bg-orange-100 text-orange-800 border-orange-200",
  critical: "bg-red-100 text-red-800 border-red-200",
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
  const { formatDate, formatNumber } = useDateFormat();
  const [slaId, setSlaId] = useState("");
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [actual, setActual] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const { data, isPending, isError, refetch } = useQuery<SlaRow[]>({
    queryKey: ["tprm", "sla-monitoring"],
    queryFn: async () => {
      const res = await fetch("/api/v1/tprm/sla-monitoring");
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()).data ?? []) as SlaRow[];
    },
  });

  async function record(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/tprm/sla-measurements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slaDefinitionId: slaId,
          periodStart,
          periodEnd,
          actualValue: Number(actual),
        }),
      });
      if (!res.ok) {
        setMessage(t("sla.recordFailed"));
        return;
      }
      setActual("");
      setMessage(t("sla.recorded"));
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

  const rows = data ?? [];
  const breached = rows.filter((r) => r.latest?.isMet === false).length;
  const unmeasured = rows.filter((r) => r.latest === null).length;
  const summary: Array<[string, number]> = [
    [t("sla.activeSlas"), rows.length],
    [t("sla.breachedNow"), breached],
    [t("sla.notMeasured"), unmeasured],
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("sla.title")}</h1>
        <p className="mt-1 text-sm text-gray-500">{t("sla.subtitle")}</p>
      </div>

      {isError && (
        <p role="alert" className="text-sm text-red-700">
          {t("sla.loadFailed")}
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        {summary.map(([label, value]) => (
          <Card key={label}>
            <CardHeader>
              <CardTitle className="text-sm font-medium text-muted-foreground">
                {label}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold tabular-nums">{value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("sla.dashboard")}</CardTitle>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("sla.empty")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">{t("sla.vendor")}</th>
                    <th className="py-2 pr-4 font-medium">
                      {t("sla.definition")}
                    </th>
                    <th className="py-2 pr-4 text-right font-medium">
                      {t("sla.target")}
                    </th>
                    <th className="py-2 pr-4 text-right font-medium">
                      {t("sla.latest")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("sla.statusLabel")}
                    </th>
                    <th className="py-2 text-right font-medium">
                      {t("sla.breaches12m")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-b last:border-0">
                      <td className="py-2 pr-4">{r.vendorName}</td>
                      <td className="py-2 pr-4">
                        <div>{r.metricName}</div>
                        <div className="text-xs text-muted-foreground">
                          {t(`sla.metricType.${r.metricType}`)} ·{" "}
                          {t(`sla.period.${r.measurementPeriod}`)}
                        </div>
                      </td>
                      <td className="py-2 pr-4 text-right tabular-nums">
                        {formatNumber(r.targetValue)} {t(`sla.unit.${r.unit}`)}
                      </td>
                      <td className="py-2 pr-4 text-right tabular-nums">
                        {r.latest ? (
                          <>
                            <div>
                              {formatNumber(r.latest.actualValue)}{" "}
                              {t(`sla.unit.${r.unit}`)}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {formatDate(r.latest.periodEnd)}
                            </div>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="py-2 pr-4">
                        {r.latest === null ? (
                          <span className="text-xs text-muted-foreground">
                            {t("sla.notMeasured")}
                          </span>
                        ) : r.latest.isMet ? (
                          <Badge
                            variant="outline"
                            className="border-green-200 bg-green-100 text-green-800"
                          >
                            {t("sla.met")}
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className={
                              BREACH_STYLE[r.latest.breachSeverity ?? ""] ?? ""
                            }
                          >
                            {t("sla.breached")}
                            {r.latest.breachSeverity
                              ? ` · ${t(`sla.breachSeverity.${r.latest.breachSeverity}`)}`
                              : ""}
                          </Badge>
                        )}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {r.breaches12m}/{r.measured12m}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {rows.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t("sla.recordTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={record}
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
            >
              <label className="flex flex-col gap-1 text-sm lg:col-span-2">
                {t("sla.definition")}
                <select
                  className="rounded border px-2 py-1.5"
                  value={slaId}
                  onChange={(e) => setSlaId(e.target.value)}
                  required
                >
                  <option value="">{t("sla.chooseSla")}</option>
                  {rows.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.vendorName}: {r.metricName}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("sla.periodStart")}
                <input
                  type="date"
                  className="rounded border px-2 py-1.5"
                  value={periodStart}
                  onChange={(e) => setPeriodStart(e.target.value)}
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("sla.periodEnd")}
                <input
                  type="date"
                  className="rounded border px-2 py-1.5"
                  value={periodEnd}
                  onChange={(e) => setPeriodEnd(e.target.value)}
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("sla.actual")}
                <input
                  type="number"
                  step="any"
                  className="rounded border px-2 py-1.5"
                  value={actual}
                  onChange={(e) => setActual(e.target.value)}
                  required
                />
              </label>
              <div className="flex items-center gap-3 lg:col-span-5">
                <Button
                  type="submit"
                  size="sm"
                  disabled={
                    saving ||
                    slaId === "" ||
                    periodStart === "" ||
                    periodEnd === "" ||
                    actual.trim() === "" ||
                    Number.isNaN(Number(actual))
                  }
                >
                  {t("sla.record")}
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
