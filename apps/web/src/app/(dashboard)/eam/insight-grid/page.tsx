"use client";

// [OP-391] Showed a fixed "visualization renders here" text and never called
// its route; the route's cells could not be matched to its columns.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { ModuleGate } from "@/components/module/module-gate";
import { Card, CardContent } from "@/components/ui/card";

type Coloring = "lifecycle" | "time" | "sixR" | "criticality";

interface GridApp {
  applicationId: string;
  name: string;
  lifecyclePhase: string;
  timeClassification: string | null;
  sixRStrategy: string | null;
  businessCriticality: string | null;
}

interface InsightGrid {
  columns: Array<{ id: string; name: string }>;
  rows: Array<{ id: string; name: string; type: string }>;
  cells: Record<string, Record<string, GridApp[]>>;
}

const FIELD: Record<Coloring, keyof GridApp> = {
  lifecycle: "lifecyclePhase",
  time: "timeClassification",
  sixR: "sixRStrategy",
  criticality: "businessCriticality",
};

const PALETTE = [
  "bg-sky-100 text-sky-900",
  "bg-green-100 text-green-900",
  "bg-amber-100 text-amber-900",
  "bg-red-100 text-red-900",
  "bg-violet-100 text-violet-900",
  "bg-teal-100 text-teal-900",
];

export default function EamInsightGridPage() {
  const t = useTranslations("eamDashboards.insightGrid");
  const [timeRef, setTimeRef] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [coloring, setColoring] = useState<Coloring>("lifecycle");

  const q = useQuery<InsightGrid>({
    queryKey: ["eam", "insight-grid", timeRef, coloring],
    queryFn: async () => {
      const params = new URLSearchParams({ coloring });
      if (timeRef) params.set("timeRef", timeRef);
      const res = await fetch(`/api/v1/eam/insight-grid?${params}`);
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()).data as InsightGrid;
    },
  });

  const values = t.raw(`values.${coloring}`) as Record<string, string>;
  const order = Object.keys(values);
  const colourOf = (value: string | null) =>
    value && order.includes(value)
      ? PALETTE[order.indexOf(value) % PALETTE.length]
      : "bg-gray-100 text-gray-800";
  const labelOf = (value: string | null) =>
    value && values[value] ? values[value] : t("unclassified");

  const d = q.data;
  const rows = d?.rows.filter((r) => d.cells[r.id]) ?? [];

  return (
    <ModuleGate moduleKey="eam">
      <div className="space-y-6">
        <ModuleTabNav />
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1 text-sm">
            {t("timeline")}
            <input
              type="date"
              className="rounded border px-2 py-1.5"
              value={timeRef}
              onChange={(e) => setTimeRef(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("coloring")}
            <select
              className="rounded border px-2 py-1.5"
              value={coloring}
              onChange={(e) => setColoring(e.target.value as Coloring)}
            >
              {(Object.keys(FIELD) as Coloring[]).map((c) => (
                <option key={c} value={c}>
                  {t(c)}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap gap-2 text-xs">
            {order.map((v) => (
              <span key={v} className={`rounded px-2 py-0.5 ${colourOf(v)}`}>
                {values[v]}
              </span>
            ))}
          </div>
        </div>

        {q.isError ? (
          <p role="alert" className="text-sm text-red-700">
            {t("loadFailed")}
          </p>
        ) : q.isPending ? (
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        ) : !d || d.columns.length === 0 || rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        ) : (
          <Card>
            <CardContent className="overflow-x-auto pt-6">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    <th className="border p-2 text-left font-medium">
                      {t("component")}
                    </th>
                    {d.columns.map((c) => (
                      <th
                        key={c.id}
                        className="border p-2 text-left font-medium"
                      >
                        {c.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <th className="border p-2 text-left font-medium">
                        {r.name}
                      </th>
                      {d.columns.map((c) => (
                        <td key={c.id} className="border p-2 align-top">
                          <div className="flex flex-col gap-1">
                            {(d.cells[r.id]?.[c.id] ?? []).map((a) => {
                              const v = a[FIELD[coloring]] as string | null;
                              return (
                                <span
                                  key={a.applicationId}
                                  className={`rounded px-2 py-0.5 text-xs ${colourOf(v)}`}
                                  title={labelOf(v)}
                                >
                                  {a.name}
                                </span>
                              );
                            })}
                          </div>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        )}
      </div>
    </ModuleGate>
  );
}
