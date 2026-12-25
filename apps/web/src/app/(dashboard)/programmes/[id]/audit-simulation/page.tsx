"use client";

// [OP-422] Texts were hard-coded (the default locale is English); they come from `auditAdvanced.auditSimulationPage` now.

import { use, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { enumLabel } from "@/lib/enum-label";
import Link from "next/link";
import { ModuleGate } from "@/components/module/module-gate";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Loader2,
  ArrowLeft,
  AlertTriangle,
  AlertCircle,
  Eye,
  Lightbulb,
  CheckCircle2,
  PlayCircle,
} from "lucide-react";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";

interface Finding {
  severity: "major" | "minor" | "observation" | "ofi";
  category: string;
  title: string;
  description: string;
  stepCode?: string;
  stepId?: string;
  recommendation: string;
}

interface AuditData {
  summary: {
    major: number;
    minor: number;
    observation: number;
    ofi: number;
    total: number;
    auditReadiness:
      "READY_FOR_STAGE_1" | "READY_AFTER_REMEDIATION" | "NOT_READY";
  };
  findings: Finding[];
  generatedAt: string;
}

const SEVERITY_ICONS = {
  major: AlertTriangle,
  minor: AlertCircle,
  observation: Eye,
  ofi: Lightbulb,
};
const SEVERITY_COLORS = {
  major: "text-red-700 bg-red-50 border-red-200",
  minor: "text-amber-700 bg-amber-50 border-amber-200",
  observation: "text-blue-700 bg-blue-50 border-blue-200",
  ofi: "text-purple-700 bg-purple-50 border-purple-200",
};

const READINESS_COLORS = {
  READY_FOR_STAGE_1: "bg-emerald-600",
  READY_AFTER_REMEDIATION: "bg-amber-500",
  NOT_READY: "bg-red-600",
};

const SEVERITIES = ["major", "minor", "observation", "ofi"];

export default function AuditSimulationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const t = useTranslations("auditAdvanced.auditSimulationPage");
  const apiErrorMessage = useApiErrorMessage();
  // [OP-497] The findings are worded on the server in this language.
  const locale = useLocale();
  const severityLabel = (v: string) =>
    SEVERITIES.includes(v) ? t(`severity.${v}`) : v;

  // [Wave 7a · OP-080] The loading function was in `useCallback` and in the
  // effect's dependencies.
  //
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading, error and data state (pattern from
  // Wave 7b, `catalogs/objects/page.tsx`). A non-ok response throws as
  // before; the error text comes from the query's error state. The
  // "Re-run simulation" button is a refetch, hence `isFetching`.
  const {
    data = null,
    isFetching: loading,
    error: queryError,
    refetch,
  } = useQuery<AuditData | null>({
    queryKey: ["programmes", "journeys", id, "synthetic-audit", locale],
    queryFn: async () => {
      const r = await fetch(
        `/api/v1/programmes/journeys/${id}/synthetic-audit?lang=${encodeURIComponent(locale)}`,
      );
      if (!r.ok) throw await apiErrorFromResponse(r);
      const j = await r.json();
      return (j.data ?? null) as AuditData | null;
    },
  });
  const error: string | null = queryError
    ? apiErrorMessage(queryError, t("loadError"))
    : null;

  const runAudit = useCallback(async () => {
    await refetch();
  }, [refetch]);

  return (
    <ModuleGate moduleKey="programme">
      <div className="space-y-6 p-6">
        <Link
          href={`/programmes/${id}`}
          className="inline-flex items-center gap-1 text-sm text-slate-500 hover:underline"
        >
          <ArrowLeft className="size-4" />
          {t("backToCockpit")}
        </Link>
        <header className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">{t("title")}</h1>
            <p className="mt-1 text-sm text-slate-500 max-w-3xl">
              {t("description")}
            </p>
          </div>
          <Button onClick={runAudit} disabled={loading}>
            {loading ? (
              <Loader2 className="mr-2 size-4 animate-spin" />
            ) : (
              <PlayCircle className="mr-2 size-4" />
            )}
            {t("rerun")}
          </Button>
        </header>

        {error && (
          <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            {t("loadError", { message: error })}
          </div>
        )}

        {data && (
          <>
            {/* Readiness Badge */}
            <Card>
              <CardContent className="flex items-center justify-between py-6">
                <div>
                  <div className="text-xs uppercase text-slate-500">
                    {t("readinessLabel")}
                  </div>
                  <div
                    className={`mt-1 inline-block rounded-full px-3 py-1 text-sm font-semibold text-white ${READINESS_COLORS[data.summary.auditReadiness]}`}
                  >
                    {t(`readiness.${data.summary.auditReadiness}`)}
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-6 text-center">
                  <div>
                    <div className="text-3xl font-semibold text-red-700">
                      {data.summary.major}
                    </div>
                    <div className="text-xs text-slate-500">
                      {t("summary.major")}
                    </div>
                  </div>
                  <div>
                    <div className="text-3xl font-semibold text-amber-700">
                      {data.summary.minor}
                    </div>
                    <div className="text-xs text-slate-500">
                      {t("summary.minor")}
                    </div>
                  </div>
                  <div>
                    <div className="text-3xl font-semibold text-blue-700">
                      {data.summary.observation}
                    </div>
                    <div className="text-xs text-slate-500">
                      {t("summary.observation")}
                    </div>
                  </div>
                  <div>
                    <div className="text-3xl font-semibold text-purple-700">
                      {data.summary.ofi}
                    </div>
                    <div className="text-xs text-slate-500">
                      {t("summary.ofi")}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {data.findings.length === 0 ? (
              <Card>
                <CardContent className="flex items-center gap-3 py-12">
                  <CheckCircle2 className="size-12 text-emerald-600" />
                  <div>
                    <div className="text-lg font-semibold">
                      {t("noFindings.title")}
                    </div>
                    <div className="text-sm text-slate-500">
                      {t("noFindings.description")}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <Card>
                <CardHeader>
                  <CardTitle>
                    {t("findingsTitle", { count: data.findings.length })}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {data.findings.map((f, i) => {
                    const Icon = SEVERITY_ICONS[f.severity];
                    return (
                      <div
                        key={i}
                        className={`rounded-md border p-4 ${SEVERITY_COLORS[f.severity]}`}
                      >
                        <div className="flex items-start gap-3">
                          <Icon className="mt-0.5 size-5 shrink-0" />
                          <div className="flex-1">
                            <div className="flex items-center gap-2">
                              <Badge
                                variant="outline"
                                className="text-xs uppercase"
                              >
                                {severityLabel(f.severity)}
                              </Badge>
                              <Badge variant="outline" className="text-xs">
                                {enumLabel(t, "category", f.category)}
                              </Badge>
                              {f.stepCode && (
                                <Badge
                                  variant="outline"
                                  className="font-mono text-xs"
                                >
                                  {f.stepCode}
                                </Badge>
                              )}
                            </div>
                            <h3 className="mt-1 font-semibold">{f.title}</h3>
                            <p className="mt-1 text-sm">{f.description}</p>
                            <p className="mt-2 text-sm">
                              <strong>{t("recommendation")}</strong>{" "}
                              {f.recommendation}
                            </p>
                            {f.stepId && (
                              <Link
                                href={`/programmes/${id}/steps/${f.stepId}`}
                                className="mt-2 inline-block text-xs underline"
                              >
                                {t("openStep")}
                              </Link>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            )}

            <p className="text-xs text-slate-500">
              {t("generatedAt", { date: data.generatedAt })}
            </p>
          </>
        )}
      </div>
    </ModuleGate>
  );
}
