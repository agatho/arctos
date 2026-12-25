"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useParams, useRouter } from "next/navigation";
import {
  Loader2,
  RefreshCcw,
  ArrowLeft,
  CheckCircle,
  Play,
  ListPlus,
} from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type {
  EsgMaterialityAssessment,
  EsgMaterialityTopic,
  EsgMaterialityVote,
} from "@grc/shared";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import {
  MaterialityIroPanel,
  type MaterialityIroItem,
} from "@/components/esg/materiality-iro-panel";
import {
  MaterialityEngagementPanel,
  type MaterialityEngagementItem,
} from "@/components/esg/materiality-engagement-panel";
import { MaterialityThresholdPanel } from "@/components/esg/materiality-threshold-panel";

// [OP-473] Aggregate returned next to the vote list by
// GET /api/v1/esg/materiality/topics/:id/votes.
interface VoteSummary {
  voteCount: number;
  avgImpactScore: number | null;
  avgFinancialScore: number | null;
}

// [OP-536] The stakeholder groups POST /esg/materiality/[year]/vote accepts
// (voterTypeValues in @grc/shared).
const VOTER_TYPES = [
  "internal",
  "customer",
  "supplier",
  "investor",
  "ngo",
  "regulator",
] as const;

// [OP-473] numeric columns arrive as strings ("5.00"); `toFixed` on the
// raw value threw as soon as a topic had a score.
function formatScore(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "-";
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(1) : "-";
}

export default function MaterialityYearPage() {
  return (
    <ModuleGate moduleKey="esg">
      <ModuleTabNav />
      <MaterialityYearInner />
    </ModuleGate>
  );
}

