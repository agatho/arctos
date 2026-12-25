"use client";

// [OP-520] Detail of one maturity assessment (GET
// /api/v1/maturity/assessments/:id): module, status, level, overall score,
// period, criteria scores, findings and recommendations. Admins, risk
// managers and auditors (the roles PATCH admits) can record the result
// (overall score and level) and move the assessment forward
// draft → in progress → completed → approved.

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ArrowLeft, Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { ErrorRetry } from "@/components/ui/error-retry";
import { maturityLevelValues } from "@grc/shared";
import { ApiRequestError, apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { useDateFormat } from "@/lib/format-date";
import { useHasOrgRole } from "@/hooks/use-has-org-role";

// [OP-520] PATCH /maturity/assessments/:id is
// `withAuth("admin", "risk_manager", "auditor")`.
const ASSESSMENT_EDIT_ROLES = ["admin", "risk_manager", "auditor"] as const;

/** The forward step from each status; approved is final. */
const NEXT_STATUS: Record<string, "in_progress" | "completed" | "approved"> = {
  draft: "in_progress",
  in_progress: "completed",
  completed: "approved",
};

interface CriterionScore {
  criterionId: string;
  criterionName: string;
  score: number;
  evidence?: string;
  notes?: string;
}

interface Finding {
  title: string;
  description: string;
  severity: string;
}

interface Recommendation {
  title: string;
  description: string;
  priority: string;
}

interface AssessmentDetail {
  id: string;
  moduleKey: string;
  status: string;
  level: string | null;
  overallScore: string | null;
  criteriaScores: CriterionScore[];
  findings: Finding[];
  recommendations: Recommendation[];
  periodStart: string | null;
  periodEnd: string | null;
  approvedAt: string | null;
  createdAt: string;
}

export default function MaturityAssessmentDetailPage() {
  return (
    <ModuleGate moduleKey="isms">
      <AssessmentDetailView />
    </ModuleGate>
  );
}

function AssessmentDetailView() {
  const t = useTranslations("benchmarking");
  const label = useEnumLabel();
  const apiErrorMessage = useApiErrorMessage();
  const { formatDate, formatNumber } = useDateFormat();
  const { id } = useParams<{ id: string }>();
  const canEdit = useHasOrgRole(ASSESSMENT_EDIT_ROLES);

  const [score, setScore] = useState<string | null>(null);
  const [level, setLevel] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data, error, isPending, refetch } = useQuery<AssessmentDetail>({
    queryKey: ["maturity", "assessments", id],
    queryFn: async () => {
      const res = await fetch(`/api/v1/maturity/assessments/${id}`);
      if (!res.ok) throw await apiErrorFromResponse(res);
      return (await res.json()).data as AssessmentDetail;
    },
  });

  if (isPending) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const back = (
    <Link
      href="/maturity/assessments"
      className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft size={14} /> {t("assessmentDetail.back")}
    </Link>
  );

  if (error) {
    const notFound = error instanceof ApiRequestError && error.status === 404;
    return (
      <div className="space-y-6">
        {back}
        {notFound ? (
          <p className="py-12 text-center text-muted-foreground">
            {t("assessmentDetail.notFound")}
          </p>
        ) : (
          <ErrorRetry
            className=""
            title={t("assessmentDetail.loadFailed")}
            message={apiErrorMessage(error, t("assessmentDetail.loadFailed"))}
            onRetry={() => void refetch()}
          />
        )}
      </div>
    );
  }

  const a = data;
  // The form shows the stored values until the user edits a field.
  const scoreValue = score ?? a.overallScore ?? "";
  const levelValue = level ?? a.level ?? "";
  const scoreNumber = scoreValue.trim() === "" ? null : Number(scoreValue);
  const scoreOk =
    scoreNumber === null ||
    (Number.isFinite(scoreNumber) && scoreNumber >= 0 && scoreNumber <= 5);
  const resultChanged = score !== null || level !== null;
  const nextStatus = NEXT_STATUS[a.status];

  const patch = async (body: Record<string, unknown>) => {
    setSaving(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/maturity/assessments/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setActionError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("assessmentDetail.saveFailed"),
          ),
        );
        return;
      }
      setScore(null);
      setLevel(null);
      await refetch();
    } finally {
      setSaving(false);
    }
  };

  const saveResult = () =>
    patch({
      ...(scoreNumber !== null ? { overallScore: scoreNumber } : {}),
      ...(levelValue ? { level: levelValue } : {}),
    });

  return (
    <div className="space-y-6">
      {back}

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold">
              {t("assessmentDetail.title", {
                module: enumLabel(t, "moduleKeys", a.moduleKey),
              })}
            </h1>
            <Badge variant="outline">
              {enumLabel(t, "assessmentStatus", a.status)}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("assessments.period")}:{" "}
            {a.periodStart || a.periodEnd
              ? `${formatDate(a.periodStart)} – ${formatDate(a.periodEnd)}`
              : "—"}
            {" · "}
            {t("assessments.createdAt")}: {formatDate(a.createdAt)}
            {a.approvedAt && (
              <>
                {" · "}
                {t("assessmentDetail.approvedAt")}: {formatDate(a.approvedAt)}
              </>
            )}
          </p>
        </div>
        {canEdit && nextStatus && (
          <Button
            disabled={saving}
            onClick={() => void patch({ status: nextStatus })}
          >
            {nextStatus === "in_progress"
              ? t("assessmentDetail.start")
              : nextStatus === "completed"
                ? t("assessmentDetail.complete")
                : t("assessmentDetail.approve")}
          </Button>
        )}
      </div>

      {actionError && (
        <p role="alert" className="text-sm text-red-700">
          {actionError}
        </p>
      )}

      <section className="rounded-lg border bg-white p-4">
        <h2 className="mb-3 text-base font-semibold">
          {t("assessmentDetail.result")}
        </h2>
        {canEdit ? (
          <form
            className="grid items-end gap-3 sm:grid-cols-[10rem_16rem_auto]"
            onSubmit={(e) => {
              e.preventDefault();
              if (scoreOk && resultChanged && !saving) void saveResult();
            }}
          >
            <label className="flex flex-col gap-1 text-sm">
              {t("assessments.score")}
              <Input
                type="number"
                min={0}
                max={5}
                step={0.1}
                value={scoreValue}
                onChange={(e) => setScore(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("assessments.level")}
              <select
                className="rounded-md border border-gray-300 px-2 py-1.5 text-sm"
                value={levelValue}
                onChange={(e) => setLevel(e.target.value)}
              >
                <option value="">{t("assessmentForm.choose")}</option>
                {maturityLevelValues.map((l) => (
                  <option key={l} value={l}>
                    {enumLabel(t, "levels", l)}
                  </option>
                ))}
              </select>
            </label>
            <Button
              type="submit"
              variant="outline"
              disabled={saving || !scoreOk || !resultChanged}
            >
              {t("assessmentDetail.saveResult")}
            </Button>
          </form>
        ) : (
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">
                {t("assessments.score")}
              </dt>
              <dd>
                {a.overallScore === null
                  ? "—"
                  : formatNumber(Number(a.overallScore), {
                      maximumFractionDigits: 2,
                    })}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">
                {t("assessments.level")}
              </dt>
              <dd>{enumLabel(t, "levels", a.level)}</dd>
            </div>
          </dl>
        )}
      </section>

      <section className="rounded-lg border bg-white p-4">
        <h2 className="mb-3 text-base font-semibold">
          {t("assessmentForm.criteria")} ({a.criteriaScores.length})
        </h2>
        {a.criteriaScores.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("assessmentDetail.noCriteria")}
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-gray-600">
              <tr>
                <th className="py-1 pr-4">{t("assessmentDetail.criterion")}</th>
                <th className="py-1 pr-4">{t("assessments.score")}</th>
                <th className="py-1">{t("assessmentDetail.notes")}</th>
              </tr>
            </thead>
            <tbody>
              {a.criteriaScores.map((c) => (
                <tr key={c.criterionId} className="border-t">
                  <td className="py-2 pr-4">{c.criterionName}</td>
                  <td className="py-2 pr-4">
                    {formatNumber(c.score, { maximumFractionDigits: 2 })}
                  </td>
                  <td className="py-2 text-muted-foreground">
                    {[c.evidence, c.notes].filter(Boolean).join(" · ") || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-lg border bg-white p-4">
          <h2 className="mb-3 text-base font-semibold">
            {t("assessmentDetail.findings")} ({a.findings.length})
          </h2>
          {a.findings.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("assessmentDetail.noFindings")}
            </p>
          ) : (
            <ul className="space-y-3">
              {a.findings.map((f, i) => (
                <li key={i} className="text-sm">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{f.title}</span>
                    <Badge variant="outline">
                      {label("severity", f.severity)}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground">{f.description}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="rounded-lg border bg-white p-4">
          <h2 className="mb-3 text-base font-semibold">
            {t("assessmentDetail.recommendations")} ({a.recommendations.length})
          </h2>
          {a.recommendations.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("assessmentDetail.noRecommendations")}
            </p>
          ) : (
            <ul className="space-y-3">
              {a.recommendations.map((r, i) => (
                <li key={i} className="text-sm">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{r.title}</span>
                    <Badge variant="outline">
                      {label("priority", r.priority)}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground">{r.description}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
