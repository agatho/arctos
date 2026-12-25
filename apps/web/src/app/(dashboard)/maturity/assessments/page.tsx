"use client";

// [OP-520] The maturity overview linked "New assessment" and every module
// card to /maturity/assessments (the cards with `?moduleKey=...`), which had
// no page. This lists GET /api/v1/maturity/assessments, filtered by the
// `moduleKey` and `status` query parameters (kept in the URL), each row
// linking to the assessment's detail page. Admins, risk managers and
// auditors can start an assessment; `?new=1` opens that dialog directly.

import { Suspense, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Loader2, Plus, RefreshCcw } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ErrorRetry } from "@/components/ui/error-retry";
import { AssessmentCreateDialog } from "@/components/maturity/assessment-create-dialog";
import {
  maturityAssessmentStatusValues,
  maturityModuleKeyValues,
} from "@grc/shared";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel } from "@/lib/enum-label";
import { useDateFormat } from "@/lib/format-date";
import { useHasOrgRole } from "@/hooks/use-has-org-role";

// [OP-520] POST /maturity/assessments is
// `withAuth("admin", "risk_manager", "auditor")`.
const ASSESSMENT_CREATE_ROLES = ["admin", "risk_manager", "auditor"] as const;

const PAGE_SIZE = 50;

interface Assessment {
  id: string;
  moduleKey: string;
  status: string;
  level: string | null;
  overallScore: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  createdAt: string;
}

interface AssessmentPage {
  data: Assessment[];
  pagination: { page: number; total: number; totalPages: number };
}

const statusVariant: Record<
  string,
  "default" | "secondary" | "destructive" | "outline"
> = {
  draft: "outline",
  in_progress: "secondary",
  completed: "default",
  approved: "default",
};

/** A query value that is one of `allowed`, else "" (no filter). */
function pick(value: string | null, allowed: readonly string[]): string {
  return value && allowed.includes(value) ? value : "";
}

export default function MaturityAssessmentsPage() {
  return (
    <ModuleGate moduleKey="isms">
      <Suspense fallback={null}>
        <AssessmentList />
      </Suspense>
    </ModuleGate>
  );
}

