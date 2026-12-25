"use client";

// [OP-374] Was a placeholder: one card showing "--" after a fake 100 ms
// spinner. A QA review could be assigned through the API and never assessed.
// The page now assigns an independent reviewer to an audit, lists the
// reviews with their progress and score, and lets the assigned reviewer
// assess the IIA checklist and complete the review.

import { useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useDateFormat } from "@/lib/format-date";

interface ReviewRow {
  id: string;
  auditId: string;
  auditTitle: string;
  reviewerId: string;
  reviewerName: string;
  status: string;
  overallScore: number | null;
  rating: string | null;
  assignedAt: string;
  completedAt: string | null;
  assessed: number;
  total: number;
}

interface ChecklistItem {
  id: string;
  section: string;
  itemNumber: number;
  itemText: string;
  compliance: string | null;
  weight: number;
  reviewerComment: string | null;
}

interface ReviewDetail {
  id: string;
  reviewerId: string;
  status: string;
  observations: string | null;
  checklistItems: ChecklistItem[];
}

const SECTIONS = [
  "planning",
  "fieldwork",
  "reporting",
  "communication",
  "documentation",
];
const COMPLIANCE = [
  "compliant",
  "partially_compliant",
  "non_compliant",
  "not_applicable",
];
const RATING_STYLE: Record<string, string> = {
  green: "bg-green-100 text-green-800 border-green-200",
  yellow: "bg-yellow-100 text-yellow-800 border-yellow-200",
  red: "bg-red-100 text-red-800 border-red-200",
};

async function getData<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(String(res.status));
  const json = await res.json();
  return json.data as T;
}

export default function Page() {
  return (
    <ModuleGate moduleKey="audit">
      <ModuleTabNav />
      <PageInner />
    </ModuleGate>
  );
}

