"use client";

// [OP-418] All texts were hard-coded German (the default locale is English),
// and "Create scenario" had no handler. Texts come from `isms.riskScenarioPage`
// now, and the button opens a form for threat, vulnerability and asset.

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  Loader2,
  RefreshCcw,
  Plus,
  Shield,
  AlertTriangle,
  ArrowRight,
  TrendingDown,
} from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { riskScoreLevel, type RiskScoreLevel } from "@grc/shared";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";

interface RiskScenario {
  id: string;
  scenario_code: string;
  title: string;
  description: string;
  threat_title: string | null;
  vulnerability_title: string | null;
  asset_name: string | null;
  likelihood: number;
  impact: number;
  risk_score: number;
  residual_likelihood: number;
  residual_impact: number;
  residual_score: number;
  treatment_strategy: string;
  status: string;
  synced_to_erm: boolean;
}

const TREATMENTS = ["mitigate", "accept", "transfer", "avoid"];
const STATUSES = ["identified", "analyzed", "treated", "accepted", "closed"];

const STATUS_COLORS: Record<string, string> = {
  identified: "bg-yellow-100 text-yellow-900",
  analyzed: "bg-blue-100 text-blue-900",
  treated: "bg-green-100 text-green-900",
  accepted: "bg-gray-100 text-gray-900",
  closed: "bg-gray-100 text-gray-600",
};

// [OP-447] Same bands as the risk register (@grc/shared). These pages had
// their own and rated score 4 "medium" where the register says "low".
const LEVEL_COLORS: Record<RiskScoreLevel, string> = {
  critical: "bg-red-600 text-white",
  veryHigh: "bg-red-500 text-white",
  high: "bg-orange-500 text-white",
  medium: "bg-yellow-400 text-yellow-900",
  low: "bg-green-400 text-green-900",
};

function riskColor(score: number): string {
  return LEVEL_COLORS[riskScoreLevel(score)];
}

const riskLevel = riskScoreLevel;

async function list(url: string): Promise<Array<Record<string, unknown>>> {
  const res = await fetch(url);
  if (!res.ok) return [];
  return ((await res.json()).data ?? []) as Array<Record<string, unknown>>;
}

function CreateScenarioDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const t = useTranslations("isms.riskScenarioPage");
  const apiErrorMessage = useApiErrorMessage();
  const [threatId, setThreatId] = useState("");
  const [vulnerabilityId, setVulnerabilityId] = useState("");
  const [assetId, setAssetId] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const options = useQuery({
    queryKey: ["isms", "risk-scenario-options"],
    enabled: open,
    queryFn: async () => {
      const [threats, vulnerabilities, assets] = await Promise.all([
        list("/api/v1/isms/threats?limit=100"),
        list("/api/v1/isms/vulnerabilities?limit=100"),
        list("/api/v1/assets?limit=100"),
      ]);
      return { threats, vulnerabilities, assets };
    },
  });

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/isms/risk-scenarios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          threatId,
          assetId,
          vulnerabilityId: vulnerabilityId || undefined,
          description: description || undefined,
        }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(
          apiErrorMessage(apiErrorFromBody(res.status, json), t("failed")),
        );
        return;
      }
      setThreatId("");
      setVulnerabilityId("");
      setAssetId("");
      setDescription("");
      onCreated();
      onClose();
    } finally {
      setSaving(false);
    }
  }

  const select = (
    label: string,
    value: string,
    onChange: (v: string) => void,
    items: Array<Record<string, unknown>>,
    optional = false,
  ) => (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      <select
        className="rounded border px-2 py-1.5"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{optional ? t("none") : t("choose")}</option>
        {items.map((i) => (
          <option key={String(i.id)} value={String(i.id)}>
            {String(i.title ?? i.name ?? i.id)}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("dialogTitle")}</DialogTitle>
        </DialogHeader>
        {options.isPending ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : (
          <div className="space-y-3">
            {select(
              t("threat"),
              threatId,
              setThreatId,
              options.data?.threats ?? [],
            )}
            {select(
              t("vulnerability"),
              vulnerabilityId,
              setVulnerabilityId,
              options.data?.vulnerabilities ?? [],
              true,
            )}
            {select(
              t("asset"),
              assetId,
              setAssetId,
              options.data?.assets ?? [],
            )}
            <label className="flex flex-col gap-1 text-sm">
              {t("description")}
              <textarea
                rows={3}
                className="rounded border px-2 py-1.5"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            {error && <p className="text-sm text-red-700">{error}</p>}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button disabled={!threatId || !assetId || saving} onClick={save}>
            {t("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function IsmsRisksInner() {
  const t = useTranslations("isms.riskScenarioPage");
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  // [OP-245 · Gestalt A] Fetch on mount through `@tanstack/react-query`
  // instead of an effect with mirrored loading and data state (pattern of
  // wave 7b, `catalogs/objects/page.tsx`).
  const {
    data: scenarios = [],
    isPending: loading,
    isFetching,
    refetch,
  } = useQuery<RiskScenario[]>({
    queryKey: ["isms", "risk-scenarios"],
    queryFn: async () => {
      const res = await fetch("/api/v1/isms/risk-scenarios?limit=100");
      if (!res.ok) return [];
      const json = await res.json();
      // API returns Drizzle format, merge with raw fields
      const items = (json.data ?? []).map((r: Record<string, unknown>) => ({
        id: r.id,
        scenario_code: r.scenarioCode || r.scenario_code || "",
        title: r.title || r.description?.toString().slice(0, 60) || "",
        description: r.description || "",
        threat_title: r.threatTitle || r.threat_title || null,
        vulnerability_title:
          r.vulnerabilityTitle || r.vulnerability_title || null,
        asset_name: r.assetName || r.asset_name || null,
        likelihood: r.likelihood ?? 0,
        impact: r.impact ?? 0,
        risk_score:
          r.riskScore ||
          r.risk_score ||
          Number(r.likelihood || 0) * Number(r.impact || 0),
        residual_likelihood: r.residualLikelihood || r.residual_likelihood || 0,
        residual_impact: r.residualImpact || r.residual_impact || 0,
        residual_score: r.residualScore || r.residual_score || 0,
        treatment_strategy:
          r.treatmentStrategy || r.treatment_strategy || "mitigate",
        status: r.status || "identified",
        synced_to_erm: r.syncedToErm || r.synced_to_erm || false,
      }));
      return items as RiskScenario[];
    },
  });

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const criticalCount = scenarios.filter((s) => s.risk_score >= 15).length;
  const treatedCount = scenarios.filter((s) => s.status === "treated").length;
  const syncedCount = scenarios.filter((s) => s.synced_to_erm).length;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="text-muted-foreground">{t("subtitle")}</p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchData}
            aria-label={t("refresh")}
          >
            <RefreshCcw
              size={14}
              className={isFetching ? "animate-spin" : ""}
            />
          </Button>
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus size={14} className="mr-1" /> {t("create")}
          </Button>
        </div>
      </div>

      <CreateScenarioDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={() => void refetch()}
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-4 gap-4">
        <div className="rounded-lg border p-4">
          <div className="text-sm text-muted-foreground">{t("total")}</div>
          <div className="text-2xl font-bold">{scenarios.length}</div>
        </div>
        <div className="rounded-lg border p-4 border-red-200 bg-red-50/50">
          <div className="text-sm text-red-600 flex items-center gap-1">
            <AlertTriangle size={12} /> {t("criticalHigh")}
          </div>
          <div className="text-2xl font-bold text-red-600">{criticalCount}</div>
        </div>
        <div className="rounded-lg border p-4 border-green-200 bg-green-50/50">
          <div className="text-sm text-green-600 flex items-center gap-1">
            <Shield size={12} /> {t("treatedCount")}
          </div>
          <div className="text-2xl font-bold text-green-600">
            {treatedCount}
          </div>
        </div>
        <div className="rounded-lg border p-4">
          <div className="text-sm text-muted-foreground flex items-center gap-1">
            <ArrowRight size={12} /> {t("inErm")}
          </div>
          <div className="text-2xl font-bold">{syncedCount}</div>
        </div>
      </div>

      {/* Scenario Table */}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : scenarios.length === 0 ? (
        <div className="text-center py-12">
          <Shield className="h-12 w-12 mx-auto text-gray-400 mb-4" />
          <h3 className="text-lg font-medium">{t("emptyTitle")}</h3>
          <p className="text-muted-foreground mt-1">{t("emptyHint")}</p>
        </div>
      ) : (
        <div className="rounded-lg border overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b">
              <tr>
                <th className="text-left px-4 py-3 font-medium text-gray-600 w-20">
                  {t("col.code")}
                </th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">
                  {t("col.scenario")}
                </th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">
                  {t("col.threat")}
                </th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">
                  {t("col.asset")}
                </th>
                <th className="text-center px-4 py-3 font-medium text-gray-600 w-24">
                  {t("col.inherent")}
                </th>
                <th className="text-center px-2 py-3 w-8"></th>
                <th className="text-center px-4 py-3 font-medium text-gray-600 w-24">
                  {t("col.residual")}
                </th>
                <th className="text-left px-4 py-3 font-medium text-gray-600 w-28">
                  {t("col.treatment")}
                </th>
                <th className="text-left px-4 py-3 font-medium text-gray-600 w-28">
                  {t("col.status")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {scenarios.map((s) => (
                <tr
                  key={s.id}
                  className="hover:bg-gray-50 cursor-pointer"
                  onClick={() => router.push(`/isms/risks/${s.id}`)}
                >
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                    {s.scenario_code}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-blue-700 hover:text-blue-900">
                      {s.title || t("untitled")}
                    </div>
                    {s.vulnerability_title && (
                      <div className="text-xs text-muted-foreground mt-0.5">
                        {t("vulnerabilityLine", {
                          title: s.vulnerability_title,
                        })}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {s.threat_title || "—"}
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {s.asset_name || "—"}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <Badge
                      className={`${riskColor(s.risk_score)} text-xs font-bold`}
                    >
                      {s.risk_score} {t(`level.${riskLevel(s.risk_score)}`)}
                    </Badge>
                  </td>
                  <td className="px-2 py-3 text-center">
                    <TrendingDown size={14} className="text-gray-400" />
                  </td>
                  <td className="px-4 py-3 text-center">
                    <Badge
                      className={`${riskColor(s.residual_score)} text-xs font-bold`}
                    >
                      {s.residual_score}{" "}
                      {t(`level.${riskLevel(s.residual_score)}`)}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant="outline" className="text-xs">
                      {TREATMENTS.includes(s.treatment_strategy)
                        ? t(`treatment.${s.treatment_strategy}`)
                        : s.treatment_strategy}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    <Badge className={STATUS_COLORS[s.status] || "bg-gray-100"}>
                      {STATUSES.includes(s.status)
                        ? t(`status.${s.status}`)
                        : s.status}
                    </Badge>
                    {s.synced_to_erm && (
                      <Badge
                        variant="outline"
                        className="ml-1 text-[10px] text-blue-600 border-blue-200"
                      >
                        ERM
                      </Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ERM Sync Info */}
      <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-4">
        <div className="flex items-center gap-2 text-sm font-medium text-blue-700">
          <ArrowRight size={14} />
          {t("ermTitle")}
        </div>
        <p className="text-sm text-blue-600 mt-1">{t("ermText")}</p>
      </div>
    </div>
  );
}

export default function IsmsRisksPage() {
  return (
    <ModuleGate moduleKey="isms">
      <ModuleTabNav groupKey="isms-core" />
      <IsmsRisksInner />
    </ModuleGate>
  );
}