function AssessmentList() {
  const t = useTranslations("benchmarking");
  const apiErrorMessage = useApiErrorMessage();
  const { formatDate, formatNumber } = useDateFormat();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const canCreate = useHasOrgRole(ASSESSMENT_CREATE_ROLES);

  // An unknown value would make the route answer 400; it is ignored instead.
  const moduleKey = pick(
    searchParams.get("moduleKey"),
    maturityModuleKeyValues,
  );
  const status = pick(
    searchParams.get("status"),
    maturityAssessmentStatusValues,
  );
  const wantsNew = searchParams.get("new") === "1";
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);

  const replaceQuery = (next: URLSearchParams) => {
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname);
  };

  // `?new=1` (the overview's "New assessment") opens the dialog for a role
  // that may create; closing it drops the parameter from the URL.
  const dialogOpen = createOpen || (wantsNew && canCreate);
  const onDialogOpenChange = (next: boolean) => {
    setCreateOpen(next);
    if (!next && wantsNew) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("new");
      replaceQuery(params);
    }
  };

  const setFilter = (key: "moduleKey" | "status", value: string) => {
    const next = new URLSearchParams(searchParams.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    setPage(1);
    replaceQuery(next);
  };

  const { data, error, isPending, isFetching, refetch } =
    useQuery<AssessmentPage>({
      queryKey: ["maturity", "assessments", { moduleKey, status, page }],
      queryFn: async () => {
        const params = new URLSearchParams({
          page: String(page),
          limit: String(PAGE_SIZE),
        });
        if (moduleKey) params.set("moduleKey", moduleKey);
        if (status) params.set("status", status);
        const res = await fetch(`/api/v1/maturity/assessments?${params}`);
        if (!res.ok) throw await apiErrorFromResponse(res);
        return (await res.json()) as AssessmentPage;
      },
    });

  const items = data?.data ?? [];
  const totalPages = data?.pagination.totalPages ?? 1;

  return (
    <div className="space-y-6">
      <Link
        href="/maturity/overview"
        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft size={14} /> {t("backToOverview")}
      </Link>

      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">{t("assessments.title")}</h1>
          <p className="text-muted-foreground">
            {t("assessments.description")}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            disabled={isFetching}
            aria-label={t("assessments.refresh")}
          >
            <RefreshCcw
              size={14}
              className={isFetching ? "animate-spin" : ""}
            />
          </Button>
          {canCreate && (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus size={14} className="mr-1" />
              {t("assessments.create")}
            </Button>
          )}
        </div>
      </div>

      {canCreate && (
        <AssessmentCreateDialog
          key={moduleKey}
          open={dialogOpen}
          onOpenChange={onDialogOpenChange}
          defaultModuleKey={moduleKey}
          onCreated={async () => {
            await refetch();
          }}
        />
      )}

      <div className="flex flex-wrap gap-3">
        <select
          className="rounded-md border border-gray-300 px-2 py-1.5 text-sm"
          value={moduleKey}
          aria-label={t("assessments.moduleFilter")}
          onChange={(e) => setFilter("moduleKey", e.target.value)}
        >
          <option value="">{t("assessments.allModules")}</option>
          {maturityModuleKeyValues.map((m) => (
            <option key={m} value={m}>
              {enumLabel(t, "moduleKeys", m)}
            </option>
          ))}
        </select>
        <select
          className="rounded-md border border-gray-300 px-2 py-1.5 text-sm"
          value={status}
          aria-label={t("assessments.statusFilter")}
          onChange={(e) => setFilter("status", e.target.value)}
        >
          <option value="">{t("assessments.allStatuses")}</option>
          {maturityAssessmentStatusValues.map((s) => (
            <option key={s} value={s}>
              {enumLabel(t, "assessmentStatus", s)}
            </option>
          ))}
        </select>
      </div>

      {error ? (
        <ErrorRetry
          className=""
          title={t("assessments.loadFailed")}
          message={apiErrorMessage(error, t("assessments.loadFailed"))}
          onRetry={() => void refetch()}
        />
      ) : isPending ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : items.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">
          {t("assessments.empty")}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-white">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs text-gray-600">
              <tr>
                <th className="px-4 py-2">{t("assessments.module")}</th>
                <th className="px-4 py-2">{t("assessments.status")}</th>
                <th className="px-4 py-2">{t("assessments.level")}</th>
                <th className="px-4 py-2">{t("assessments.score")}</th>
                <th className="px-4 py-2">{t("assessments.period")}</th>
                <th className="px-4 py-2">{t("assessments.createdAt")}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((a) => (
                <tr key={a.id} className="border-t hover:bg-gray-50">
                  <td className="px-4 py-2 font-medium">
                    <Link
                      className="hover:underline"
                      href={`/maturity/assessments/${a.id}`}
                    >
                      {enumLabel(t, "moduleKeys", a.moduleKey)}
                    </Link>
                  </td>
                  <td className="px-4 py-2">
                    <Badge variant={statusVariant[a.status] ?? "outline"}>
                      {enumLabel(t, "assessmentStatus", a.status)}
                    </Badge>
                  </td>
                  <td className="px-4 py-2">
                    {enumLabel(t, "levels", a.level)}
                  </td>
                  <td className="px-4 py-2">
                    {a.overallScore === null
                      ? "—"
                      : formatNumber(Number(a.overallScore), {
                          maximumFractionDigits: 2,
                        })}
                  </td>
                  <td className="px-4 py-2">
                    {a.periodStart || a.periodEnd
                      ? `${formatDate(a.periodStart)} – ${formatDate(a.periodEnd)}`
                      : "—"}
                  </td>
                  <td className="px-4 py-2">{formatDate(a.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!error && totalPages > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1 || isFetching}
            onClick={() => setPage((p) => p - 1)}
          >
            {t("pagination.previous")}
          </Button>
          <span className="text-muted-foreground">
            {t("pagination.pageOf", { page, totalPages })}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= totalPages || isFetching}
            onClick={() => setPage((p) => p + 1)}
          >
            {t("pagination.next")}
          </Button>
        </div>
      )}
    </div>
  );
}
