"use client";

// [OP-384] Was a placeholder: one card showing "--" after a fake 100 ms
// spinner, while the collection tables and their reminder job had no route.
// The page now starts a data collection campaign (metrics, assignee,
// reviewer), shows the campaigns with their progress, lets an assignee
// submit a value and a reviewer approve or reject it; an approved value
// becomes the metric's measurement for the period.

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useDateFormat } from "@/lib/format-date";

interface Campaign {
  id: string;
  title: string;
  reportingPeriodStart: string;
  reportingPeriodEnd: string;
  deadline: string;
  status: string;
  progress: {
    pending: number;
    submitted: number;
    approved: number;
    rejected: number;
  };
}

interface Assignment {
  id: string;
  campaignTitle: string;
  metricName: string;
  metricUnit: string;
  deadline: string;
  status: string;
  assigneeName: string | null;
  submittedValue: string | null;
  submittedUnit: string | null;
  submittedEvidence: string | null;
  rejectionReason: string | null;
  canSubmit: boolean;
  canReview: boolean;
}

const STATUS_STYLE: Record<string, string> = {
  pending: "bg-gray-100 text-gray-700 border-gray-200",
  submitted: "bg-blue-100 text-blue-800 border-blue-200",
  approved: "bg-green-100 text-green-800 border-green-200",
  rejected: "bg-red-100 text-red-800 border-red-200",
};

async function getData<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()).data as T;
}

export default function Page() {
  return (
    <ModuleGate moduleKey="esg">
      <ModuleTabNav />
      <PageInner />
    </ModuleGate>
  );
}

