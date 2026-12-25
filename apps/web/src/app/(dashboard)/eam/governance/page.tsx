"use client";

// [OP-394] Showed only a title. Lists the architecture elements with their
// governance status and applies an action to the selected ones through
// POST /api/v1/eam/governance/bulk, which reports per element.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useHasOrgRole } from "@/hooks/use-has-org-role";

interface Element {
  id: string;
  name: string;
  type: string;
  governanceStatus: string | null;
}

const STATUSES = [
  "draft",
  "pending_review",
  "approved",
  "rejected",
  "archived",
] as const;

const ACTIONS = [
  ["publish", "publish"],
  ["approve", "approve"],
  ["reject", "reject"],
  ["archive", "archive"],
  ["change_to_suggestion", "changeToSuggestion"],
] as const;

// [OP-531] Mirrors withAuth(...) of POST /api/v1/eam/governance/bulk.
// Readers (risk_manager, viewer, auditor) see the statuses without the
// selection and the actions.
const ACTION_ROLES = ["admin"] as const;

export default function EamGovernancePage() {
  const t = useTranslations("eamGovernance");
  const types = useTranslations("eamDataArchitecture");
  const canAct = useHasOrgRole(ACTION_ROLES);
  const [filter, setFilter] = useState<string>("pending_review");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [justification, setJustification] = useState("");
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<string | null>(null);

  const q = useQuery<Element[]>({
    queryKey: ["eam", "governance", "elements"],
    queryFn: async () => {
      // Page through: the route returns at most 100 per call.
      const all: Element[] = [];
      for (let offset = 0; offset < 5000; offset += 100) {
        const res = await fetch(
          `/api/v1/eam/elements?limit=100&offset=${offset}`,
        );
        if (!res.ok) throw new Error(String(res.status));
        const page = (await res.json()).data as Element[];
        all.push(...page);
        if (page.length < 100) break;
      }
      return all;
    },
  });

  const all = q.data ?? [];
  const statusOf = (e: Element) => e.governanceStatus ?? "draft";
  const rows = filter ? all.filter((e) => statusOf(e) === filter) : all;

  async function apply(action: string) {
    setBusy(true);
    setReport(null);
    try {
      const res = await fetch("/api/v1/eam/governance/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          elementIds: [...selected],
          action,
          justification: justification.trim() || undefined,
        }),
      });
      if (!res.ok) {
        setReport(t("page.failed"));
        return;
      }
      const { data } = (await res.json()) as {
        data: {
          processedCount: number;
          results: Array<{ success: boolean }>;
        };
      };
      const refused = data.results.filter((r) => !r.success);
      setReport(
        t("page.result", {
          done: data.processedCount,
          refused: refused.length,
        }),
      );
      setSelected(new Set());
      await q.refetch();
    } finally {
      setBusy(false);
    }
  }

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <ModuleGate moduleKey="eam">
      <div className="space-y-6">
        <ModuleTabNav />
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("page.subtitle")}
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm">
            {t("page.filter")}
            <select
              className="rounded border px-2 py-1.5"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setSelected(new Set());
              }}
            >
              <option value="">{t("page.allStatuses")}</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`status.${s}`)} (
                  {all.filter((e) => statusOf(e) === s).length})
                </option>
              ))}
            </select>
          </label>
          {canAct && (
            <label className="flex flex-col gap-1 text-sm">
              {t("page.justification")}
              <input
                className="w-72 rounded border px-2 py-1.5"
                value={justification}
                onChange={(e) => setJustification(e.target.value)}
              />
            </label>
          )}
          {canAct &&
            ACTIONS.map(([action, key]) => (
              <Button
                key={action}
                size="sm"
                variant={action === "reject" ? "destructive" : "outline"}
                disabled={busy || selected.size === 0}
                onClick={() => apply(action)}
              >
                {t(`actions.${key}`)}
              </Button>
            ))}
        </div>
        {report && (
          <p role="status" className="text-sm">
            {report}
          </p>
        )}

        <Card>
          <CardContent className="pt-6">
            {q.isError ? (
              <p role="alert" className="text-sm text-red-700">
                {t("page.loadFailed")}
              </p>
            ) : q.isPending ? (
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            ) : rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("page.empty")}</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    {canAct && <th className="w-8 py-2" />}
                    <th className="py-2 pr-4 font-medium">{t("page.name")}</th>
                    <th className="py-2 pr-4 font-medium">{t("page.type")}</th>
                    <th className="py-2 pr-4 font-medium">
                      {t("page.statusLabel")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((e) => (
                    <tr key={e.id} className="border-b last:border-0">
                      {canAct && (
                        <td className="py-2">
                          <input
                            type="checkbox"
                            aria-label={e.name}
                            checked={selected.has(e.id)}
                            onChange={() => toggle(e.id)}
                          />
                        </td>
                      )}
                      <td className="py-2 pr-4">{e.name}</td>
                      <td className="py-2 pr-4">
                        {types(`diagrams.componentTypes.${e.type}`)}
                      </td>
                      <td className="py-2 pr-4">
                        {t(`status.${statusOf(e)}`)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      </div>
    </ModuleGate>
  );
}
