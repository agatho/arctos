"use client";

import { useCallback, useState, useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { enumLabel } from "@/lib/enum-label";
import { useParams, useRouter } from "next/navigation";
import {
  Loader2,
  ArrowLeft,
  AlertTriangle,
  Plus,
  Trash2,
  Shield,
  ArrowRight,
} from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { CrisisScenario, CrisisLog as CrisisLogEntry } from "@grc/shared";
import { useDateFormat } from "@/lib/format-date";
import { useNow } from "@/hooks/use-now";
import { crisisSeverityImpact } from "@/lib/crisis-severity";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";

// Besides the shared `CrisisScenario`, the route returns the fields of the
// risk assessment (ERM bridge); the page used to read them from the untyped
// JSON or via a `Record<string, unknown>` cast.
type CrisisWithRisk = CrisisScenario & {
  likelihood?: number | null;
  treatmentStrategy?: string | null;
  ermRiskId?: string | null;
  ermSyncedAt?: string | null;
};

interface TeamMember {
  id: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  role: string;
  isPrimary: boolean;
  phoneNumber?: string;
}

const LOG_TYPE_ICONS: Record<string, string> = {
  decision: "D",
  communication: "C",
  action: "A",
  status_change: "S",
  observation: "O",
};

// ── Risk Assessment helpers (ERM Bridge) ──
// [OP-502] The impact level comes from `crisisSeverityImpact`, typed against
// the `crisis_severity` enum.

// [OP-496] Labels of the likelihood scale, the treatment strategies and the
// risk bands come from `bcms.crisis.riskPanel` in the catalogue.
const TREATMENT_OPTIONS = ["mitigate", "accept", "transfer", "avoid"];

function riskColor(score: number): string {
  if (score >= 20) return "bg-red-600 text-white";
  if (score >= 15) return "bg-red-500 text-white";
  if (score >= 9) return "bg-orange-500 text-white";
  if (score >= 4) return "bg-yellow-400 text-yellow-900";
  return "bg-green-400 text-green-900";
}

function riskBand(score: number): string {
  if (score >= 20) return "critical";
  if (score >= 15) return "very_high";
  if (score >= 9) return "high";
  if (score >= 4) return "medium";
  return "low";
}

export default function CrisisDetailPage() {
  return (
    <ModuleGate moduleKey="bcms">
      <ModuleTabNav />
      <CrisisDetailInner />
    </ModuleGate>
  );
}

function CrisisDetailInner() {
  const t = useTranslations("bcms");
  const { formatDateTime } = useDateFormat();
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;
  // [OP-245 · purity] `Date.now()` was in the duration calculation below; the
  // clock now comes from `useNow` (renewed once per minute), so that the
  // crisis duration keeps running even without a re-render.
  const now = useNow();

  const [activeTab, setActiveTab] = useState<"log" | "team">("log");

  // Log entry form
  const [showAddLog, setShowAddLog] = useState(false);
  const [logType, setLogType] = useState("action");
  const [logTitle, setLogTitle] = useState("");
  const [logDesc, setLogDesc] = useState("");
  const [addingLog, setAddingLog] = useState(false);

  // Actions
  const [activating, setActivating] = useState(false);
  const [resolving, setResolving] = useState(false);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). Three queries, one per
  // endpoint, so that each response counts on its own as before: a non-ok
  // response throws, react-query then keeps the last good state (just as
  // the old `if (res.ok)` branches left the previous state in place).
  const {
    data: crisis = null,
    isPending: crisisPending,
    refetch: refetchCrisis,
  } = useQuery<CrisisWithRisk | null>({
    queryKey: ["bcms", "crisis", id],
    queryFn: async () => {
      const res = await fetch(`/api/v1/bcms/crisis/${id}`);
      if (!res.ok) throw new Error(`crisis ${res.status}`);
      const j = await res.json();
      return (j.data ?? null) as CrisisWithRisk | null;
    },
  });
  const {
    data: logEntries = [],
    isPending: logPending,
    refetch: refetchLog,
  } = useQuery<CrisisLogEntry[]>({
    queryKey: ["bcms", "crisis", id, "log"],
    queryFn: async () => {
      const res = await fetch(`/api/v1/bcms/crisis/${id}/log?limit=100`);
      if (!res.ok) throw new Error(`crisis log ${res.status}`);
      const j = await res.json();
      return (j.data ?? []) as CrisisLogEntry[];
    },
  });
  const {
    data: team = [],
    isPending: teamPending,
    refetch: refetchTeam,
  } = useQuery<TeamMember[]>({
    queryKey: ["bcms", "crisis", id, "team"],
    queryFn: async () => {
      const res = await fetch(`/api/v1/bcms/crisis/${id}/team?limit=50`);
      if (!res.ok) throw new Error(`crisis team ${res.status}`);
      const j = await res.json();
      return (j.data ?? []) as TeamMember[];
    },
  });
  const loading = crisisPending || logPending || teamPending;

  const fetchData = useCallback(async () => {
    await Promise.all([refetchCrisis(), refetchLog(), refetchTeam()]);
  }, [refetchCrisis, refetchLog, refetchTeam]);

  // The risk assessment is a form whose SEED is the server state
  // (Wave 7b, `processes/[id]/ropa`): it lives in a component of its own
  // that is mounted with the loaded state. The key is incremented ONLY
  // after a successful save — a background fetch (log
  // entry, team change, activation) no longer snatches the selection
  // out from under the user's hands.
  const [seedVersion, setSeedVersion] = useState(0);
  const handleRiskSaved = useCallback(async () => {
    await fetchData();
    setSeedVersion((v) => v + 1);
  }, [fetchData]);

  const handleActivate = async () => {
    setActivating(true);
    try {
      const res = await fetch(`/api/v1/bcms/crisis/${id}/activate`, {
        method: "POST",
      });
      if (res.ok) void fetchData();
    } finally {
      setActivating(false);
    }
  };

  const handleResolve = async () => {
    setResolving(true);
    try {
      const res = await fetch(`/api/v1/bcms/crisis/${id}/resolve`, {
        method: "POST",
      });
      if (res.ok) void fetchData();
    } finally {
      setResolving(false);
    }
  };

  const handleAddLog = async () => {
    if (!logTitle.trim()) return;
    setAddingLog(true);
    try {
      const res = await fetch(`/api/v1/bcms/crisis/${id}/log`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entryType: logType,
          title: logTitle,
          description: logDesc || undefined,
        }),
      });
      if (res.ok) {
        setLogTitle("");
        setLogDesc("");
        setShowAddLog(false);
        void fetchData();
      }
    } finally {
      setAddingLog(false);
    }
  };

  const handleRemoveTeamMember = async (memberId: string) => {
    await fetch(`/api/v1/bcms/crisis/${id}/team/${memberId}`, {
      method: "DELETE",
    });
    void fetchData();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  if (!crisis) {
    return (
      <p className="text-center text-gray-400 py-12">{t("crisis.notFound")}</p>
    );
  }

  const isActive = crisis.status === "activated";
  const duration = crisis.activatedAt
    ? Math.round((now - new Date(crisis.activatedAt).getTime()) / 60000)
    : 0;
  const durationHours = Math.floor(duration / 60);
  const durationMins = duration % 60;

  return (
    <div className="space-y-6">
      {/* Active Crisis Header */}
      {isActive && (
        <div className="rounded-lg border-2 border-red-300 bg-red-50 p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-red-600" />
              <span className="font-bold text-red-800 text-lg">
                {crisis.name}
              </span>
              <Badge variant="outline" className="bg-red-100 text-red-900 ml-2">
                {enumLabel(t, "crisis.severities", crisis.severity)}
              </Badge>
            </div>
            <div className="text-right">
              <p className="text-sm text-red-700">
                {t("crisis.duration")}: {durationHours}h {durationMins}m
              </p>
              <p className="text-xs text-red-600">
                {t("crisis.activatedAt")}:{" "}
                {crisis.activatedAt ? formatDateTime(crisis.activatedAt) : "-"}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      {!isActive && (
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.push("/bcms/crisis")}
            className="text-gray-400 hover:text-gray-600"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="flex-1">
            <h1 className="text-xl font-bold text-gray-900">{crisis.name}</h1>
            <p className="text-sm text-gray-500">
              {t(`crisis.categories.${crisis.category}`)} |{" "}
              {enumLabel(t, "crisis.severities", crisis.severity)}
            </p>
          </div>
          <Badge
            variant="outline"
            className={
              crisis.status === "resolved"
                ? "bg-green-100 text-green-900"
                : "bg-gray-100 text-gray-600"
            }
          >
            {t(`crisis.status.${crisis.status}`)}
          </Badge>
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex gap-2">
        {crisis.status === "standby" && (
          <Button
            onClick={handleActivate}
            disabled={activating}
            className="bg-red-600 hover:bg-red-700"
          >
            {activating ? (
              <Loader2 size={14} className="animate-spin mr-1" />
            ) : (
              <AlertTriangle size={14} className="mr-1" />
            )}
            {t("crisis.activate")}
          </Button>
        )}
        {isActive && (
          <Button
            onClick={handleResolve}
            disabled={resolving}
            variant="outline"
            className="border-red-300 text-red-700 hover:bg-red-50"
          >
            {resolving ? (
              <Loader2 size={14} className="animate-spin mr-1" />
            ) : null}
            {t("crisis.resolve")}
          </Button>
        )}
        <button
          onClick={() => router.push("/bcms/crisis")}
          className="text-sm text-gray-500 hover:text-gray-700 ml-auto"
        >
          {t("common.back")}
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-gray-200">
        {(["log", "team"] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab
                ? "border-blue-500 text-blue-600"
                : "border-transparent text-gray-500 hover:text-gray-700"
            }`}
          >
            {tab === "log" ? t("crisis.log") : t("crisis.team")}
          </button>
        ))}
      </div>

      {/* ── Risikobewertung (ERM Bridge) ── */}
      <RiskAssessmentPanel
        key={`${crisis.id}:${seedVersion}`}
        crisis={crisis}
        onSaved={handleRiskSaved}
        onSynced={fetchData}
      />

      {/* Log Tab */}
      {activeTab === "log" && (
        <div className="space-y-4">
          {/* Add log entry */}
          {(isActive || crisis.status === "standby") && (
            <>
              {showAddLog ? (
                <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 space-y-3">
                  <div className="flex gap-3">
                    <select
                      value={logType}
                      onChange={(e) => setLogType(e.target.value)}
                      className="rounded-md border border-gray-300 px-3 py-2 text-sm"
                    >
                      {[
                        "action",
                        "decision",
                        "communication",
                        "status_change",
                        "observation",
                      ].map((type) => (
                        <option key={type} value={type}>
                          {t(`crisis.logEntry.${type}`)}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={logTitle}
                      onChange={(e) => setLogTitle(e.target.value)}
                      placeholder={t("common.name")}
                      className="flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <textarea
                    value={logDesc}
                    onChange={(e) => setLogDesc(e.target.value)}
                    placeholder={t("common.description")}
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                    rows={2}
                  />
                  <div className="flex gap-2">
                    <Button
                      onClick={handleAddLog}
                      disabled={addingLog}
                      size="sm"
                    >
                      {addingLog ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        t("crisis.addLogEntry")
                      )}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setShowAddLog(false)}
                    >
                      {t("common.cancel")}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button variant="outline" onClick={() => setShowAddLog(true)}>
                  <Plus size={14} className="mr-1" /> {t("crisis.addLogEntry")}
                </Button>
              )}
            </>
          )}

          {/* Timeline */}
          {logEntries.length === 0 ? (
            <p className="text-center text-gray-400 py-8">
              {t("common.noData")}
            </p>
          ) : (
            <div className="space-y-0">
              {logEntries.map((entry, idx) => (
                <div key={entry.id} className="flex gap-4 pb-4">
                  <div className="flex flex-col items-center">
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                        entry.entryType === "status_change"
                          ? "bg-red-100 text-red-900"
                          : entry.entryType === "decision"
                            ? "bg-purple-100 text-purple-900"
                            : entry.entryType === "communication"
                              ? "bg-blue-100 text-blue-900"
                              : "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {LOG_TYPE_ICONS[entry.entryType] ?? "?"}
                    </div>
                    {idx < logEntries.length - 1 && (
                      <div className="w-px flex-1 bg-gray-200 mt-1" />
                    )}
                  </div>
                  <div className="flex-1 pb-2">
                    <div className="flex items-baseline gap-2">
                      <span className="text-xs text-gray-400">
                        {formatDateTime(entry.timestamp, {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                      <Badge variant="outline" className="text-[10px]">
                        {t(`crisis.logEntry.${entry.entryType}`)}
                      </Badge>
                    </div>
                    <p className="text-sm font-medium text-gray-900 mt-1">
                      {entry.title}
                    </p>
                    {entry.description && (
                      <p className="text-sm text-gray-500 mt-1">
                        {entry.description}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Team Tab */}
      {activeTab === "team" && (
        <div className="space-y-4">
          {team.length === 0 ? (
            <p className="text-center text-gray-400 py-8">
              {t("common.noData")}
            </p>
          ) : (
            <div className="space-y-2">
              {team.map((member) => (
                <div
                  key={member.id}
                  className="flex items-center justify-between rounded-lg border border-gray-200 bg-white p-4"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center text-gray-600 font-medium text-sm">
                      {(member.userName || member.userEmail || "?")
                        .charAt(0)
                        .toUpperCase()}
                    </div>
                    <div>
                      <p className="text-sm font-medium text-gray-900">
                        {member.userName || member.userEmail || member.userId}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <Badge variant="outline" className="text-[10px]">
                          {t(`crisis.teamRoles.${member.role}`)}
                        </Badge>
                        {member.isPrimary && (
                          <Badge
                            variant="outline"
                            className="bg-green-50 text-green-700 text-[10px]"
                          >
                            {t("crisis.primaryMember")}
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {member.phoneNumber && (
                      <span className="text-xs text-gray-500">
                        {member.phoneNumber}
                      </span>
                    )}
                    <button
                      onClick={() => handleRemoveTeamMember(member.id)}
                      className="text-gray-400 hover:text-red-500"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// [OP-245 · Shape A] A form whose seed is the server state. The initial
// value is read from `crisis` on mount; until the next key
// change (see `seedVersion` in the parent) the state belongs to the user.
function RiskAssessmentPanel({
  crisis,
  onSaved,
  onSynced,
}: {
  crisis: CrisisWithRisk;
  onSaved: () => Promise<void>;
  onSynced: () => Promise<void>;
}) {
  // [ARCTOS-FULL-2026-08-31 / WP12 · S14-09] One id root per component
  // instance, so every <label htmlFor> below points at its own control
  // even when this component is rendered more than once on a page.
  const a11yId = useId();
  const { formatDateTime } = useDateFormat();
  const t = useTranslations("bcms");

  const [likelihood, setLikelihood] = useState<number>(
    () => crisis.likelihood ?? 0,
  );
  const [treatmentStrategy, setTreatmentStrategy] = useState<string>(
    () => crisis.treatmentStrategy ?? "",
  );
  const [savingRisk, setSavingRisk] = useState(false);
  const [syncingErm, setSyncingErm] = useState(false);

  const severityLevel = crisisSeverityImpact(crisis.severity);
  const riskScore = likelihood * severityLevel;

  const handleSaveRiskAssessment = async () => {
    if (!likelihood) return;
    setSavingRisk(true);
    try {
      const res = await fetch(`/api/v1/bcms/crisis/${crisis.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          likelihood,
          riskScore: likelihood * severityLevel,
          treatmentStrategy: treatmentStrategy || null,
        }),
      });
      if (res.ok) await onSaved();
    } finally {
      setSavingRisk(false);
    }
  };

  const handleErmSync = async () => {
    setSyncingErm(true);
    try {
      const res = await fetch("/api/v1/bcms/erm-sync", { method: "POST" });
      if (res.ok) void onSynced();
    } finally {
      setSyncingErm(false);
    }
  };

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-6 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-gray-900 flex items-center gap-2">
          <Shield size={16} className="text-blue-600" />
          {t("crisis.riskPanel.title")}
        </h2>
        {Boolean(crisis.ermRiskId) && (
          <Badge variant="outline" className="text-blue-600 border-blue-200">
            <ArrowRight size={10} className="mr-1" />{" "}
            {t("crisis.riskPanel.ermRegister")}
          </Badge>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Likelihood selector */}
        <div>
          <label
            htmlFor={`${a11yId}-likelihood`}
            className="block text-xs font-medium text-gray-500 mb-1"
          >
            {t("crisis.riskPanel.likelihood")}
          </label>
          <select
            id={`${a11yId}-likelihood`}
            value={likelihood}
            onChange={(e) => setLikelihood(Number(e.target.value))}
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
          >
            <option value={0}>{t("crisis.riskPanel.select")}</option>
            {[1, 2, 3, 4, 5].map((v) => (
              <option key={v} value={v}>
                {v} - {t(`crisis.riskPanel.likelihoodLevel.${v}`)}
              </option>
            ))}
          </select>
        </div>

        {/* Severity (read-only) */}
        <div>
          {/* [WP12 · S14-09] Read-only derived value, not a form control —
              a <label> here names nothing. */}
          <span className="block text-xs font-medium text-gray-500 mb-1">
            {t("crisis.riskPanel.severityFromScenario")}
          </span>
          <div className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
            {severityLevel} -{" "}
            {enumLabel(t, "crisis.severities", crisis.severity)}
          </div>
        </div>

        {/* Risk Score */}
        <div>
          {/* [WP12 · S14-09] Read-only derived value, not a form control —
              a <label> here names nothing. */}
          <span className="block text-xs font-medium text-gray-500 mb-1">
            {t("crisis.riskPanel.riskScore")}
          </span>
          {likelihood > 0 ? (
            <div
              className={`rounded-md px-3 py-2 text-sm font-bold text-center ${riskColor(riskScore)}`}
            >
              {riskScore} - {t(`crisis.riskPanel.band.${riskBand(riskScore)}`)}
            </div>
          ) : (
            <div className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-400 text-center">
              --
            </div>
          )}
        </div>

        {/* Treatment Strategy */}
        <div>
          <label
            htmlFor={`${a11yId}-treatment-strategy`}
            className="block text-xs font-medium text-gray-500 mb-1"
          >
            {t("crisis.riskPanel.treatment")}
          </label>
          <select
            id={`${a11yId}-treatment-strategy`}
            value={treatmentStrategy}
            onChange={(e) => setTreatmentStrategy(e.target.value)}
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
          >
            <option value="">{t("crisis.riskPanel.select")}</option>
            {TREATMENT_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {t(`crisis.riskPanel.treatmentOption.${opt}`)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-3 pt-2 border-t border-gray-100">
        <Button
          size="sm"
          onClick={handleSaveRiskAssessment}
          disabled={savingRisk || !likelihood}
        >
          {savingRisk ? (
            <Loader2 size={14} className="animate-spin mr-1" />
          ) : null}
          {t("crisis.riskPanel.save")}
        </Button>
        {likelihood > 0 && riskScore >= 12 && !crisis.ermRiskId && (
          <Button
            size="sm"
            variant="outline"
            className="border-blue-300 text-blue-700 hover:bg-blue-50"
            onClick={handleErmSync}
            disabled={syncingErm}
          >
            {syncingErm ? (
              <Loader2 size={14} className="animate-spin mr-1" />
            ) : (
              <ArrowRight size={14} className="mr-1" />
            )}
            {t("crisis.riskPanel.syncErm")}
          </Button>
        )}
        {Boolean(crisis.ermSyncedAt) && (
          <span className="text-xs text-gray-400 ml-auto">
            {t("crisis.riskPanel.synced", {
              date: formatDateTime(crisis.ermSyncedAt as string),
            })}
          </span>
        )}
      </div>
    </div>
  );
}
