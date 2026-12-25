"use client";

// [OP-388] Was a "Coming Soon" page. It now imports an event log (CSV with a
// header row, three columns mapped to case, activity and timestamp), lists
// the imported logs, and shows the analysis of one: variants, throughput,
// direct-follows edges with waiting times, the longest wait and rework.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useDateFormat } from "@/lib/format-date";
import type { MiningAnalysis } from "@grc/shared";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";

interface EventLog {
  id: string;
  importName: string;
  status: string;
  eventCount: number | null;
  caseCount: number | null;
  activityCount: number | null;
  dateRangeStart: string | null;
  dateRangeEnd: string | null;
}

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
  const apiErrorMessage = useApiErrorMessage();
  const { formatDate, formatNumber } = useDateFormat();
  const [selected, setSelected] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [csv, setCsv] = useState("");
  const [caseCol, setCaseCol] = useState("case_id");
  const [activityCol, setActivityCol] = useState("activity");
  const [timeCol, setTimeCol] = useState("timestamp");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const logs = useQuery<EventLog[]>({
    queryKey: ["bpm", "mining"],
    queryFn: async () => {
      const res = await fetch("/api/v1/bpm/mining?limit=100");
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()).data ?? []) as EventLog[];
    },
  });
  const analysis = useQuery<{ analysis: MiningAnalysis }>({
    queryKey: ["bpm", "mining", selected],
    queryFn: async () => {
      const res = await fetch(`/api/v1/bpm/mining/${selected}/analysis`);
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()).data;
    },
    enabled: selected !== null,
  });

  const h = (v: number) => t("mining.hours", { value: formatNumber(v) });

  async function importLog(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/bpm/mining", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          importName: name.trim(),
          formatSource: "csv",
          csv,
          columnMapping: {
            caseId: caseCol.trim(),
            activity: activityCol.trim(),
            timestamp: timeCol.trim(),
          },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage(
          apiErrorMessage(
            apiErrorFromBody(res.status, json),
            res.status < 500
              ? t("mining.importRefused")
              : t("mining.importFailed"),
          ),
        );
        return;
      }
      setName("");
      setCsv("");
      setSelected(json.data.id);
      await logs.refetch();
    } finally {
      setBusy(false);
    }
  }

  if (logs.isPending) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const rows = logs.data ?? [];
  const a = analysis.data?.analysis;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("mining.title")}</h1>
        <p className="mt-1 text-sm text-gray-500">{t("mining.subtitle")}</p>
      </div>
      {logs.isError && (
        <p role="alert" className="text-sm text-red-700">
          {t("mining.loadFailed")}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("mining.eventLog")}</CardTitle>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("mining.empty")}</p>
          ) : (
            <ul className="divide-y text-sm">
              {rows.map((l) => (
                <li
                  key={l.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <button
                    type="button"
                    className={`text-left underline-offset-2 hover:underline ${selected === l.id ? "font-semibold" : ""}`}
                    onClick={() => setSelected(l.id)}
                  >
                    {l.importName}
                  </button>
                  <span className="text-xs text-muted-foreground">
                    {t("mining.counts", {
                      events: l.eventCount ?? 0,
                      cases: l.caseCount ?? 0,
                      activities: l.activityCount ?? 0,
                    })}
                    {l.dateRangeStart &&
                      ` · ${formatDate(l.dateRangeStart)} – ${formatDate(l.dateRangeEnd)}`}
                  </span>
                  <Badge variant="outline">
                    {t(
                      `mining.status.${l.status === "completed" ? "ready" : l.status}`,
                    )}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {selected && analysis.isPending && (
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      )}
      {a && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>{t("mining.discovery")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div>
                {t("mining.throughput", {
                  average: h(a.throughput.averageHours),
                  median: h(a.throughput.medianHours),
                  max: h(a.throughput.maxHours),
                })}
              </div>
              <div className="font-semibold">{t("mining.variants")}</div>
              <ol className="list-decimal space-y-1 pl-5">
                {a.variants.map((v, i) => (
                  <li key={i}>
                    {v.trace.join(" → ")}{" "}
                    <span className="text-muted-foreground">
                      ({v.cases} · {formatNumber(v.share)} %)
                    </span>
                  </li>
                ))}
              </ol>
              {a.rework.length > 0 && (
                <div>
                  <div className="font-semibold">{t("mining.rework")}</div>
                  {a.rework.map((r) => (
                    <div key={r.activity}>
                      {t("mining.reworkCases", {
                        activity: r.activity,
                        cases: r.cases,
                      })}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t("mining.dfg")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {a.bottleneck && (
                <p>
                  <span className="font-semibold">
                    {t("mining.bottleneck")}:
                  </span>{" "}
                  {a.bottleneck.from} → {a.bottleneck.to} (
                  {h(a.bottleneck.averageWaitHours)})
                </p>
              )}
              <table className="w-full">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-1 pr-2 font-medium">
                      {t("mining.edge")}
                    </th>
                    <th className="py-1 pr-2 text-right font-medium">
                      {t("mining.frequency")}
                    </th>
                    <th className="py-1 text-right font-medium">
                      {t("mining.averageWait")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {a.edges.map((e) => (
                    <tr
                      key={`${e.from}>${e.to}`}
                      className="border-b last:border-0"
                    >
                      <td className="py-1 pr-2">
                        {e.from} → {e.to}
                      </td>
                      <td className="py-1 pr-2 text-right tabular-nums">
                        {e.count}
                      </td>
                      <td className="py-1 text-right tabular-nums">
                        {h(e.averageWaitHours)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("mining.import")}</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={importLog} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-4">
              <label className="flex flex-col gap-1 text-sm">
                {t("mining.importName")}
                <input
                  className="rounded border px-2 py-1.5"
                  maxLength={500}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </label>
              {(
                [
                  ["caseColumn", caseCol, setCaseCol],
                  ["activityColumn", activityCol, setActivityCol],
                  ["timestampColumn", timeCol, setTimeCol],
                ] as const
              ).map(([key, value, set]) => (
                <label key={key} className="flex flex-col gap-1 text-sm">
                  {t(`mining.${key}`)}
                  <input
                    className="rounded border px-2 py-1.5"
                    value={value}
                    onChange={(e) => set(e.target.value)}
                    required
                  />
                </label>
              ))}
            </div>
            <label className="flex flex-col gap-1 text-sm">
              {t("mining.csv")}
              <Textarea
                rows={6}
                className="font-mono text-xs"
                value={csv}
                onChange={(e) => setCsv(e.target.value)}
                placeholder={t("mining.csvExample")}
              />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="submit"
                size="sm"
                disabled={busy || name.trim() === "" || csv.trim() === ""}
              >
                {t("mining.import")}
              </Button>
              {message && (
                <span role="status" className="text-sm text-red-700">
                  {message}
                </span>
              )}
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
