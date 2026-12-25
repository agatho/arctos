"use client";

// [OP-383] Deletion requests (GDPR Art. 5(1)(e), Art. 17) had a create
// route and no page, and nothing moved a request on. This page lists them
// with their status and runs the lifecycle through
// POST /dpms/deletion-requests/[id]/transition: submit, approve (not by the
// creator) or reject with a reason, start the deletion, verify it with
// method and evidence, close. An active retention exception (legal hold)
// blocks approval and the start of the deletion on the server.

import { useState } from "react";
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
import { enumLabel } from "@/lib/enum-label";

interface DeletionRequest {
  id: string;
  scheduleId: string;
  title: string;
  dataCategory: string;
  recordCountEstimate: number | null;
  status: string;
  rejectionReason: string | null;
  verificationMethod: string | null;
  evidenceDescription: string | null;
  createdAt: string;
}

const NEXT: Record<string, string[]> = {
  identified: ["pending_approval"],
  pending_approval: ["approved", "rejected"],
  approved: ["deletion_in_progress"],
  deletion_in_progress: ["verified"],
  verified: ["closed"],
};
const METHODS = [
  "spot_check",
  "system_confirmation",
  "automated_verification",
] as const;

export default function Page() {
  return (
    <ModuleGate moduleKey="dpms">
      <ModuleTabNav />
      <PageInner />
    </ModuleGate>
  );
}

