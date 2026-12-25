"use client";

// [OP-421] Texts were hard-coded German (the default locale is English); they come from `bcmsAdvanced.biaProcessesPage` now.

// BPM Overhaul Phase 4 C1: BIA-Processes overview with inline MTPD/RTO/RPO editor.

import { useCallback, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Save } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { UnvalidatedJson } from "@/lib/unvalidated-json";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";

interface ImpactRow {
  id?: string;
  processId: string;
  processName: string;
  department: string | null;
  mtpdHours: number | null;
  rtoHours: number | null;
  rpoHours: number | null;
  impact24h: string | null;
  impactOperational: number | null;
  impactFinancial: number | null;
  priorityRanking: number | null;
  isEssential: boolean;
}

export default function BiaProcessesPage() {
  const t = useTranslations("bcmsAdvanced.biaProcessesPage");
  const apiErrorMessage = useApiErrorMessage();
  const params = useParams<{ id: string }>();
  const biaId = params?.id ?? "";

  const [savingId, setSavingId] = useState<string | null>(null);

  // [Wave 7b · OP-080, Shape A] The fetch on mount lived in an
  // effect that called `setRows`/`setLoading` synchronously
  // (`react-hooks/set-state-in-effect`). For exactly this shape,
  // `@tanstack/react-query` is the intended resolution — and it has long
  // been a dependency of this workspace. The loading state now comes
  // from the query itself, not from a mirrored state field.
  const {
    data: serverRows = [],
    isPending,
    refetch,
  } = useQuery<ImpactRow[]>({
    queryKey: ["bcms", "bia", biaId, "impacts"],
    enabled: biaId !== "",
    queryFn: async () => {
      // Existing endpoint /api/v1/bcms/bia/[id]/impacts returns the impact rows
      const resp = await fetch(`/api/v1/bcms/bia/${biaId}/impacts`);
      if (!resp.ok) return [];
      const j = await resp.json();
      return ((j.data ?? []) as UnvalidatedJson[]).map((d) => ({
        id: d.id,
        processId: d.processId,
        processName: d.processName ?? t("unnamedProcess"),
        department: d.department ?? null,
        mtpdHours: d.mtpdHours,
        rtoHours: d.rtoHours,
        rpoHours: d.rpoHours,
        impact24h: d.impact24h,
        impactOperational: d.impactOperational,
        impactFinancial: d.impactFinancial,
        priorityRanking: d.priorityRanking,
        isEssential: !!d.isEssential,
      })) as ImpactRow[];
    },
  });

  // Without `id` in the URL the query fetches nothing; then there is nothing
  // to load either. `isPending` alone would stay true permanently in that case and the
  // page would show the spinner forever.
  const loading = biaId !== "" && isPending;

  // The table is an inline editor: the server state remains the server state,
  // the user's inputs lie on top of it as an overlay. Previously both were
  // the same state field, which is why a refetch would have silently
  // overwritten the pending inputs.
  const [edits, setEdits] = useState<Record<string, Partial<ImpactRow>>>({});

  const rows = useMemo<ImpactRow[]>(
    () => serverRows.map((r) => ({ ...r, ...edits[r.processId] })),
    [serverRows, edits],
  );

  const saveRow = useCallback(
    async (row: ImpactRow) => {
      setSavingId(row.processId);
      const resp = await fetch(`/api/v1/bcms/bia/${biaId}/impacts`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          processId: row.processId,
          mtpdHours: row.mtpdHours,
          rtoHours: row.rtoHours,
          rpoHours: row.rpoHours,
          impactOperational: row.impactOperational,
          impactFinancial: row.impactFinancial,
          priorityRanking: row.priorityRanking,
          isEssential: row.isEssential,
        }),
      });
      if (resp.ok) {
        toast.success(t("saved"));
        // This row's overlay is saved; from now on the server state applies
        // to it again.
        setEdits((cur) => {
          if (!(row.processId in cur)) return cur;
          const next = { ...cur };
          delete next[row.processId];
          return next;
        });
        void refetch();
      } else {
        toast.error(
          apiErrorMessage(await apiErrorFromResponse(resp), t("saveFailed")),
        );
      }
      setSavingId(null);
    },
    [biaId, refetch, t, apiErrorMessage],
  );

  const update = (i: number, patch: Partial<ImpactRow>) => {
    const processId = rows[i]?.processId;
    if (!processId) return;
    setEdits((cur) => ({
      ...cur,
      [processId]: { ...cur[processId], ...patch },
    }));
  };

  return (
    <ModuleGate moduleKey="bcms">
      <div className="space-y-4 p-4">
        <Link
          href={`/bcms/bia/${biaId}`}
          className="inline-flex items-center text-sm text-muted-foreground hover:underline"
        >
          <ArrowLeft className="mr-1 h-4 w-4" /> {t("backToBia")}
        </Link>

        <Card>
          <CardHeader>
            <CardTitle>{t("title")}</CardTitle>
            <CardDescription>{t("description")}</CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
            ) : rows.length === 0 ? (
              <p className="text-center text-sm text-muted-foreground">
                {t("empty")}
              </p>
            ) : (
              <div className="overflow-auto">
                <table className="min-w-full text-sm">
                  <thead className="border-b text-left">
                    <tr>
                      <th className="px-2 py-2">{t("columns.process")}</th>
                      <th className="px-2 py-2">{t("columns.department")}</th>
                      <th className="px-2 py-2">{t("columns.mtpd")}</th>
                      <th className="px-2 py-2">{t("columns.rto")}</th>
                      <th className="px-2 py-2">{t("columns.rpo")}</th>
                      <th className="px-2 py-2">{t("columns.operational")}</th>
                      <th className="px-2 py-2">{t("columns.financial")}</th>
                      <th className="px-2 py-2">{t("columns.priority")}</th>
                      <th className="px-2 py-2">{t("columns.essential")}</th>
                      <th className="px-2 py-2">&nbsp;</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={r.processId} className="border-b">
                        <td className="px-2 py-1">
                          <Link
                            href={`/processes/${r.processId}`}
                            className="hover:underline"
                          >
                            {r.processName}
                          </Link>
                        </td>
                        <td className="px-2 py-1 text-xs text-muted-foreground">
                          {r.department ?? "—"}
                        </td>
                        <td className="px-2 py-1">
                          <NumCell
                            value={r.mtpdHours}
                            onChange={(v) => update(i, { mtpdHours: v })}
                          />
                        </td>
                        <td className="px-2 py-1">
                          <NumCell
                            value={r.rtoHours}
                            onChange={(v) => update(i, { rtoHours: v })}
                          />
                        </td>
                        <td className="px-2 py-1">
                          <NumCell
                            value={r.rpoHours}
                            onChange={(v) => update(i, { rpoHours: v })}
                          />
                        </td>
                        <td className="px-2 py-1">
                          <NumCell
                            value={r.impactOperational}
                            onChange={(v) =>
                              update(i, { impactOperational: v })
                            }
                            min={0}
                            max={5}
                          />
                        </td>
                        <td className="px-2 py-1">
                          <NumCell
                            value={r.impactFinancial}
                            onChange={(v) => update(i, { impactFinancial: v })}
                            min={0}
                            max={5}
                          />
                        </td>
                        <td className="px-2 py-1">
                          <NumCell
                            value={r.priorityRanking}
                            onChange={(v) => update(i, { priorityRanking: v })}
                            min={0}
                          />
                        </td>
                        <td className="px-2 py-1">
                          <Switch
                            checked={r.isEssential}
                            onCheckedChange={(v) =>
                              update(i, { isEssential: v })
                            }
                          />
                        </td>
                        <td className="px-2 py-1">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => saveRow(r)}
                            aria-label={t("save")}
                            disabled={savingId === r.processId}
                          >
                            {savingId === r.processId ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Save className="h-3 w-3" />
                            )}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </ModuleGate>
  );
}

function NumCell({
  value,
  onChange,
  min,
  max,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  min?: number;
  max?: number;
}) {
  return (
    <Input
      type="number"
      value={value ?? ""}
      min={min}
      max={max}
      className="h-7 w-20 px-1 text-sm"
      onChange={(e) => {
        const raw = e.target.value;
        if (raw === "") return onChange(null);
        const n = parseInt(raw, 10);
        if (Number.isFinite(n)) onChange(n);
      }}
    />
  );
}
