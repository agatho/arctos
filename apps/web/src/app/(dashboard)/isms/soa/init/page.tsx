"use client";

// [OP-421] Texts were a German/English mix (the default locale is English);
// they come from `isms.soaInitPage` now.

// ISMS SoA initialisation + gate G2 check
// Sprint 1.2 of docs/assessment-plans/06-implementation-roadmap.md
//
// [OP-546] The gate blockers are shown translated by their `code`; the
// English `message` of the API is only the fallback for an unknown code.

import { useLocale, useTranslations } from "next-intl";
import { catalogName } from "@/lib/catalog-entry-text";
import { useCallback, useState, Suspense } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Loader2,
  CheckCircle,
  AlertCircle,
  ArrowLeft,
  Rocket,
  RefreshCw,
  Shield,
} from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse, apiErrorFromBody } from "@/lib/api-client";

interface AssessmentRun {
  id: string;
  name: string;
  status: string;
  framework: string | null;
}

interface GateCheckResponse {
  data: {
    assessmentRunId: string;
    stats: {
      totalCatalogEntries: number;
      entriesWithSoa: number;
      notApplicableWithoutJustification: number;
    };
    coverage: number;
    blockers: Array<{
      code: string;
      message: string;
      params?: Record<string, string | number>;
      gate: string;
      severity: "error" | "warning";
    }>;
    passed: boolean;
  };
}

interface InitResponse {
  data: {
    totalEntries: number;
    created: number;
    skipped: number;
    catalogs: Array<{
      id: string;
      name: string;
      nameDe?: string | null;
      source: string | null;
      version: string | null;
    }>;
    frameworkCoverage: Record<string, { total: number; withSoa: number }>;
  };
}

function gateCheckQueryKey(runId: string) {
  return ["isms", "assessments", runId, "soa-gate-check"] as const;
}

export default function SoaInitPage() {
  return (
    <ModuleGate moduleKey="isms">
      <Suspense fallback={<PageLoader />}>
        <SoaInitInner />
      </Suspense>
    </ModuleGate>
  );
}

function PageLoader() {
  return (
    <div className="flex items-center justify-center h-64">
      <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
    </div>
  );
}