function PageInner() {
  const t = useTranslations("dpmsAdvanced");
  const { formatDate, formatNumber } = useDateFormat();
  const [scheduleId, setScheduleId] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("");
  const [estimate, setEstimate] = useState("");
  const [pending, setPending] = useState<{ id: string; to: string } | null>(
    null,
  );
  const [reason, setReason] = useState("");
  const [method, setMethod] = useState<string>("spot_check");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const list = useQuery<DeletionRequest[]>({
    queryKey: ["dpms", "deletion-requests"],
    queryFn: async () => {
      const res = await fetch("/api/v1/dpms/deletion-requests?limit=100");
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()).data ?? []) as DeletionRequest[];
    },
  });
  const schedules = useQuery<
    Array<{ id: string; name: string; dataCategory: string }>
  >({
    queryKey: ["dpms", "schedules-for-deletion"],
    queryFn: async () => {
      const res = await fetch("/api/v1/dpms/retention-schedules?limit=100");
      if (!res.ok) return [];
      return (await res.json()).data ?? [];
    },
  });
  const scheduleName = (id: string) =>
    (schedules.data ?? []).find((s) => s.id === id)?.name ?? "—";

  async function send(url: string, body: unknown): Promise<boolean> {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setMessage(
          json.code === "retention_exception_active"
            ? t("deletion.legalHold")
            : json.code === "segregation_of_duties"
              ? t("deletion.fourEyes")
              : t("deletion.actionFailed"),
        );
        return false;
      }
      await list.refetch();
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function transition(id: string, to: string) {
    const extra =
      to === "rejected"
        ? { rejectionReason: reason.trim() }
        : to === "verified"
          ? { verificationMethod: method, evidenceDescription: reason.trim() }
          : {};
    if (
      await send(`/api/v1/dpms/deletion-requests/${id}/transition`, {
        to,
        ...extra,
      })
    ) {
      setPending(null);
      setReason("");
    }
  }

  if (list.isPending) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const rows = list.data ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("deletion.title")}</h1>
        <p className="mt-1 text-sm text-gray-500">{t("deletion.subtitle")}</p>
      </div>

      {list.isError && (
        <p role="alert" className="text-sm text-red-700">
          {t("deletion.loadFailed")}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm text-red-700">
          {message}
        </p>
      )}

      <Card>
        <CardContent className="pt-6">
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("deletion.empty")}
            </p>
          ) : (
            <ul className="divide-y">
              {rows.map((r) => {
                const needsText =
                  pending?.id === r.id &&
                  (pending.to === "rejected" || pending.to === "verified");
                return (
                  <li key={r.id} className="space-y-2 py-3 text-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="font-medium">{r.title}</div>
                        <div className="text-xs text-muted-foreground">
                          {scheduleName(r.scheduleId)} ·{" "}
                          {enumLabel(t, "retentionCategory", r.dataCategory)}
                          {r.recordCountEstimate !== null &&
                            ` · ${t("deletion.records", { count: formatNumber(r.recordCountEstimate) })}`}
                          {` · ${formatDate(r.createdAt)}`}
                        </div>
                        {r.rejectionReason && (
                          <div className="mt-1 text-xs">
                            {r.rejectionReason}
                          </div>
                        )}
                        {r.evidenceDescription && (
                          <div className="mt-1 text-xs">
                            {r.verificationMethod
                              ? `${t(`deletion.method.${r.verificationMethod}`)}: `
                              : ""}
                            {r.evidenceDescription}
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline">
                          {t(`deletion.status.${r.status}`)}
                        </Badge>
                        {!needsText &&
                          (NEXT[r.status] ?? []).map((to) => (
                            <Button
                              key={to}
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => {
                                if (to === "rejected" || to === "verified") {
                                  setPending({ id: r.id, to });
                                  setReason("");
                                } else {
                                  void transition(r.id, to);
                                }
                              }}
                            >
                              {t(`deletion.action.${to}`)}
                            </Button>
                          ))}
                      </div>
                    </div>
                    {needsText && (
                      <div className="space-y-2">
                        {pending.to === "verified" && (
                          <label className="flex flex-col gap-1">
                            {t("deletion.verificationMethod")}
                            <select
                              className="w-fit rounded border px-2 py-1.5"
                              value={method}
                              onChange={(e) => setMethod(e.target.value)}
                            >
                              {METHODS.map((m) => (
                                <option key={m} value={m}>
                                  {t(`deletion.method.${m}`)}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                        <label className="flex flex-col gap-1">
                          {pending.to === "rejected"
                            ? t("deletion.rejectionReason")
                            : t("deletion.evidence")}
                          <Textarea
                            rows={2}
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                          />
                        </label>
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            disabled={busy || reason.trim() === ""}
                            onClick={() => transition(r.id, pending.to)}
                          >
                            {t(`deletion.action.${pending.to}`)}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setPending(null)}
                          >
                            {t("deletion.cancel")}
                          </Button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {(schedules.data ?? []).length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t("deletion.create")}</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end"
              onSubmit={async (e) => {
                e.preventDefault();
                if (
                  await send("/api/v1/dpms/deletion-requests", {
                    scheduleId,
                    title: title.trim(),
                    dataCategory: category.trim(),
                    recordCountEstimate: estimate
                      ? Number(estimate)
                      : undefined,
                  })
                ) {
                  setTitle("");
                  setEstimate("");
                }
              }}
            >
              <label className="flex flex-col gap-1 text-sm">
                {t("deletion.schedule")}
                <select
                  className="rounded border px-2 py-1.5"
                  value={scheduleId}
                  onChange={(e) => {
                    setScheduleId(e.target.value);
                    const s = (schedules.data ?? []).find(
                      (x) => x.id === e.target.value,
                    );
                    if (s) setCategory(s.dataCategory.slice(0, 50));
                  }}
                  required
                >
                  <option value="">{t("deletion.chooseSchedule")}</option>
                  {(schedules.data ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("deletion.titleLabel")}
                <input
                  className="rounded border px-2 py-1.5"
                  maxLength={500}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("deletion.category")}
                <input
                  className="rounded border px-2 py-1.5"
                  maxLength={50}
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("deletion.estimate")}
                <input
                  type="number"
                  min={0}
                  className="rounded border px-2 py-1.5"
                  value={estimate}
                  onChange={(e) => setEstimate(e.target.value)}
                />
              </label>
              <div className="lg:col-span-4">
                <Button
                  type="submit"
                  size="sm"
                  disabled={
                    busy ||
                    scheduleId === "" ||
                    title.trim() === "" ||
                    category.trim() === ""
                  }
                >
                  {t("deletion.create")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