function MaterialityYearInner() {
  const t = useTranslations("esg");
  const params = useParams();
  const router = useRouter();
  const year = params.year as string;

  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);
  const [votes, setVotes] = useState<EsgMaterialityVote[]>([]);
  const [voteSummary, setVoteSummary] = useState<VoteSummary | null>(null);
  // [OP-536] The workflow of a year: start it, load the ESRS topics, collect
  // the votes, finalize. The routes existed; the page offered none of them.
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). The three fetches were always triggered
  // together and used together — one query, one object.
  const {
    data: pageData,
    isPending: loading,
    isFetching,
    refetch,
  } = useQuery<{
    assessment: EsgMaterialityAssessment | null;
    topics: EsgMaterialityTopic[];
    iroItems: MaterialityIroItem[];
    engagements: MaterialityEngagementItem[];
  }>({
    queryKey: ["esg", "materiality", year],
    queryFn: async () => {
      const [aRes, tRes] = await Promise.all([
        fetch(`/api/v1/esg/materiality/${year}`),
        fetch(`/api/v1/esg/materiality/${year}/topics`),
      ]);
      let assessment: EsgMaterialityAssessment | null = null;
      let topics: EsgMaterialityTopic[] = [];
      if (aRes.ok) {
        const json = await aRes.json();
        assessment = json.data;
      }
      if (tRes.ok) {
        const json = await tRes.json();
        topics = json.data ?? [];
      }

      // [OP-536] IROs and stakeholder engagements of the year.
      const [iroRes, engRes] = await Promise.all([
        fetch(`/api/v1/esg/materiality/${year}/iro`),
        fetch(`/api/v1/esg/materiality/${year}/engagements`),
      ]);
      const iroItems: MaterialityIroItem[] = iroRes.ok
        ? ((await iroRes.json()).data ?? [])
        : [];
      const engagements: MaterialityEngagementItem[] = engRes.ok
        ? ((await engRes.json()).data ?? [])
        : [];
      return { assessment, topics, iroItems, engagements };
    },
  });
  const assessment = pageData?.assessment ?? null;
  const topics = pageData?.topics ?? [];
  const iroItems = pageData?.iroItems ?? [];
  const engagements = pageData?.engagements ?? [];

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const fetchVotes = useCallback(async (topicId: string) => {
    setSelectedTopic(topicId);
    try {
      const res = await fetch(
        `/api/v1/esg/materiality/topics/${topicId}/votes`,
      );
      if (res.ok) {
        const json = (await res.json()) as {
          data?: EsgMaterialityVote[];
          summary?: VoteSummary;
        };
        setVotes(json.data ?? []);
        setVoteSummary(json.summary ?? null);
      } else {
        setVotes([]);
        setVoteSummary(null);
      }
    } catch {
      setVotes([]);
      setVoteSummary(null);
    }
  }, []);

  // Runs one workflow request; on failure the page says so instead of
  // staying silent.
  const runAction = async (
    request: () => Promise<Response>,
    onSuccess?: () => Promise<void>,
  ): Promise<boolean> => {
    setBusy(true);
    setActionError(null);
    try {
      const res = await request();
      if (!res.ok) {
        setActionError(t("materiality.actionFailed"));
        return false;
      }
      await fetchData();
      if (onSuccess) await onSuccess();
      return true;
    } catch {
      setActionError(t("materiality.actionFailed"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleStart = () =>
    runAction(() =>
      fetch(`/api/v1/esg/materiality/${year}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "in_progress" }),
      }),
    );

  const handleSeedTopics = () =>
    runAction(() =>
      fetch(`/api/v1/esg/materiality/${year}/topics`, { method: "POST" }),
    );

  const handleVote = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedTopic) return;
    const form = e.currentTarget;
    const data = new FormData(form);
    const voterName = String(data.get("voterName") ?? "").trim();
    const comment = String(data.get("comment") ?? "").trim();
    const topicId = selectedTopic;
    const ok = await runAction(
      () =>
        fetch(`/api/v1/esg/materiality/${year}/vote`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            topicId,
            voterType: String(data.get("voterType")),
            impactScore: Number(data.get("impactScore")),
            financialScore: Number(data.get("financialScore")),
            ...(voterName ? { voterName } : {}),
            ...(comment ? { comment } : {}),
          }),
        }),
      () => fetchVotes(topicId),
    );
    if (ok) form.reset();
  };

  const handleFinalize = async () => {
    if (!assessment) return;
    if (!confirm(t("materiality.finalizeConfirm"))) return;
    // [OP-469] The route exports PUT; POST answered 405.
    await runAction(() =>
      fetch(`/api/v1/esg/materiality/${year}/finalize`, { method: "PUT" }),
    );
  };

  if (loading && !assessment) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  if (!assessment) {
    return (
      <div className="space-y-4">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push("/esg/materiality")}
        >
          <ArrowLeft size={14} className="mr-1" /> {t("back")}
        </Button>
        <p className="text-center text-gray-400 py-12">{t("notFound")}</p>
      </div>
    );
  }

  // Compute matrix bounds
  const maxImpact = Math.max(10, ...topics.map((tp) => tp.impactScore ?? 0));
  const maxFinancial = Math.max(
    10,
    ...topics.map((tp) => tp.financialScore ?? 0),
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push("/esg/materiality")}
          >
            <ArrowLeft size={14} />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">
              {t("materiality.matrix")} {year}
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              {t("materiality.subtitle")}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchData}
            disabled={isFetching}
          >
            <RefreshCcw
              size={14}
              className={isFetching ? "animate-spin" : ""}
            />
          </Button>
          {assessment.status !== "completed" && topics.length === 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleSeedTopics}
              disabled={busy}
            >
              <ListPlus size={14} className="mr-1" />
              {t("materiality.seedTopics")}
            </Button>
          )}
          {assessment.status === "draft" && (
            <Button size="sm" onClick={handleStart} disabled={busy}>
              <Play size={14} className="mr-1" />
              {t("materiality.start")}
            </Button>
          )}
          {/* Finalize needs a running assessment with topics (server-side
              rule of PUT /finalize). */}
          {assessment.status === "in_progress" && topics.length > 0 && (
            <Button
              size="sm"
              onClick={handleFinalize}
              disabled={busy}
              className="bg-green-600 hover:bg-green-700"
            >
              <CheckCircle size={14} className="mr-1" />
              {t("materiality.finalize")}
            </Button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 text-sm text-gray-600">
        <span>{t("status")}:</span>
        <Badge variant="outline" className="text-[10px]">
          {t(`materiality.status.${assessment.status}`)}
        </Badge>
        {assessment.status === "draft" && (
          <span className="text-gray-500">{t("materiality.draftHint")}</span>
        )}
        {assessment.status === "in_progress" && (
          <span className="text-gray-500">
            {t("materiality.inProgressHint")}
          </span>
        )}
      </div>

      {actionError && (
        <p className="text-sm text-red-600" role="alert">
          {actionError}
        </p>
      )}

      {/* Materiality Matrix (Scatter Plot) */}
      <div className="rounded-lg border border-gray-200 bg-white p-6">
        <h2 className="text-base font-semibold text-gray-900 mb-4">
          {t("materiality.matrix")}
        </h2>
        <div className="relative w-full" style={{ paddingBottom: "60%" }}>
          <div className="absolute inset-0">
            {/* Axis labels */}
            <div className="absolute bottom-0 left-1/2 -translate-x-1/2 text-xs text-gray-500 -mb-5">
              {t("materiality.impactAxis")}
            </div>
            <div className="absolute left-0 top-1/2 -translate-y-1/2 -rotate-90 text-xs text-gray-500 -ml-5">
              {t("materiality.financialAxis")}
            </div>

            {/* Grid */}
            <svg
              className="w-full h-full"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
            >
              {/* Grid lines */}
              <line
                x1="0"
                y1="50"
                x2="100"
                y2="50"
                stroke="#e5e7eb"
                strokeWidth="0.3"
                strokeDasharray="2 2"
              />
              <line
                x1="50"
                y1="0"
                x2="50"
                y2="100"
                stroke="#e5e7eb"
                strokeWidth="0.3"
                strokeDasharray="2 2"
              />
              {/* Axes */}
              <line
                x1="0"
                y1="100"
                x2="100"
                y2="100"
                stroke="#9ca3af"
                strokeWidth="0.3"
              />
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="100"
                stroke="#9ca3af"
                strokeWidth="0.3"
              />

              {/* Topic bubbles */}
              {topics.map((tp) => {
                const x =
                  maxImpact > 0
                    ? ((tp.impactScore ?? 0) / maxImpact) * 95 + 2.5
                    : 50;
                const y =
                  maxFinancial > 0
                    ? 97.5 - ((tp.financialScore ?? 0) / maxFinancial) * 95
                    : 50;
                const r = Math.max(
                  1.5,
                  Math.min(4, (tp.stakeholderConsensus ?? 5) / 2.5),
                );
                const fill = tp.isMaterial ? "#22c55e" : "#9ca3af";
                return (
                  <circle
                    key={tp.id}
                    cx={x}
                    cy={y}
                    r={r}
                    fill={fill}
                    fillOpacity={0.7}
                    stroke={selectedTopic === tp.id ? "#2563eb" : "white"}
                    strokeWidth={selectedTopic === tp.id ? 0.8 : 0.3}
                    className="cursor-pointer hover:fill-opacity-100 transition-all"
                    onClick={() => fetchVotes(tp.id)}
                  >
                    <title>{`${tp.topicName} (${tp.esrsStandard})\n${t("materialityYear.tooltipImpact")}: ${tp.impactScore}\n${t("materialityYear.tooltipFinancial")}: ${tp.financialScore}`}</title>
                  </circle>
                );
              })}

              {/* Threshold line (diagonal from top-right quadrant) */}
              <line
                x1="50"
                y1="50"
                x2="100"
                y2="0"
                stroke="#ef4444"
                strokeWidth="0.3"
                strokeDasharray="1 1"
                opacity={0.5}
              />
            </svg>
          </div>
        </div>
      </div>

      {/* Topic List Table */}
      <div className="rounded-lg border border-gray-200 bg-white overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-200">
          <h2 className="text-base font-semibold text-gray-900">
            {t("materiality.topicList")}
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">
                  {t("materiality.esrsStandard")}
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">
                  {t("materiality.topicName")}
                </th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500">
                  {t("materiality.impactScore")}
                </th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500">
                  {t("materiality.financialScore")}
                </th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500">
                  {t("materiality.consensus")}
                </th>
                <th className="px-4 py-3 text-center text-xs font-medium text-gray-500">
                  {t("materiality.isMaterial")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {topics.map((tp) => (
                <tr
                  key={tp.id}
                  className={`hover:bg-gray-50 cursor-pointer ${selectedTopic === tp.id ? "bg-blue-50" : ""}`}
                  onClick={() => fetchVotes(tp.id)}
                >
                  <td className="px-4 py-3">
                    <Badge variant="outline" className="text-[10px]">
                      {tp.esrsStandard}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 font-medium text-gray-900">
                    {tp.topicName}
                  </td>
                  <td className="px-4 py-3 text-right text-gray-700">
                    {formatScore(tp.impactScore)}
                  </td>
                  <td className="px-4 py-3 text-right text-gray-700">
                    {formatScore(tp.financialScore)}
                  </td>
                  <td className="px-4 py-3 text-right text-gray-700">
                    {formatScore(tp.stakeholderConsensus)}
                  </td>
                  <td className="px-4 py-3 text-center">
                    {tp.isMaterial === true && (
                      <Badge className="bg-green-100 text-green-900 text-[10px]">
                        {t("materialityYear.yes")}
                      </Badge>
                    )}
                    {tp.isMaterial === false && (
                      <Badge className="bg-gray-100 text-gray-500 text-[10px]">
                        {t("materialityYear.no")}
                      </Badge>
                    )}
                    {tp.isMaterial == null && (
                      <span className="text-gray-400">-</span>
                    )}
                  </td>
                </tr>
              ))}
              {topics.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-gray-400"
                  >
                    {t("empty")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* [OP-356] The thresholds that decide which IROs are material */}
      <MaterialityThresholdPanel
        year={year}
        editable={assessment.status !== "completed"}
        onChanged={fetchData}
      />
      {/* [OP-536] IROs (with the ERM bridge) and stakeholder engagements */}
      <MaterialityIroPanel
        year={year}
        items={iroItems}
        editable={assessment.status !== "completed"}
        onChanged={fetchData}
      />
      <MaterialityEngagementPanel
        year={year}
        items={engagements}
        iros={iroItems}
        editable={assessment.status !== "completed"}
        onChanged={fetchData}
      />

      {/* Voting Panel */}
      {selectedTopic && (
        <div className="rounded-lg border border-gray-200 bg-white p-6">
          <h2 className="text-base font-semibold text-gray-900 mb-4">
            {t("materiality.voting")}
          </h2>
          {assessment.status === "in_progress" && (
            <form
              onSubmit={handleVote}
              className="grid gap-3 md:grid-cols-6 items-end mb-4"
            >
              <div className="space-y-1">
                <Label htmlFor="voterType">{t("materiality.voterType")}</Label>
                <select
                  id="voterType"
                  name="voterType"
                  defaultValue="internal"
                  className="h-9 w-full rounded-md border border-gray-300 bg-white px-2 text-sm"
                >
                  {VOTER_TYPES.map((vt) => (
                    <option key={vt} value={vt}>
                      {t(`materiality.voterTypes.${vt}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="voterName">{t("materiality.voterName")}</Label>
                <Input id="voterName" name="voterName" maxLength={200} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="impactScore">
                  {t("materiality.impactScore")}
                </Label>
                <Input
                  id="impactScore"
                  name="impactScore"
                  type="number"
                  min={0}
                  max={10}
                  step={0.5}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="financialScore">
                  {t("materiality.financialScore")}
                </Label>
                <Input
                  id="financialScore"
                  name="financialScore"
                  type="number"
                  min={0}
                  max={10}
                  step={0.5}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="comment">{t("notes")}</Label>
                <Input id="comment" name="comment" maxLength={2000} />
              </div>
              <Button type="submit" size="sm" disabled={busy}>
                {busy && <Loader2 size={14} className="mr-1 animate-spin" />}
                {t("materiality.submitVote")}
              </Button>
            </form>
          )}
          {votes.length === 0 ? (
            <p className="text-sm text-gray-400 py-4 text-center">
              {t("empty")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              {voteSummary && voteSummary.voteCount > 0 && (
                <p className="text-sm text-gray-700 mb-3">
                  {t("materiality.averageOfVotes", {
                    count: voteSummary.voteCount,
                  })}
                  {": "}
                  {t("materiality.impactScore")}{" "}
                  {voteSummary.avgImpactScore?.toFixed(2) ?? "-"}
                  {" · "}
                  {t("materiality.financialScore")}{" "}
                  {voteSummary.avgFinancialScore?.toFixed(2) ?? "-"}
                </p>
              )}
              <table className="w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">
                      {t("materiality.voterName")}
                    </th>
                    <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">
                      {t("materiality.voterType")}
                    </th>
                    <th className="px-4 py-2 text-right text-xs font-medium text-gray-500">
                      {t("materiality.impactScore")}
                    </th>
                    <th className="px-4 py-2 text-right text-xs font-medium text-gray-500">
                      {t("materiality.financialScore")}
                    </th>
                    <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">
                      {t("notes")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {votes.map((v) => (
                    <tr key={v.id}>
                      <td className="px-4 py-2 text-gray-900">
                        {v.voterName ?? "-"}
                      </td>
                      <td className="px-4 py-2">
                        <Badge variant="outline" className="text-[10px]">
                          {t(`materiality.voterTypes.${v.voterType}`)}
                        </Badge>
                      </td>
                      <td className="px-4 py-2 text-right text-gray-700">
                        {Number(v.impactScore).toFixed(1)}
                      </td>
                      <td className="px-4 py-2 text-right text-gray-700">
                        {Number(v.financialScore).toFixed(1)}
                      </td>
                      <td className="px-4 py-2 text-gray-500 text-xs">
                        {v.comment ?? "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
