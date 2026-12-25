"use client";

// [OP-377] Was a placeholder: one card showing "--" after a fake 100 ms
// spinner. It now lists the exit plans of all vendors with transition
// approach, exit readiness and next review (overdue ones marked), and
// creates one; the readiness score is computed by the server.

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useDateFormat } from "@/lib/format-date";

interface ExitPlan {
  id: string;
  vendorId: string;
  vendorName: string;
  transitionApproach: string;
  status: string;
  terminationNoticeDays: number | null;
  estimatedTimelineMonths: number | null;
  exitReadinessScore: number | null;
  nextReviewDate: string | null;
  dataMigrationPlan: string | null;
}

const APPROACHES = [
  "in_house",
  "alternative_vendor",
  "hybrid",
  "decommission",
] as const;

function readinessStyle(score: number | null): string {
  if (score === null) return "";
  if (score >= 80) return "bg-green-100 text-green-800 border-green-200";
  if (score >= 50) return "bg-yellow-100 text-yellow-800 border-yellow-200";
  return "bg-red-100 text-red-800 border-red-200";
}

export default function Page() {
  return (
    <ModuleGate moduleKey="tprm">
      <ModuleTabNav />
      <PageInner />
    </ModuleGate>
  );
}

function PageInner() {
  const t = useTranslations("tprmAdvanced");
  const { formatDate } = useDateFormat();
  const today = new Date().toISOString().slice(0, 10);
  const [vendorId, setVendorId] = useState("");
  const [approach, setApproach] = useState<string>("alternative_vendor");
  const [noticeDays, setNoticeDays] = useState("");
  const [timeline, setTimeline] = useState("");
  const [migration, setMigration] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const plans = useQuery<ExitPlan[]>({
    queryKey: ["tprm", "exit-plans"],
    queryFn: async () => {
      const res = await fetch("/api/v1/tprm/exit-plans?limit=100");
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()).data ?? []) as ExitPlan[];
    },
  });
  const vendors = useQuery<Array<{ id: string; name: string }>>({
    queryKey: ["tprm", "vendors-for-exit"],
    queryFn: async () => {
      const res = await fetch("/api/v1/vendors?limit=100");
      if (!res.ok) return [];
      return (await res.json()).data ?? [];
    },
  });

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/tprm/exit-plans?vendorId=${vendorId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transitionApproach: approach,
          terminationNoticeDays: noticeDays ? Number(noticeDays) : undefined,
          estimatedTimelineMonths: timeline ? Number(timeline) : undefined,
          dataMigrationPlan: migration.trim() || undefined,
        }),
      });
      if (!res.ok) {
        setMessage(t("exitPlanning.createFailed"));
        return;
      }
      setVendorId("");
      setNoticeDays("");
      setTimeline("");
      setMigration("");
      await plans.refetch();
    } finally {
      setSaving(false);
    }
  }

  if (plans.isPending) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const rows = plans.data ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("exitPlanning.title")}</h1>
        <p className="mt-1 text-sm text-gray-500">
          {t("exitPlanning.subtitle")}
        </p>
      </div>

      {plans.isError && (
        <p role="alert" className="text-sm text-red-700">
          {t("exitPlanning.loadFailed")}
        </p>
      )}

      <Card>
        <CardContent className="pt-6">
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("exitPlanning.empty")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">
                      {t("exitPlanning.vendor")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("exitPlanning.approach")}
                    </th>
                    <th className="py-2 pr-4 text-right font-medium">
                      {t("exitPlanning.notice")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("exitPlanning.readinessScore")}
                    </th>
                    <th className="py-2 font-medium">
                      {t("exitPlanning.nextReview")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => {
                    const overdue =
                      p.nextReviewDate !== null && p.nextReviewDate < today;
                    return (
                      <tr key={p.id} className="border-b last:border-0">
                        <td className="py-2 pr-4">
                          <Link
                            href={`/tprm/vendors/${p.vendorId}`}
                            className="underline-offset-2 hover:underline"
                          >
                            {p.vendorName}
                          </Link>
                        </td>
                        <td className="py-2 pr-4">
                          {t(
                            `exitPlanning.transitionApproach.${p.transitionApproach}`,
                          )}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {p.terminationNoticeDays === null
                            ? "—"
                            : t("exitPlanning.days", {
                                days: p.terminationNoticeDays,
                              })}
                        </td>
                        <td className="py-2 pr-4">
                          {p.exitReadinessScore === null ? (
                            "—"
                          ) : (
                            <Badge
                              variant="outline"
                              className={readinessStyle(p.exitReadinessScore)}
                            >
                              {p.exitReadinessScore} %
                            </Badge>
                          )}
                        </td>
                        <td
                          className={`py-2 ${overdue ? "font-medium text-red-700" : ""}`}
                        >
                          {p.nextReviewDate
                            ? formatDate(p.nextReviewDate)
                            : "—"}
                          {overdue && ` · ${t("exitPlanning.overdue")}`}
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

      <Card>
        <CardHeader>
          <CardTitle>{t("exitPlanning.create")}</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={create} className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              {t("exitPlanning.vendor")}
              <select
                className="rounded border px-2 py-1.5"
                value={vendorId}
                onChange={(e) => setVendorId(e.target.value)}
                required
              >
                <option value="">{t("exitPlanning.chooseVendor")}</option>
                {(vendors.data ?? []).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("exitPlanning.approach")}
              <select
                className="rounded border px-2 py-1.5"
                value={approach}
                onChange={(e) => setApproach(e.target.value)}
              >
                {APPROACHES.map((a) => (
                  <option key={a} value={a}>
                    {t(`exitPlanning.transitionApproach.${a}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("exitPlanning.noticeDays")}
              <input
                type="number"
                min={0}
                max={730}
                className="rounded border px-2 py-1.5"
                value={noticeDays}
                onChange={(e) => setNoticeDays(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("exitPlanning.timelineMonths")}
              <input
                type="number"
                min={1}
                max={60}
                className="rounded border px-2 py-1.5"
                value={timeline}
                onChange={(e) => setTimeline(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm sm:col-span-2">
              {t("exitPlanning.dataMigration")}
              <Textarea
                rows={3}
                value={migration}
                onChange={(e) => setMigration(e.target.value)}
              />
            </label>
            <div className="flex items-center gap-3 sm:col-span-2">
              <Button type="submit" size="sm" disabled={saving || !vendorId}>
                {t("exitPlanning.create")}
              </Button>
              {message && (
                <span role="status" className="text-sm text-red-700">
                  {message}
                </span>
              )}
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
