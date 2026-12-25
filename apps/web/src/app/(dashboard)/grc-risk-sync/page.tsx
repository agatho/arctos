"use client";

// [OP-422] Texts were hard-coded (the default locale is English); they come from `grcUx.riskSyncPage` now.

import { useCallback, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  Loader2,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Info,
  FlaskConical,
  Play,
  SkipForward,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { enumLabel } from "@/lib/enum-label";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";

interface SyncDraft {
  title: string;
  description: string;
  riskCategory: string;
  riskSource: string;
  inherentLikelihood: number;
  inherentImpact: number;
  riskScoreInherent: number;
  catalogSource: string;
  catalogEntryId: string;
}

interface SkippedEntry {
  catalogEntryId: string;
  score: number;
}

interface SyncedRiskEntry {
  riskId: string;
  action: "created" | "updated";
  catalogSource: string;
  catalogEntryId: string;
  riskScoreInherent: number;
}

interface DryRunResponse {
  dryRun: true;
  totalCandidates: number;
  eligibleForSync: number;
  filteredByThreshold: number;
  drafts: SyncDraft[];
  skipped: SkippedEntry[];
}

interface LiveResponse {
  dryRun: false;
  totalCandidates: number;
  eligibleForSync: number;
  filteredByThreshold: number;
  createdCount: number;
  updatedCount: number;
  skipped: SkippedEntry[];
  syncedRisks: SyncedRiskEntry[];
}

type ApiResponse = DryRunResponse | LiveResponse;

function GrcRiskSyncPageContent() {
  const t = useTranslations("grcUx.riskSyncPage");
  const apiErrorMessage = useApiErrorMessage();
  const riskT = useTranslations("risk");
  const sourceLabel = (src: string) =>
    t.has(`sources.${src}`) ? t(`sources.${src}`) : src;
  const [minScore, setMinScore] = useState(6);
  const [preview, setPreview] = useState<DryRunResponse | null>(null);
  const [liveResult, setLiveResult] = useState<LiveResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const runSync = useCallback(
    async (dryRun: boolean) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/v1/cross/risk-sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ minScore, dryRun }),
        });
        if (!res.ok) throw await apiErrorFromResponse(res);
        const json = (await res.json()) as { data: ApiResponse };
        if (dryRun) {
          setPreview(json.data as DryRunResponse);
          setLiveResult(null);
        } else {
          setLiveResult(json.data as LiveResponse);
          setPreview(null);
        }
      } catch (e) {
        setError(apiErrorMessage(e, t("syncError")));
      } finally {
        setLoading(false);
        setConfirmOpen(false);
      }
    },
    [minScore, t, apiErrorMessage],
  );

  const scoreBadge = (score: number) => {
    const className =
      score >= 16
        ? "bg-red-100 text-red-800 border-red-300"
        : score >= 9
          ? "bg-orange-100 text-orange-800 border-orange-300"
          : score >= 6
            ? "bg-amber-100 text-amber-800 border-amber-300"
            : "bg-slate-100 text-slate-700 border-slate-300";
    return (
      <Badge variant="outline" className={`font-mono ${className}`}>
        {score}
      </Badge>
    );
  };

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
          <p className="text-muted-foreground mt-1">{t("subtitle")}</p>
        </div>
      </div>

      {/* Config */}
      <Card>
        <CardHeader>
          <CardTitle>{t("config.title")}</CardTitle>
          <CardDescription>{t("config.description")}</CardDescription>
        </CardHeader>
        <CardContent className="flex items-end gap-4">
          <div className="flex-1 max-w-xs">
            <Label htmlFor="min-score" className="text-xs">
              {t("config.minScoreLabel")}
            </Label>
            <Input
              id="min-score"
              type="number"
              min="1"
              max="25"
              value={minScore}
              onChange={(e) =>
                setMinScore(
                  Math.min(25, Math.max(1, parseInt(e.target.value) || 1)),
                )
              }
              className="h-9"
            />
          </div>
          <Button
            onClick={() => void runSync(true)}
            disabled={loading}
            variant="outline"
          >
            {loading && preview === null ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <FlaskConical className="h-4 w-4 mr-2" />
            )}
            {t("config.preview")}
          </Button>
          <Button
            onClick={() => setConfirmOpen(true)}
            disabled={loading || !preview || preview.eligibleForSync === 0}
          >
            <Play className="h-4 w-4 mr-2" />
            {t("config.run")}
          </Button>
        </CardContent>
      </Card>

      {/* Error */}
      {error && (
        <Card className="border-red-300 bg-red-50 dark:bg-red-950/20">
          <CardContent className="p-4 flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-medium text-red-800">{t("errorTitle")}</p>
              <p className="text-sm text-red-700 mt-1">{error}</p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Confirmation dialog */}
      {confirmOpen && preview && (
        <Card className="border-amber-300 bg-amber-50/50 dark:bg-amber-950/20">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
              {t("confirm.title")}
            </CardTitle>
            <CardDescription>
              {t.rich("confirm.description", {
                count: preview.eligibleForSync,
                strong: (chunks) => <strong>{chunks}</strong>,
              })}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex gap-2">
            <Button onClick={() => void runSync(false)} disabled={loading}>
              {loading ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4 mr-2" />
              )}
              {t("confirm.yes")}
            </Button>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              {t("confirm.cancel")}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Live result */}
      {liveResult && (
        <Card className="border-emerald-300 bg-emerald-50/30 dark:bg-emerald-950/10">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              {t("result.title")}
            </CardTitle>
            <CardDescription>
              {t("result.description", {
                created: liveResult.createdCount,
                updated: liveResult.updatedCount,
              })}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <p className="text-xs text-muted-foreground">
                {t("stats.totalCandidates")}
              </p>
              <p className="text-2xl font-bold">{liveResult.totalCandidates}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                {t("stats.created")}
              </p>
              <p className="text-2xl font-bold text-emerald-700">
                {liveResult.createdCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                {t("stats.updated")}
              </p>
              <p className="text-2xl font-bold text-sky-700">
                {liveResult.updatedCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                {t("stats.filtered")}
              </p>
              <p className="text-2xl font-bold text-muted-foreground">
                {liveResult.filteredByThreshold}
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Preview (dry run) */}
      {preview && (
        <>
          {/* Summary */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">
                  {t("stats.totalCandidates")}
                </p>
                <p className="text-2xl font-bold">{preview.totalCandidates}</p>
              </CardContent>
            </Card>
            <Card
              className={
                preview.eligibleForSync > 0 ? "border-emerald-300" : ""
              }
            >
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground flex items-center gap-1">
                  <ArrowRight className="h-3 w-3" />
                  {t("stats.eligible")}
                </p>
                <p className="text-2xl font-bold text-emerald-700">
                  {preview.eligibleForSync}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground flex items-center gap-1">
                  <SkipForward className="h-3 w-3" />
                  {t("stats.filtered")}
                </p>
                <p className="text-2xl font-bold text-muted-foreground">
                  {preview.filteredByThreshold}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">
                  {t("stats.minScore")}
                </p>
                <p className="text-2xl font-bold">{minScore}</p>
              </CardContent>
            </Card>
          </div>

          {/* Eligible drafts */}
          {preview.drafts.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>
                  {t("drafts.title", { count: preview.drafts.length })}
                </CardTitle>
                <CardDescription>{t("drafts.description")}</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-muted/30">
                        <th className="text-left p-3 font-medium text-xs uppercase">
                          {t("drafts.columns.score")}
                        </th>
                        <th className="text-left p-3 font-medium text-xs uppercase">
                          {t("drafts.columns.source")}
                        </th>
                        <th className="text-left p-3 font-medium text-xs uppercase">
                          {t("drafts.columns.title")}
                        </th>
                        <th className="text-left p-3 font-medium text-xs uppercase">
                          {t("drafts.columns.category")}
                        </th>
                        <th className="text-right p-3 font-medium text-xs uppercase">
                          {t("drafts.columns.likelihoodImpact")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.drafts.map((d) => (
                        <tr
                          key={d.catalogEntryId}
                          className="border-b hover:bg-muted/30"
                        >
                          <td className="p-3">
                            {scoreBadge(d.riskScoreInherent)}
                          </td>
                          <td className="p-3 text-xs text-muted-foreground">
                            {sourceLabel(d.catalogSource)}
                          </td>
                          <td className="p-3">{d.title}</td>
                          <td className="p-3 text-xs">
                            <Badge variant="outline">
                              {enumLabel(riskT, "category", d.riskCategory)}
                            </Badge>
                          </td>
                          <td className="p-3 text-right font-mono text-xs">
                            {d.inherentLikelihood} x {d.inherentImpact}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Skipped */}
          {preview.skipped.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Info className="h-4 w-4 text-muted-foreground" />
                  {t("skipped.title", { count: preview.skipped.length })}
                </CardTitle>
                <CardDescription>{t("skipped.description")}</CardDescription>
              </CardHeader>
              <CardContent className="max-h-64 overflow-y-auto">
                <ul className="space-y-1 text-xs">
                  {preview.skipped.map((s) => (
                    <li
                      key={s.catalogEntryId}
                      className="flex justify-between border-b py-1.5"
                    >
                      <span className="font-mono text-muted-foreground">
                        {s.catalogEntryId}
                      </span>
                      <span className="text-muted-foreground">
                        {t("skipped.reason", { score: s.score, minScore })}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          {preview.eligibleForSync === 0 && (
            <Card>
              <CardContent className="p-6 text-center text-muted-foreground">
                <Info className="h-8 w-8 mx-auto mb-2 opacity-50" />
                {t("noneEligible", { minScore })}
              </CardContent>
            </Card>
          )}
        </>
      )}

      {!preview && !liveResult && !error && (
        <Card>
          <CardContent className="p-8 text-center">
            <FlaskConical className="h-12 w-12 mx-auto text-muted-foreground mb-4 opacity-50" />
            <p className="text-muted-foreground">
              {t.rich("emptyHint", {
                strong: (chunks) => <strong>{chunks}</strong>,
              })}
            </p>
            <Link
              href="/grc-composite"
              className="text-xs text-primary hover:underline inline-block mt-4"
            >
              &larr; {t("backToComposite")}
            </Link>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function GrcRiskSyncPage() {
  return (
    <>
      <ModuleTabNav />
      <GrcRiskSyncPageContent />
    </>
  );
}
