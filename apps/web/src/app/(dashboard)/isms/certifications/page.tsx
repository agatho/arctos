"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { localizedText } from "@/lib/catalog-entry-text";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Loader2,
  RefreshCcw,
  Award,
  CheckCircle2,
  XCircle,
  ArrowRight,
} from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useDateFormat } from "@/lib/format-date";

interface ReadinessCheck {
  id: string;
  /** English label; the page shows `readinessChecks.<id>`. */
  labelEN: string;
  category: string;
  passed: boolean;
  details?: string;
  detailKey?: string;
  detailParams?: Record<string, string | number>;
}

interface ReadinessData {
  score: number;
  checks: ReadinessCheck[];
  passedCount: number;
  totalChecks: number;
}

interface TimelineData {
  openGaps: number;
  closedLastMonth: number;
  estimatedWeeks: number | null;
  estimatedDate: string | null;
}

interface PriorityItem {
  rank: number;
  catalogCode: string;
  catalogTitle: string;
  catalogTitleDe?: string | null;
  catalogTitleEn?: string | null;
  implementation: string;
  reason: string;
  estimatedEffort: "high" | "medium";
}

const CERTIFICATIONS = [
  { id: "iso27001", name: "ISO 27001", icon: "shield" },
  { id: "soc2", name: "SOC 2", icon: "award" },
  { id: "tisax", name: "TISAX", icon: "car" },
  { id: "c5", name: "BSI C5", icon: "cloud" },
  { id: "iso22301", name: "ISO 22301", icon: "refresh" },
  { id: "iso27701", name: "ISO 27701", icon: "lock" },
];

export default function CertificationsPage() {
  return (
    <ModuleGate moduleKey="isms">
      <ModuleTabNav />
      <CertificationsInner />
    </ModuleGate>
  );
}