function PageInner() {
  const t = useTranslations("esgAdvanced");
  const { formatDate, formatNumber } = useDateFormat();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [evidence, setEvidence] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  // New campaign
  const [title, setTitle] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [deadline, setDeadline] = useState("");
  const [metricIds, setMetricIds] = useState<string[]>([]);
  const [assigneeId, setAssigneeId] = useState("");
  const [reviewerId, setReviewerId] = useState("");

  const campaigns = useQuery<Campaign[]>({
    queryKey: ["esg", "collection", "campaigns"],
    queryFn: () => getData("/api/v1/esg/collection/campaigns"),
  });
  const assignments = useQuery<Assignment[]>({
    queryKey: ["esg", "collection", "assignments"],
    queryFn: () => getData("/api/v1/esg/collection/assignments?mine=1"),
  });
  const metrics = useQuery<Array<{ id: string; name: string; unit: string }>>({
    queryKey: ["esg", "metrics-for-collection"],
    queryFn: () => getData("/api/v1/esg/metrics?limit=100"),
  });
  const users = useQuery<
    Array<{ id: string; name: string | null; email: string }>
  >({
    queryKey: ["users", "for-collection"],
    queryFn: () => getData("/api/v1/users?limit=100"),
  });

  async function post(url: string, body: unknown): Promise<boolean> {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setMessage(t("collection.actionFailed"));
        return false;
      }
      await queryClient.invalidateQueries({ queryKey: ["esg", "collection"] });
      return true;
    } finally {
      setBusy(false);
    }
  }

  if (campaigns.isPending) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const campaignList = campaigns.data ?? [];
  const mine = assignments.data ?? [];
  const toSubmit = mine.filter(
    (a) => a.canSubmit && (a.status === "pending" || a.status === "rejected"),
  );
  const toReview = mine.filter((a) => a.canReview && a.status === "submitted");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("collection.title")}</h1>
        <p className="mt-1 text-sm text-gray-500">{t("collection.subtitle")}</p>
      </div>

      {(campaigns.isError || assignments.isError) && (
        <p role="alert" className="text-sm text-red-700">
          {t("collection.loadFailed")}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm text-red-700">
          {message}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("collection.myAssignments")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {toSubmit.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("collection.nothingToSubmit")}
            </p>
          ) : (
            toSubmit.map((a) => (
              <div key={a.id} className="space-y-2 rounded border p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-medium">{a.metricName}</div>
                    <div className="text-xs text-muted-foreground">
                      {a.campaignTitle} ·{" "}
                      {t("collection.dueOn", { date: formatDate(a.deadline) })}
                    </div>
                  </div>
                  <Badge variant="outline" className={STATUS_STYLE[a.status]}>
                    {t(`collection.status.${a.status}`)}
                  </Badge>
                </div>
                {a.rejectionReason && (
                  <p className="text-xs text-red-700">{a.rejectionReason}</p>
                )}
                <div className="flex flex-wrap items-end gap-2">
                  <label className="flex flex-col gap-1">
                    {t("collection.value", { unit: a.metricUnit })}
                    <input
                      type="number"
                      step="any"
                      className="w-40 rounded border px-2 py-1.5"
                      value={values[a.id] ?? ""}
                      onChange={(e) =>
                        setValues((s) => ({ ...s, [a.id]: e.target.value }))
                      }
                    />
                  </label>
                  <label className="flex min-w-[14rem] flex-1 flex-col gap-1">
                    {t("collection.evidence")}
                    <input
                      className="rounded border px-2 py-1.5"
                      maxLength={5000}
                      value={evidence[a.id] ?? ""}
                      onChange={(e) =>
                        setEvidence((s) => ({ ...s, [a.id]: e.target.value }))
                      }
                    />
                  </label>
                  <Button
                    size="sm"
                    disabled={
                      busy ||
                      (values[a.id] ?? "").trim() === "" ||
                      Number.isNaN(Number(values[a.id]))
                    }
                    onClick={() =>
                      post(
                        `/api/v1/esg/collection/assignments/${a.id}/submit`,
                        {
                          value: Number(values[a.id]),
                          evidence: evidence[a.id]?.trim() || undefined,
                        },
                      )
                    }
                  >
                    {t("collection.submit")}
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {toReview.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t("collection.reviewQueue")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {toReview.map((a) => (
              <div key={a.id} className="space-y-2 rounded border p-3 text-sm">
                <div className="font-medium">
                  {a.metricName}: {formatNumber(Number(a.submittedValue))}{" "}
                  {a.submittedUnit}
                </div>
                <div className="text-xs text-muted-foreground">
                  {a.campaignTitle} · {a.assigneeName ?? "—"}
                  {a.submittedEvidence ? ` · ${a.submittedEvidence}` : ""}
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      post(
                        `/api/v1/esg/collection/assignments/${a.id}/review`,
                        {
                          decision: "approve",
                        },
                      )
                    }
                  >
                    {t("collection.approve")}
                  </Button>
                  <input
                    className="min-w-[14rem] flex-1 rounded border px-2 py-1.5"
                    aria-label={t("collection.rejectReason")}
                    placeholder={t("collection.rejectReason")}
                    value={reasons[a.id] ?? ""}
                    onChange={(e) =>
                      setReasons((s) => ({ ...s, [a.id]: e.target.value }))
                    }
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || !(reasons[a.id] ?? "").trim()}
                    onClick={() =>
                      post(
                        `/api/v1/esg/collection/assignments/${a.id}/review`,
                        {
                          decision: "reject",
                          reason: reasons[a.id]!.trim(),
                        },
                      )
                    }
                  >
                    {t("collection.reject")}
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("collection.progress")}</CardTitle>
        </CardHeader>
        <CardContent>
          {campaignList.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("collection.noCampaigns")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">
                      {t("collection.campaign")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("collection.period")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("collection.deadline")}
                    </th>
                    <th className="py-2 font-medium">
                      {t("collection.progressLabel")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {campaignList.map((c) => {
                    const total =
                      c.progress.pending +
                      c.progress.submitted +
                      c.progress.approved +
                      c.progress.rejected;
                    return (
                      <tr key={c.id} className="border-b last:border-0">
                        <td className="py-2 pr-4">{c.title}</td>
                        <td className="py-2 pr-4 text-xs">
                          {formatDate(c.reportingPeriodStart)} –{" "}
                          {formatDate(c.reportingPeriodEnd)}
                        </td>
                        <td className="py-2 pr-4">{formatDate(c.deadline)}</td>
                        <td className="py-2">
                          {t("collection.approvedOf", {
                            approved: c.progress.approved,
                            total,
                          })}
                          {c.progress.submitted > 0 &&
                            ` · ${t("collection.toReview", { count: c.progress.submitted })}`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {(metrics.data ?? []).length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t("collection.newCampaign")}</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
              onSubmit={async (e) => {
                e.preventDefault();
                if (
                  await post("/api/v1/esg/collection/campaigns", {
                    title: title.trim(),
                    reportingPeriodStart: start,
                    reportingPeriodEnd: end,
                    deadline,
                    assignments: metricIds.map((metricId) => ({
                      metricId,
                      assigneeId,
                      reviewerId: reviewerId || undefined,
                    })),
                  })
                ) {
                  setTitle("");
                  setMetricIds([]);
                }
              }}
            >
              <label className="flex flex-col gap-1 text-sm lg:col-span-4">
                {t("collection.campaignTitle")}
                <input
                  className="rounded border px-2 py-1.5"
                  maxLength={500}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </label>
              {(
                [
                  ["periodStart", start, setStart],
                  ["periodEnd", end, setEnd],
                  ["deadline", deadline, setDeadline],
                ] as const
              ).map(([key, value, set]) => (
                <label key={key} className="flex flex-col gap-1 text-sm">
                  {t(`collection.${key}`)}
                  <input
                    type="date"
                    className="rounded border px-2 py-1.5"
                    value={value}
                    onChange={(e) => set(e.target.value)}
                    required
                  />
                </label>
              ))}
              <label className="flex flex-col gap-1 text-sm lg:col-span-2">
                {t("collection.metrics")}
                <select
                  multiple
                  className="min-h-24 rounded border px-2 py-1.5"
                  value={metricIds}
                  onChange={(e) =>
                    setMetricIds(
                      Array.from(e.target.selectedOptions).map((o) => o.value),
                    )
                  }
                >
                  {(metrics.data ?? []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.unit})
                    </option>
                  ))}
                </select>
              </label>
              {(
                [
                  ["assignee", assigneeId, setAssigneeId],
                  ["reviewer", reviewerId, setReviewerId],
                ] as const
              ).map(([key, value, set]) => (
                <label key={key} className="flex flex-col gap-1 text-sm">
                  {t(`collection.${key}`)}
                  <select
                    className="rounded border px-2 py-1.5"
                    value={value}
                    onChange={(e) => set(e.target.value)}
                    required={key === "assignee"}
                  >
                    <option value="">{t("collection.choosePerson")}</option>
                    {(users.data ?? []).map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name ?? u.email}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <div className="lg:col-span-4">
                <Button
                  type="submit"
                  size="sm"
                  disabled={
                    busy ||
                    title.trim() === "" ||
                    !start ||
                    !end ||
                    !deadline ||
                    metricIds.length === 0 ||
                    assigneeId === "" ||
                    assigneeId === reviewerId
                  }
                >
                  {t("collection.start")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