function SoaInitInner() {
  const t = useTranslations("isms.soaInitPage");
  const locale = useLocale();
  const apiErrorMessage = useApiErrorMessage();
  const router = useRouter();
  const searchParams = useSearchParams();
  const assessmentIdParam = searchParams.get("assessmentId");

  const queryClient = useQueryClient();
  const [selectedRunId, setSelectedRunId] = useState<string | null>(
    assessmentIdParam,
  );
  const [initLoading, setInitLoading] = useState(false);
  const [initResult, setInitResult] = useState<InitResponse["data"] | null>(
    null,
  );
  // Errors from the actions (init, transition). The errors of the two
  // queries come from the query itself, see `error` further below.
  const [actionError, setActionError] = useState<string | null>(null);

  // [OP-245 · Shape A] Both fetches via `@tanstack/react-query` instead of
  // an effect plus mirrored loading, data and error state (pattern from
  // Wave 7b, `dashboard/page.tsx`). The gate check depends on the selected
  // run: it is part of the key, and without a selection the query fetches
  // nothing — this replaces the former `else setGateResult(null)` branch.
  const {
    data: runs = [],
    isPending: loadingRuns,
    error: runsError,
  } = useQuery<AssessmentRun[]>({
    queryKey: ["isms", "assessments", "list", { limit: 50 }],
    queryFn: async () => {
      const res = await fetch("/api/v1/isms/assessments?limit=50");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      return (body.data ?? []) as AssessmentRun[];
    },
  });

  const {
    data: gateData,
    isFetching: gateLoading,
    error: gateError,
  } = useQuery<GateCheckResponse["data"]>({
    queryKey: gateCheckQueryKey(selectedRunId ?? ""),
    enabled: selectedRunId !== null,
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/isms/assessments/${selectedRunId}/soa-gate-check`,
      );
      if (!res.ok) throw await apiErrorFromResponse(res);
      const body: GateCheckResponse = await res.json();
      return body.data;
    },
  });

  // As before: no run, no result — and none after an error either.
  const gateResult =
    selectedRunId !== null && !gateError ? (gateData ?? null) : null;

  const error =
    actionError ??
    (gateError instanceof Error ? gateError.message : null) ??
    (runsError instanceof Error ? runsError.message : null);

  // Invalidates exactly the run that is passed in — so the two call sites
  // (after init, reload button) stay unchanged. Like the old loading
  // function, it clears the action error.
  const loadGateStatus = useCallback(
    async (runId: string) => {
      setActionError(null);
      await queryClient.invalidateQueries({
        queryKey: gateCheckQueryKey(runId),
      });
    },
    [queryClient],
  );

  async function runInit() {
    if (!selectedRunId) return;
    setInitLoading(true);
    setActionError(null);
    setInitResult(null);
    try {
      const res = await fetch(
        `/api/v1/isms/assessments/${selectedRunId}/initialize-soa`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      if (!res.ok) throw await apiErrorFromResponse(res);
      const body: InitResponse = await res.json();
      setInitResult(body.data);
      // Reload the gate after the init
      await loadGateStatus(selectedRunId);
    } catch (e) {
      setActionError(apiErrorMessage(e, t("initFailed")));
    } finally {
      setInitLoading(false);
    }
  }

  async function triggerTransition() {
    if (!selectedRunId) return;
    try {
      const res = await fetch(
        `/api/v1/isms/assessments/${selectedRunId}/transition`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ targetStatus: "in_progress" }),
        },
      );
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        // [OP-506] The blockers are listed by the gate check above; the
        // server's sentences are not repeated here.
        setActionError(
          Array.isArray(body?.blockers) && body.blockers.length > 0
            ? t("transitionBlocked")
            : apiErrorMessage(
                apiErrorFromBody(res.status, body),
                t("transitionFailed"),
              ),
        );
        return;
      }
      router.push(`/isms/assessments/${selectedRunId}`);
    } catch (e) {
      setActionError(apiErrorMessage(e, t("transitionFailed")));
    }
  }

  const canInit = selectedRunId !== null;
  const canTransition = gateResult?.passed === true;

  return (
    <div className="max-w-4xl mx-auto p-6">
      <div className="mb-4">
        <Link
          href="/isms/assessments"
          className="text-sm text-blue-600 hover:text-blue-800 inline-flex items-center gap-1"
        >
          <ArrowLeft className="h-4 w-4" /> {t("back")}
        </Link>
      </div>

      <div className="mb-6">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Shield className="h-6 w-6 text-blue-600" />
          {t("title")}
        </h1>
        <p className="text-sm text-gray-600 mt-1">{t("subtitle")}</p>
      </div>

      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2">
          <AlertCircle className="h-4 w-4 text-red-600 mt-0.5" />
          <p className="text-sm text-red-800">{error}</p>
        </div>
      )}

      {/* Step 1: Run-Auswahl */}
      <div className="bg-white border border-gray-200 rounded-lg p-5 mb-4">
        <h2 className="font-semibold mb-3">{t("step1")}</h2>
        {loadingRuns ? (
          <div className="flex items-center gap-2 text-gray-500">
            <Loader2 className="h-4 w-4 animate-spin" /> {t("loading")}
          </div>
        ) : runs.length === 0 ? (
          <div className="text-sm text-gray-500">
            {t("noRuns")}{" "}
            <Link
              href="/isms/assessments/new"
              className="text-blue-600 underline"
            >
              {t("createFirstRun")}
            </Link>
          </div>
        ) : (
          <select
            value={selectedRunId ?? ""}
            onChange={(e) => setSelectedRunId(e.target.value || null)}
            className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
          >
            <option value="">{t("chooseRun")}</option>
            {runs.map((r) => (
              <option key={r.id} value={r.id}>
                {t("runOption", {
                  name: r.name,
                  status: r.status,
                  framework: r.framework ?? "–",
                })}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Step 2: Gate-Status */}
      {selectedRunId && (
        <div className="bg-white border border-gray-200 rounded-lg p-5 mb-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold">{t("step2")}</h2>
            <Button
              variant="outline"
              size="sm"
              onClick={() => selectedRunId && loadGateStatus(selectedRunId)}
              disabled={gateLoading}
            >
              {gateLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              {t("reload")}
            </Button>
          </div>

          {gateLoading ? (
            <div className="flex items-center gap-2 text-gray-500">
              <Loader2 className="h-4 w-4 animate-spin" /> {t("loadingGate")}
            </div>
          ) : gateResult ? (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-3">
                <StatCard
                  label={t("coverage")}
                  value={`${gateResult.coverage}%`}
                  variant={gateResult.coverage >= 80 ? "good" : "warning"}
                />
                <StatCard
                  label={t("catalogEntries")}
                  value={`${gateResult.stats.entriesWithSoa} / ${gateResult.stats.totalCatalogEntries}`}
                  variant="neutral"
                />
                <StatCard
                  label={t("naWithoutJustification")}
                  value={gateResult.stats.notApplicableWithoutJustification.toString()}
                  variant={
                    gateResult.stats.notApplicableWithoutJustification === 0
                      ? "good"
                      : "warning"
                  }
                />
              </div>

              <div
                className={`p-3 rounded-md border ${
                  gateResult.passed
                    ? "bg-green-50 border-green-200"
                    : "bg-yellow-50 border-yellow-200"
                }`}
              >
                {gateResult.passed ? (
                  <div className="flex items-center gap-2 text-green-800">
                    <CheckCircle className="h-5 w-5" />
                    <span className="font-medium">{t("gatePassed")}</span>
                  </div>
                ) : (
                  <div>
                    <div className="flex items-center gap-2 text-yellow-900 font-medium mb-2">
                      <AlertCircle className="h-5 w-5" />
                      {t("gateOpen")}
                    </div>
                    <ul className="text-sm text-yellow-900 list-disc list-inside space-y-1">
                      {gateResult.blockers
                        .filter((b) => b.severity === "error")
                        .map((b, i) => (
                          <li key={i}>
                            <Badge variant="outline" className="mr-1">
                              {b.code}
                            </Badge>
                            {t.has(`blockers.${b.code}`)
                              ? t(`blockers.${b.code}`, b.params ?? {})
                              : b.message}
                          </li>
                        ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Step 3: Init-Button */}
      {selectedRunId && (
        <div className="bg-white border border-gray-200 rounded-lg p-5 mb-4">
          <h2 className="font-semibold mb-3">{t("step3")}</h2>
          <p className="text-sm text-gray-600 mb-3">{t("step3Hint")}</p>
          <Button onClick={runInit} disabled={!canInit || initLoading}>
            {initLoading ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />{" "}
                {t("initialising")}
              </>
            ) : (
              <>
                <Rocket className="h-4 w-4 mr-2" /> {t("fill")}
              </>
            )}
          </Button>

          {initResult && (
            <div className="mt-4 p-3 bg-blue-50 border border-blue-200 rounded-md">
              <p className="text-sm font-medium text-blue-900">
                {t("initDone", {
                  created: initResult.created,
                  skipped: initResult.skipped,
                  total: initResult.totalEntries,
                })}
              </p>
              <div className="mt-2 text-xs text-blue-900">
                {t("catalogs", {
                  names: initResult.catalogs
                    .map((c) => catalogName(locale, c))
                    .join(", "),
                })}
              </div>
              <div className="mt-2 text-xs text-blue-900">
                <strong>{t("frameworkCoverage")}</strong>
                <ul className="list-disc list-inside mt-1">
                  {Object.entries(initResult.frameworkCoverage).map(
                    ([fw, stats]) => (
                      <li key={fw}>
                        {fw}: {stats.withSoa} / {stats.total}
                      </li>
                    ),
                  )}
                </ul>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Step 4: Transition */}
      {selectedRunId && canTransition && (
        <div className="bg-green-50 border border-green-300 rounded-lg p-5">
          <h2 className="font-semibold mb-2 text-green-900">{t("step4")}</h2>
          <p className="text-sm text-green-900 mb-3">{t("step4Hint")}</p>
          <Button
            onClick={triggerTransition}
            className="bg-green-600 hover:bg-green-700"
          >
            {t("start")}
          </Button>
        </div>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  variant,
}: {
  label: string;
  value: string;
  variant: "good" | "warning" | "neutral";
}) {
  const bgColor = {
    good: "bg-green-50 border-green-200",
    warning: "bg-yellow-50 border-yellow-200",
    neutral: "bg-gray-50 border-gray-200",
  }[variant];
  const textColor = {
    good: "text-green-900",
    warning: "text-yellow-900",
    neutral: "text-gray-900",
  }[variant];

  return (
    <div className={`p-3 border rounded-md ${bgColor}`}>
      <p className="text-xs text-gray-600">{label}</p>
      <p className={`text-lg font-bold ${textColor}`}>{value}</p>
    </div>
  );
}