function CertificationsInner() {
  const { formatDate } = useDateFormat();
  const t = useTranslations("certifications");
  const locale = useLocale();
  // [OP-456] The details arrived as English sentences. A known key is shown
  // in the reader's language; anything else keeps the sentence.
  const detailText = (check: ReadinessCheck): string => {
    const key = `readinessDetails.${check.detailKey ?? ""}`;
    if (!check.detailKey || !t.has(key)) return check.details ?? "";
    const params = { ...(check.detailParams ?? {}) };
    if (typeof params.date === "string") params.date = formatDate(params.date);
    return t(key, params);
  };
  const _router = useRouter();
  const [priorities, setPriorities] = useState<PriorityItem[]>([]);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). Both partial fetches were always loaded
  // together, hence one query with one result object.
  const {
    data,
    isPending: loading,
    isFetching,
    refetch,
  } = useQuery<{
    readiness: ReadinessData | null;
    timeline: TimelineData | null;
  }>({
    queryKey: ["isms", "certification", "readiness-and-timeline"],
    queryFn: async () => {
      const [readinessRes, timelineRes] = await Promise.all([
        fetch("/api/v1/isms/certification/readiness"),
        fetch("/api/v1/isms/certification/timeline"),
      ]);
      const readiness: ReadinessData | null = readinessRes.ok
        ? ((await readinessRes.json()).data ?? null)
        : null;
      const timeline: TimelineData | null = timelineRes.ok
        ? ((await timelineRes.json()).data ?? null)
        : null;
      return { readiness, timeline };
    },
  });
  const readiness = data?.readiness ?? null;
  const timeline = data?.timeline ?? null;

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const fetchPriorities = useCallback(async () => {
    const res = await fetch("/api/v1/isms/certification/ai-priority", {
      method: "POST",
    });
    if (res.ok) {
      const json = await res.json();
      setPriorities(json.data.priorities);
    }
  }, []);

  if (loading && !readiness) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  const score = readiness?.score ?? 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t("title")}</h1>
          <p className="text-sm text-gray-500 mt-1">{t("subtitle")}</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={fetchData}
          disabled={isFetching}
        >
          <RefreshCcw size={14} className={isFetching ? "animate-spin" : ""} />
        </Button>
      </div>

      {/* Readiness Score + Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Score Gauge */}
        <div className="rounded-lg border border-gray-200 bg-white p-6 flex flex-col items-center justify-center">
          <div className="relative w-32 h-32">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120">
              <circle
                cx="60"
                cy="60"
                r="52"
                fill="none"
                stroke="#e5e7eb"
                strokeWidth="12"
              />
              <circle
                cx="60"
                cy="60"
                r="52"
                fill="none"
                stroke={
                  score >= 75 ? "#22c55e" : score >= 50 ? "#eab308" : "#ef4444"
                }
                strokeWidth="12"
                strokeDasharray={`${(score / 100) * 327} 327`}
                strokeLinecap="round"
              />
            </svg>
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="text-3xl font-bold text-gray-900">{score}%</span>
            </div>
          </div>
          <p className="text-sm font-medium text-gray-600 mt-3">
            {t("readinessScore")}
          </p>
          <p className="text-xs text-gray-400 mt-1">
            {readiness?.passedCount}/{readiness?.totalChecks}{" "}
            {t("checksPassed")}
          </p>
        </div>

        {/* Timeline */}
        <div className="rounded-lg border border-gray-200 bg-white p-6">
          <h3 className="text-sm font-semibold text-gray-900 mb-3">
            {t("timelineTitle")}
          </h3>
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm text-gray-600">{t("openGaps")}</span>
              <span className="text-sm font-bold text-gray-900">
                {timeline?.openGaps ?? "-"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-gray-600">
                {t("closedLastMonth")}
              </span>
              <span className="text-sm font-bold text-gray-900">
                {timeline?.closedLastMonth ?? "-"}
              </span>
            </div>
            <div className="border-t pt-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-gray-700">
                  {t("estimatedWeeks")}
                </span>
                <span className="text-lg font-bold text-blue-600">
                  {timeline?.estimatedWeeks !== null &&
                  timeline?.estimatedWeeks !== undefined
                    ? `${timeline.estimatedWeeks} ${t("weeks")}`
                    : t("notEstimable")}
                </span>
              </div>
              {timeline?.estimatedDate && (
                <p className="text-xs text-gray-400 text-right mt-1">
                  ~ {formatDate(timeline.estimatedDate)}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* AI Priority */}
        <div className="rounded-lg border border-gray-200 bg-white p-6">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-gray-900">
              {t("aiPriority")}
            </h3>
            {priorities.length === 0 && (
              <Button variant="outline" size="sm" onClick={fetchPriorities}>
                {t("analyze")}
              </Button>
            )}
          </div>
          {priorities.length > 0 ? (
            <div className="space-y-3">
              {priorities.map((p) => (
                <div key={p.rank} className="flex items-start gap-2">
                  <div className="w-5 h-5 rounded-full bg-blue-100 text-blue-900 flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5">
                    {p.rank}
                  </div>
                  <div>
                    <p className="text-sm font-medium text-gray-900">
                      {p.catalogCode}:{" "}
                      {localizedText(
                        locale,
                        p.catalogTitleDe,
                        p.catalogTitleEn,
                      ) ?? p.catalogTitle}
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {/* [OP-506] Said by the page, from the status the
                          route sends; the route's German sentence is not shown. */}
                      {p.implementation === "not_implemented"
                        ? t("priorityReason.notImplemented")
                        : t("priorityReason.planned")}
                    </p>
                    <Badge variant="outline" className="text-[10px] mt-1">
                      {t(`priorityEffort.${p.estimatedEffort}`)}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-gray-400">
              {t("aiPriorityDescription")}
            </p>
          )}
        </div>
      </div>

      {/* Certification Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {CERTIFICATIONS.map((cert) => (
          <Link
            key={cert.id}
            href={`/isms/certifications/${cert.id}`}
            className="rounded-lg border border-gray-200 bg-white p-6 hover:shadow-md transition-shadow cursor-pointer transition-colors block"
          >
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <Award className="h-8 w-8 text-blue-600" />
                <div>
                  <h3 className="text-base font-semibold text-blue-700 hover:text-blue-900">
                    {cert.name}
                  </h3>
                  <Badge variant="outline" className="text-[10px] mt-1">
                    {t("notStarted")}
                  </Badge>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-gray-400" />
            </div>
            <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-500 rounded-full transition-all"
                style={{ width: cert.id === "iso27001" ? `${score}%` : "0%" }}
              />
            </div>
            <p className="text-xs text-gray-400 mt-2">
              {cert.id === "iso27001" ? `${score}%` : "0%"} {t("ready")}
            </p>
          </Link>
        ))}
      </div>

      {/* Readiness Checklist */}
      <div className="rounded-lg border border-gray-200 bg-white">
        <div className="p-4 border-b border-gray-100">
          <h2 className="text-base font-semibold text-gray-900">
            {t("checklist")}
          </h2>
          <p className="text-sm text-gray-500 mt-1">
            {t("checklistDescription")}
          </p>
        </div>
        <div className="divide-y divide-gray-100">
          {readiness?.checks.map((check) => (
            <div
              key={check.id}
              className="px-4 py-3 flex items-center justify-between"
            >
              <div className="flex items-center gap-3">
                {check.passed ? (
                  <CheckCircle2 className="h-5 w-5 text-green-600" />
                ) : (
                  <XCircle className="h-5 w-5 text-red-500" />
                )}
                <div>
                  <p className="text-sm font-medium text-gray-900">
                    {/* [OP-546] Catalogue label of the check id. */}
                    {t.has(`readinessChecks.${check.id}`)
                      ? t(`readinessChecks.${check.id}`)
                      : check.labelEN}
                  </p>
                  {check.details && (
                    <p className="text-xs text-gray-500 mt-0.5">
                      {detailText(check)}
                    </p>
                  )}
                </div>
              </div>
              <Badge
                variant="outline"
                className={`text-[10px] ${
                  check.passed
                    ? "bg-green-50 text-green-700 border-green-200"
                    : "bg-red-50 text-red-700 border-red-200"
                }`}
              >
                {check.passed ? t("passed") : t("failed")}
              </Badge>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
