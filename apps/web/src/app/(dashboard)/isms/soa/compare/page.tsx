"use client";

// [OP-396] Compares the control evaluations of two assessment runs through
// GET /api/v1/isms/soa/diff?fromRunId&toRunId, which answered 501 before.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { ModuleGate } from "@/components/module/module-gate";
import { Card, CardContent } from "@/components/ui/card";

interface Run {
  id: string;
  name: string;
}

type Change =
  "improved" | "worsened" | "unchanged" | "changed" | "added" | "removed";

interface RunDiff {
  summary: Record<Change, number>;
  entries: Array<{
    controlId: string;
    controlTitle: string | null;
    assetId: string | null;
    from: { result: string; maturity: number | null } | null;
    to: { result: string; maturity: number | null } | null;
    change: Change;
  }>;
}

const CHANGES: Change[] = [
  "worsened",
  "improved",
  "changed",
  "added",
  "removed",
  "unchanged",
];

const CHANGE_CLASS: Record<Change, string> = {
  improved: "bg-green-100 text-green-900",
  worsened: "bg-red-100 text-red-900",
  changed: "bg-amber-100 text-amber-900",
  added: "bg-sky-100 text-sky-900",
  removed: "bg-gray-200 text-gray-800",
  unchanged: "bg-gray-100 text-gray-700",
};

export default function SoaCompareRunsPage() {
  const t = useTranslations("ismsAssessment.soaCompare");
  const [fromRunId, setFromRunId] = useState("");
  const [toRunId, setToRunId] = useState("");
  const [hideUnchanged, setHideUnchanged] = useState(true);

  const runs = useQuery<Run[]>({
    queryKey: ["isms", "assessment-runs"],
    queryFn: async () => {
      const res = await fetch("/api/v1/isms/assessments?limit=100");
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()).data as Run[];
    },
  });

  const ready = fromRunId && toRunId && fromRunId !== toRunId;
  const diff = useQuery<RunDiff>({
    queryKey: ["isms", "soa-run-diff", fromRunId, toRunId],
    enabled: Boolean(ready),
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/isms/soa/diff?fromRunId=${fromRunId}&toRunId=${toRunId}`,
      );
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()).data as RunDiff;
    },
  });

  const result = (v: { result: string; maturity: number | null } | null) =>
    v
      ? `${t(`results.${v.result}`)}${v.maturity !== null ? ` (${v.maturity})` : ""}`
      : t("none");

  const rows =
    diff.data?.entries.filter(
      (e) => !hideUnchanged || e.change !== "unchanged",
    ) ?? [];

  return (
    <ModuleGate moduleKey="isms">
      <div className="space-y-6">
        <ModuleTabNav />
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-end gap-4">
          {(
            [
              ["from", fromRunId, setFromRunId],
              ["to", toRunId, setToRunId],
            ] as const
          ).map(([key, value, set]) => (
            <label key={key} className="flex flex-col gap-1 text-sm">
              {t(key)}
              <select
                className="rounded border px-2 py-1.5"
                value={value}
                onChange={(e) => set(e.target.value)}
              >
                <option value="">{t("choose")}</option>
                {(runs.data ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={hideUnchanged}
              onChange={(e) => setHideUnchanged(e.target.checked)}
            />
            {t("hideUnchanged")}
          </label>
        </div>

        {runs.isError || diff.isError ? (
          <p role="alert" className="text-sm text-red-700">
            {t("loadFailed")}
          </p>
        ) : !ready ? (
          <p className="text-sm text-muted-foreground">{t("pick")}</p>
        ) : diff.isPending ? (
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        ) : (
          <>
            <div className="flex flex-wrap gap-2 text-sm">
              {CHANGES.map((c) => (
                <span
                  key={c}
                  className={`rounded px-2 py-1 ${CHANGE_CLASS[c]}`}
                >
                  {t(`changes.${c}`)}: {diff.data.summary[c]}
                </span>
              ))}
            </div>
            <Card>
              <CardContent className="pt-6">
                {rows.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t("empty")}</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="py-2 pr-4 font-medium">
                          {t("control")}
                        </th>
                        <th className="py-2 pr-4 font-medium">{t("from")}</th>
                        <th className="py-2 pr-4 font-medium">{t("to")}</th>
                        <th className="py-2 pr-4 font-medium">{t("change")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((e) => (
                        <tr
                          key={`${e.controlId}-${e.assetId ?? ""}`}
                          className="border-b last:border-0"
                        >
                          <td className="py-2 pr-4">
                            <a
                              className="hover:underline"
                              href={`/controls/${e.controlId}`}
                            >
                              {e.controlTitle ?? e.controlId}
                            </a>
                          </td>
                          <td className="py-2 pr-4">{result(e.from)}</td>
                          <td className="py-2 pr-4">{result(e.to)}</td>
                          <td className="py-2 pr-4">
                            <span
                              className={`rounded px-2 py-0.5 text-xs ${CHANGE_CLASS[e.change]}`}
                            >
                              {t(`changes.${e.change}`)}
                            </span>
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
    </ModuleGate>
  );
}