function PageInner() {
  const t = useTranslations("auditAdvanced");
  const { formatDate } = useDateFormat();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [auditId, setAuditId] = useState("");
  const [reviewerId, setReviewerId] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reviews = useQuery<ReviewRow[]>({
    queryKey: ["audit", "qa-reviews"],
    queryFn: () => getData<ReviewRow[]>("/api/v1/audit-mgmt/qa-review"),
  });
  const audits = useQuery<Array<{ id: string; title: string }>>({
    queryKey: ["audit", "audits-for-qa"],
    queryFn: () => getData("/api/v1/audit-mgmt/audits?limit=100"),
  });
  const users = useQuery<
    Array<{ id: string; name: string | null; email: string }>
  >({
    queryKey: ["users", "for-qa"],
    queryFn: () => getData("/api/v1/users?limit=100"),
  });

  const reviewed = new Set((reviews.data ?? []).map((r) => r.auditId));
  const openAudits = (audits.data ?? []).filter((a) => !reviewed.has(a.id));
  const selectedRow = (reviews.data ?? []).find((r) => r.id === selected);

  async function assign(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(
        `/api/v1/audit-mgmt/qa-review?auditId=${auditId}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reviewerId }),
        },
      );
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setMessage(
          json.code === "qa_reviewer_not_independent"
            ? t("qaReview.independenceError")
            : t("qaReview.actionFailed"),
        );
        return;
      }
      setAuditId("");
      setReviewerId("");
      await queryClient.invalidateQueries({ queryKey: ["audit"] });
    } finally {
      setBusy(false);
    }
  }

  if (reviews.isPending) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const rows = reviews.data ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("qaReview.title")}</h1>
        <p className="mt-1 text-sm text-gray-500">{t("qaReview.subtitle")}</p>
      </div>

      {reviews.isError && (
        <p role="alert" className="text-sm text-red-700">
          {t("qaReview.loadFailed")}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("qaReview.assignReviewer")}</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={assign}
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:items-end"
          >
            <label className="flex flex-col gap-1 text-sm">
              {t("qaReview.audit")}
              <select
                className="rounded border px-2 py-1.5"
                value={auditId}
                onChange={(e) => setAuditId(e.target.value)}
                required
              >
                <option value="">{t("qaReview.chooseAudit")}</option>
                {openAudits.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("qaReview.reviewer")}
              <select
                className="rounded border px-2 py-1.5"
                value={reviewerId}
                onChange={(e) => setReviewerId(e.target.value)}
                required
              >
                <option value="">{t("qaReview.chooseReviewer")}</option>
                {(users.data ?? []).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name ?? u.email}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <Button
                type="submit"
                size="sm"
                disabled={busy || auditId === "" || reviewerId === ""}
              >
                {t("qaReview.assign")}
              </Button>
            </div>
          </form>
          {message && (
            <p role="status" className="mt-3 text-sm text-red-700">
              {message}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("qaReview.dashboard")}</CardTitle>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("qaReview.empty")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">
                      {t("qaReview.audit")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("qaReview.reviewer")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("qaReview.statusLabel")}
                    </th>
                    <th className="py-2 pr-4 text-right font-medium">
                      {t("qaReview.progress")}
                    </th>
                    <th className="py-2 font-medium">{t("qaReview.score")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr
                      key={r.id}
                      className={`border-b last:border-0 ${selected === r.id ? "bg-muted/50" : ""}`}
                    >
                      <td className="py-2 pr-4">
                        <button
                          type="button"
                          className="text-left underline-offset-2 hover:underline"
                          onClick={() => setSelected(r.id)}
                        >
                          {r.auditTitle}
                        </button>
                        <div className="text-xs text-muted-foreground">
                          {t("qaReview.assignedAt", {
                            date: formatDate(r.assignedAt),
                          })}
                        </div>
                      </td>
                      <td className="py-2 pr-4">{r.reviewerName}</td>
                      <td className="py-2 pr-4">
                        {t(`qaReview.status.${r.status}`)}
                      </td>
                      <td className="py-2 pr-4 text-right tabular-nums">
                        {r.assessed}/{r.total}
                      </td>
                      <td className="py-2">
                        {r.rating ? (
                          <Badge
                            variant="outline"
                            className={RATING_STYLE[r.rating] ?? ""}
                          >
                            {r.overallScore} ·{" "}
                            {t(`qaReview.rating.${r.rating}`)}
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            —
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {selectedRow && (
        <ReviewChecklist
          key={selectedRow.id}
          row={selectedRow}
          onChanged={() =>
            queryClient.invalidateQueries({ queryKey: ["audit"] })
          }
        />
      )}
    </div>
  );
}

function ReviewChecklist({
  row,
  onChanged,
}: {
  row: ReviewRow;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations("auditAdvanced");
  const { data: session } = useSession();
  const [edits, setEdits] = useState<
    Record<string, { compliance?: string; reviewerComment?: string }>
  >({});
  const [observations, setObservations] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const detail = useQuery<ReviewDetail>({
    queryKey: ["audit", "qa-review", row.auditId],
    queryFn: () =>
      getData<ReviewDetail>(
        `/api/v1/audit-mgmt/qa-review?auditId=${row.auditId}`,
      ),
  });

  const items = useMemo(
    () =>
      [...(detail.data?.checklistItems ?? [])].sort(
        (a, b) =>
          SECTIONS.indexOf(a.section) - SECTIONS.indexOf(b.section) ||
          a.itemNumber - b.itemNumber,
      ),
    [detail.data],
  );

  if (detail.isPending) {
    return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />;
  }
  if (!detail.data) {
    return (
      <p role="alert" className="text-sm text-red-700">
        {t("qaReview.loadFailed")}
      </p>
    );
  }

  const review = detail.data;
  const editable =
    review.status !== "completed" && session?.user?.id === review.reviewerId;
  const value = (i: ChecklistItem) => ({
    compliance: edits[i.id]?.compliance ?? i.compliance ?? "",
    reviewerComment: edits[i.id]?.reviewerComment ?? i.reviewerComment ?? "",
  });
  const dirty = Object.keys(edits).filter((id) => {
    const item = items.find((i) => i.id === id);
    return item && value(item).compliance !== "";
  });
  const allAssessed = items.every((i) => value(i).compliance !== "");

  async function request(url: string, method: string, body: unknown) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setMessage(t("qaReview.actionFailed"));
        return false;
      }
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function save(): Promise<boolean> {
    if (dirty.length === 0) return true;
    const ok = await request(
      `/api/v1/audit-mgmt/qa-review/${review.id}/checklist`,
      "PATCH",
      {
        items: dirty.map((id) => {
          const item = items.find((i) => i.id === id)!;
          const v = value(item);
          return {
            id,
            compliance: v.compliance,
            reviewerComment: v.reviewerComment || undefined,
          };
        }),
      },
    );
    if (ok) {
      setEdits({});
      await detail.refetch();
      await onChanged();
    }
    return ok;
  }

  async function complete() {
    if (!(await save())) return;
    const ok = await request(
      `/api/v1/audit-mgmt/qa-review/${review.id}/complete`,
      "POST",
      { observations: observations ?? review.observations ?? undefined },
    );
    if (ok) {
      await detail.refetch();
      await onChanged();
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {t("qaReview.checklist")}: {row.auditTitle}
        </CardTitle>
        {!editable && review.status !== "completed" && (
          <p className="text-sm text-muted-foreground">
            {t("qaReview.onlyReviewer", { name: row.reviewerName })}
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-6">
        {SECTIONS.map((section) => (
          <div key={section} className="space-y-2">
            <h3 className="text-sm font-semibold">
              {t(`qaReview.sections.${section}`)}
            </h3>
            <ul className="divide-y rounded border">
              {items
                .filter((i) => i.section === section)
                .map((i) => {
                  const v = value(i);
                  return (
                    <li
                      key={i.id}
                      className="grid gap-2 p-2 text-sm md:grid-cols-[1fr_12rem]"
                    >
                      <div>
                        <div>{i.itemText}</div>
                        <div className="text-xs text-muted-foreground">
                          {t("qaReview.weight", { weight: i.weight })}
                        </div>
                        {editable ? (
                          <Textarea
                            className="mt-1"
                            rows={1}
                            aria-label={t("qaReview.comment")}
                            placeholder={t("qaReview.comment")}
                            value={v.reviewerComment}
                            onChange={(e) =>
                              setEdits((s) => ({
                                ...s,
                                [i.id]: {
                                  ...s[i.id],
                                  reviewerComment: e.target.value,
                                },
                              }))
                            }
                          />
                        ) : (
                          i.reviewerComment && (
                            <div className="mt-1 text-xs">
                              {i.reviewerComment}
                            </div>
                          )
                        )}
                      </div>
                      {editable ? (
                        <select
                          className="h-fit rounded border px-2 py-1.5"
                          aria-label={t("qaReview.complianceLabel")}
                          value={v.compliance}
                          onChange={(e) =>
                            setEdits((s) => ({
                              ...s,
                              [i.id]: {
                                ...s[i.id],
                                compliance: e.target.value,
                              },
                            }))
                          }
                        >
                          <option value="">{t("qaReview.notAssessed")}</option>
                          {COMPLIANCE.map((c) => (
                            <option key={c} value={c}>
                              {t(`qaReview.compliance.${c}`)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-xs">
                          {i.compliance
                            ? t(`qaReview.compliance.${i.compliance}`)
                            : t("qaReview.notAssessed")}
                        </span>
                      )}
                    </li>
                  );
                })}
            </ul>
          </div>
        ))}

        {editable && (
          <div className="space-y-3">
            <label className="flex flex-col gap-1 text-sm">
              {t("qaReview.observations")}
              <Textarea
                rows={3}
                value={observations ?? review.observations ?? ""}
                onChange={(e) => setObservations(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                size="sm"
                variant="outline"
                disabled={busy || dirty.length === 0}
                onClick={save}
              >
                {t("qaReview.save")}
              </Button>
              <Button
                size="sm"
                disabled={busy || !allAssessed}
                onClick={complete}
              >
                {t("qaReview.complete")}
              </Button>
              {!allAssessed && (
                <span className="text-xs text-muted-foreground">
                  {t("qaReview.assessAllFirst")}
                </span>
              )}
            </div>
          </div>
        )}
        {!editable && review.observations && (
          <p className="text-sm">{review.observations}</p>
        )}
        {message && (
          <p role="status" className="text-sm text-red-700">
            {message}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
