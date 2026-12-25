"use client";

// [OP-391] Showed a fixed "visualization renders here" text and never called
// its route.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { ModuleGate } from "@/components/module/module-gate";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type GroupBy =
  | "lifecycleStatus"
  | "timeClassification"
  | "sixRStrategy"
  | "businessCriticality";

interface Roadmap {
  entries: Array<{
    id: string;
    name: string;
    group: string;
    phases: Array<{
      phase: "planning" | "active" | "retired";
      start: string;
      end: string | null;
    }>;
  }>;
  groups: Array<{ key: string; count: number }>;
}

const PHASE_CLASS: Record<string, string> = {
  planning: "bg-sky-300",
  active: "bg-green-400",
  retired: "bg-gray-300",
};

const DAY = 24 * 60 * 60 * 1000;

export default function EamRoadmapPage() {
  const t = useTranslations("eamDashboards.roadmap");
  const [groupBy, setGroupBy] = useState<GroupBy>("lifecycleStatus");
  // Read once per mount: rendering stays pure.
  const [now] = useState(() => Date.now());

  const q = useQuery<Roadmap>({
    queryKey: ["eam", "roadmap", groupBy],
    queryFn: async () => {
      const res = await fetch(`/api/v1/eam/roadmap?groupBy=${groupBy}`);
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()).data as Roadmap;
    },
  });

  const d = q.data;
  const dated = d?.entries.filter((e) => e.phases.length > 0) ?? [];
  const undated = (d?.entries.length ?? 0) - dated.length;

  // The axis spans every phase start and end, and today.
  const stamps = dated.flatMap((e) =>
    e.phases.flatMap((p) => [p.start, p.end]).filter(Boolean),
  ) as string[];
  const times = [...stamps.map((s) => new Date(s).getTime()), now];
  const from = Math.min(...times);
  const to = Math.max(...times, from + DAY);
  const pos = (ms: number) => ((ms - from) / (to - from)) * 100;
  const fromYear = new Date(from).getFullYear();
  const toYear = new Date(to).getFullYear();
  const years = Array.from(
    { length: toYear - fromYear + 1 },
    (_, i) => fromYear + i,
  );

  const groupValues = t.raw(`groupValues.${groupBy}`) as Record<string, string>;
  const groupLabel = (key: string) =>
    groupValues[key] ?? (key === "unassigned" ? t("unassigned") : key);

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
            {t("groupBy")}
            <select
              className="rounded border px-2 py-1.5"
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value as GroupBy)}
            >
              {(
                [
                  "lifecycleStatus",
                  "timeClassification",
                  "sixRStrategy",
                  "businessCriticality",
                ] as const
              ).map((g) => (
                <option key={g} value={g}>
                  {t(`groupOptions.${g}`)}
                </option>
              ))}
            </select>
          </label>
          <div className="flex gap-3 text-xs">
            {Object.keys(PHASE_CLASS).map((p) => (
              <span key={p} className="flex items-center gap-1">
                <span
                  className={`inline-block h-3 w-3 rounded ${PHASE_CLASS[p]}`}
                />
                {t(`phases.${p}`)}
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
        ) : dated.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        ) : (
          d!.groups.map((g) => {
            const entries = dated.filter((e) => e.group === g.key);
            if (entries.length === 0) return null;
            return (
              <Card key={g.key}>
                <CardHeader>
                  <CardTitle className="text-base">
                    {groupLabel(g.key)} ({entries.length})
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="relative ml-48 h-4 text-xs text-muted-foreground">
                    {years.map((y) => (
                      <span
                        key={y}
                        className="absolute"
                        style={{ left: `${pos(new Date(y, 0, 1).getTime())}%` }}
                      >
                        {y}
                      </span>
                    ))}
                  </div>
                  {entries.map((e) => (
                    <div key={e.id} className="flex items-center gap-2">
                      <span
                        className="w-46 shrink-0 truncate text-sm"
                        title={e.name}
                      >
                        {e.name}
                      </span>
                      <div className="relative h-5 flex-1 rounded bg-muted">
                        {e.phases.map((p) => {
                          const start = pos(new Date(p.start).getTime());
                          const end = pos(
                            p.end ? new Date(p.end).getTime() : to,
                          );
                          return (
                            <span
                              key={p.phase}
                              className={`absolute h-5 rounded ${PHASE_CLASS[p.phase]}`}
                              style={{
                                left: `${start}%`,
                                width: `${Math.max(end - start, 0.5)}%`,
                              }}
                              title={`${t(`phases.${p.phase}`)}: ${p.start}${p.end ? ` – ${p.end}` : ""}`}
                            />
                          );
                        })}
                        <span
                          className="absolute h-5 w-px bg-red-600"
                          style={{ left: `${pos(now)}%` }}
                          title={t("todayMarker")}
                        />
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            );
          })
        )}
        {undated > 0 && (
          <p className="text-sm text-muted-foreground">
            {t("undated", { count: undated })}
          </p>
        )}
      </div>
    </ModuleGate>
  );
}
