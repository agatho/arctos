"use client";

// [OP-386] Was a placeholder: one card showing "--" after a fake 100 ms
// spinner. It now lists the value stream maps per process with lead time,
// value-add time and value-add ratio as the server computes them, shows a
// map's steps and waste analysis, and records a new map step by step.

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

const WASTES = [
  "defects",
  "overproduction",
  "waiting",
  "non_utilized_talent",
  "transportation",
  "inventory",
  "motion",
  "extra_processing",
] as const;

interface Step {
  id: string;
  name: string;
  cycleTimeMinutes: number;
  waitTimeMinutes: number;
  wasteTags?: string[];
}

interface ValueStreamMap {
  id: string;
  processId: string;
  processName: string;
  mapType: string;
  title: string;
  diagramData: { steps: Step[] };
  totalLeadTimeMinutes: string;
  totalValueAddMinutes: string;
  valueAddRatio: string;
  wasteAnalysis: Array<{
    wasteType: string;
    timeMinutes: number;
    percentage: number;
  }>;
}

interface StepDraft {
  name: string;
  cycle: string;
  wait: string;
  waste: string;
}

const emptyStep = (): StepDraft => ({
  name: "",
  cycle: "",
  wait: "0",
  waste: "",
});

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
  const { formatNumber } = useDateFormat();
  const [selected, setSelected] = useState<string | null>(null);
  const [processId, setProcessId] = useState("");
  const [mapType, setMapType] = useState("current_state");
  const [title, setTitle] = useState("");
  const [steps, setSteps] = useState<StepDraft[]>([emptyStep()]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const maps = useQuery<ValueStreamMap[]>({
    queryKey: ["bpm", "vsm"],
    queryFn: async () => {
      const res = await fetch("/api/v1/bpm/vsm?limit=100");
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()).data ?? []) as ValueStreamMap[];
    },
  });
  const processes = useQuery<Array<{ id: string; name: string }>>({
    queryKey: ["bpm", "processes-for-vsm"],
    queryFn: async () => {
      const res = await fetch("/api/v1/processes?limit=100");
      if (!res.ok) return [];
      return (await res.json()).data ?? [];
    },
  });

  const minutes = (v: string | number) =>
    t("vsm.minutes", { value: formatNumber(Number(v)) });
  const validSteps = steps.filter(
    (s) =>
      s.name.trim() !== "" &&
      s.cycle !== "" &&
      Number(s.cycle) >= 0 &&
      Number(s.wait) >= 0,
  );

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/bpm/vsm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          processId,
          mapType,
          title: title.trim(),
          diagramData: {
            steps: validSteps.map((s, i) => ({
              id: `s${i + 1}`,
              name: s.name.trim(),
              cycleTimeMinutes: Number(s.cycle),
              waitTimeMinutes: Number(s.wait || 0),
              wasteTags: s.waste ? [s.waste] : undefined,
            })),
          },
        }),
      });
      if (!res.ok) {
        setMessage(t("vsm.createFailed"));
        return;
      }
      setTitle("");
      setSteps([emptyStep()]);
      await maps.refetch();
    } finally {
      setBusy(false);
    }
  }

  if (maps.isPending) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const rows = maps.data ?? [];
  const current = rows.find((m) => m.id === selected) ?? null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("vsm.title")}</h1>
        <p className="mt-1 text-sm text-gray-500">{t("vsm.subtitle")}</p>
      </div>

      {maps.isError && (
        <p role="alert" className="text-sm text-red-700">
          {t("vsm.loadFailed")}
        </p>
      )}

      <Card>
        <CardContent className="pt-6">
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("vsm.empty")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">{t("vsm.map")}</th>
                    <th className="py-2 pr-4 font-medium">
                      {t("vsm.process")}
                    </th>
                    <th className="py-2 pr-4 text-right font-medium">
                      {t("vsm.leadTime")}
                    </th>
                    <th className="py-2 pr-4 text-right font-medium">
                      {t("vsm.valueAddTime")}
                    </th>
                    <th className="py-2 text-right font-medium">
                      {t("vsm.valueAddRatio")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((m) => (
                    <tr
                      key={m.id}
                      className={`border-b last:border-0 ${selected === m.id ? "bg-muted/50" : ""}`}
                    >
                      <td className="py-2 pr-4">
                        <button
                          type="button"
                          className="text-left underline-offset-2 hover:underline"
                          onClick={() => setSelected(m.id)}
                        >
                          {m.title}
                        </button>
                        <div>
                          <Badge variant="outline" className="mt-1">
                            {m.mapType === "future_state"
                              ? t("vsm.futureState")
                              : t("vsm.currentState")}
                          </Badge>
                        </div>
                      </td>
                      <td className="py-2 pr-4">{m.processName}</td>
                      <td className="py-2 pr-4 text-right tabular-nums">
                        {minutes(m.totalLeadTimeMinutes)}
                      </td>
                      <td className="py-2 pr-4 text-right tabular-nums">
                        {minutes(m.totalValueAddMinutes)}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {formatNumber(Number(m.valueAddRatio))} %
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {current && (
        <Card>
          <CardHeader>
            <CardTitle>{current.title}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-1 pr-4 font-medium">{t("vsm.step")}</th>
                  <th className="py-1 pr-4 text-right font-medium">
                    {t("vsm.cycleTime")}
                  </th>
                  <th className="py-1 pr-4 text-right font-medium">
                    {t("vsm.waitTime")}
                  </th>
                  <th className="py-1 font-medium">{t("vsm.wasteAnalysis")}</th>
                </tr>
              </thead>
              <tbody>
                {current.diagramData.steps.map((s) => (
                  <tr key={s.id} className="border-b last:border-0">
                    <td className="py-1 pr-4">{s.name}</td>
                    <td className="py-1 pr-4 text-right tabular-nums">
                      {minutes(s.cycleTimeMinutes)}
                    </td>
                    <td className="py-1 pr-4 text-right tabular-nums">
                      {minutes(s.waitTimeMinutes)}
                    </td>
                    <td className="py-1 text-xs">
                      {(s.wasteTags ?? [])
                        .map((w) => t(`vsm.wastes.${w}`))
                        .join(", ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {current.wasteAnalysis.length > 0 && (
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">
                  {t("vsm.wasteAnalysis")}
                </h3>
                {current.wasteAnalysis.map((w) => (
                  <div key={w.wasteType} className="text-sm">
                    {t(`vsm.wastes.${w.wasteType}`)}: {minutes(w.timeMinutes)} (
                    {formatNumber(w.percentage)} %)
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {(processes.data ?? []).length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t("vsm.create")}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={create} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="flex flex-col gap-1 text-sm">
                  {t("vsm.process")}
                  <select
                    className="rounded border px-2 py-1.5"
                    value={processId}
                    onChange={(e) => setProcessId(e.target.value)}
                    required
                  >
                    <option value="">{t("vsm.chooseProcess")}</option>
                    {(processes.data ?? []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  {t("vsm.mapType")}
                  <select
                    className="rounded border px-2 py-1.5"
                    value={mapType}
                    onChange={(e) => setMapType(e.target.value)}
                  >
                    <option value="current_state">
                      {t("vsm.currentState")}
                    </option>
                    <option value="future_state">{t("vsm.futureState")}</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  {t("vsm.mapTitle")}
                  <input
                    className="rounded border px-2 py-1.5"
                    maxLength={500}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                  />
                </label>
              </div>
              {steps.map((s, i) => (
                <div
                  key={i}
                  className="grid gap-2 sm:grid-cols-[1fr_8rem_8rem_12rem_auto] sm:items-end"
                >
                  <label className="flex flex-col gap-1 text-xs">
                    {t("vsm.step")}
                    <input
                      className="rounded border px-2 py-1.5 text-sm"
                      value={s.name}
                      onChange={(e) =>
                        setSteps((all) =>
                          all.map((x, j) =>
                            j === i ? { ...x, name: e.target.value } : x,
                          ),
                        )
                      }
                    />
                  </label>
                  {(["cycle", "wait"] as const).map((k) => (
                    <label key={k} className="flex flex-col gap-1 text-xs">
                      {k === "cycle" ? t("vsm.cycleTime") : t("vsm.waitTime")}
                      <input
                        type="number"
                        min={0}
                        step="any"
                        className="rounded border px-2 py-1.5 text-sm"
                        value={s[k]}
                        onChange={(e) =>
                          setSteps((all) =>
                            all.map((x, j) =>
                              j === i ? { ...x, [k]: e.target.value } : x,
                            ),
                          )
                        }
                      />
                    </label>
                  ))}
                  <label className="flex flex-col gap-1 text-xs">
                    {t("vsm.wasteType")}
                    <select
                      className="rounded border px-2 py-1.5 text-sm"
                      value={s.waste}
                      onChange={(e) =>
                        setSteps((all) =>
                          all.map((x, j) =>
                            j === i ? { ...x, waste: e.target.value } : x,
                          ),
                        )
                      }
                    >
                      <option value="">—</option>
                      {WASTES.map((w) => (
                        <option key={w} value={w}>
                          {t(`vsm.wastes.${w}`)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={steps.length === 1}
                    onClick={() =>
                      setSteps((all) => all.filter((_, j) => j !== i))
                    }
                  >
                    {t("vsm.removeStep")}
                  </Button>
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setSteps((all) => [...all, emptyStep()])}
                >
                  {t("vsm.addStep")}
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={
                    busy ||
                    processId === "" ||
                    title.trim() === "" ||
                    validSteps.length === 0
                  }
                >
                  {t("vsm.create")}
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
      )}
    </div>
  );
}
