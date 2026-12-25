"use client";

// [OP-381] Was a placeholder: one card showing "--" after a fake 100 ms
// spinner. It now lists the protection cases (protection against
// retaliation, HinSchG section 36) with status, monitoring frequency and the
// next review, overdue ones marked, and opens one for a case. The reporter
// reference is shown only to case handlers; the server leaves it out of the
// auditor's rows.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useDateFormat } from "@/lib/format-date";

interface ProtectionCase {
  id: string;
  caseNumber: string;
  reporterReference: string | null;
  protectionStartDate: string;
  protectionStatus: string;
  monitoringFrequency: string;
  nextReviewDate: string | null;
}

export default function Page() {
  return (
    <ModuleGate moduleKey="whistleblowing">
      <PageInner />
    </ModuleGate>
  );
}

function PageInner() {
  const t = useTranslations("whistleblowingAdvanced");
  const { formatDate } = useDateFormat();
  const today = new Date().toISOString().slice(0, 10);
  const [caseId, setCaseId] = useState("");
  const [startDate, setStartDate] = useState(today);
  const [frequency, setFrequency] = useState("monthly");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const list = useQuery<ProtectionCase[]>({
    queryKey: ["whistleblowing", "protection"],
    queryFn: async () => {
      const res = await fetch("/api/v1/whistleblowing/protection?limit=100");
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()).data ?? []) as ProtectionCase[];
    },
  });
  // Readable for case handlers only; for oversight roles the form stays hidden.
  const cases = useQuery<Array<{ id: string; caseNumber: string }>>({
    queryKey: ["whistleblowing", "cases-for-protection"],
    queryFn: async () => {
      const res = await fetch("/api/v1/whistleblowing/cases?limit=100");
      if (!res.ok) return [];
      return (await res.json()).data ?? [];
    },
  });

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/whistleblowing/protection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          caseId,
          protectionStartDate: startDate,
          monitoringFrequency: frequency,
          reporterReference: reference.trim() || undefined,
        }),
      });
      if (!res.ok) {
        setMessage(t("protection.createFailed"));
        return;
      }
      setCaseId("");
      setReference("");
      await list.refetch();
    } finally {
      setBusy(false);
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
        <h1 className="text-2xl font-bold">{t("protection.title")}</h1>
        <p className="mt-1 text-sm text-gray-500">{t("protection.subtitle")}</p>
      </div>

      {list.isError && (
        <p role="alert" className="text-sm text-red-700">
          {t("protection.loadFailed")}
        </p>
      )}

      <Card>
        <CardContent className="pt-6">
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("protection.empty")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">
                      {t("protection.caseNumber")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("protection.statusLabel")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("protection.since")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("protection.frequencyLabel")}
                    </th>
                    <th className="py-2 font-medium">
                      {t("protection.nextReview")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const overdue =
                      r.protectionStatus !== "concluded" &&
                      r.nextReviewDate !== null &&
                      r.nextReviewDate < today;
                    return (
                      <tr key={r.id} className="border-b last:border-0">
                        <td className="py-2 pr-4">
                          <div className="font-mono">{r.caseNumber}</div>
                          {r.reporterReference && (
                            <div className="text-xs text-muted-foreground">
                              {r.reporterReference}
                            </div>
                          )}
                        </td>
                        <td className="py-2 pr-4">
                          <Badge variant="outline">
                            {t(`protection.status.${r.protectionStatus}`)}
                          </Badge>
                        </td>
                        <td className="py-2 pr-4">
                          {formatDate(r.protectionStartDate)}
                        </td>
                        <td className="py-2 pr-4">
                          {t(`protection.frequency.${r.monitoringFrequency}`)}
                        </td>
                        <td
                          className={`py-2 ${overdue ? "font-medium text-red-700" : ""}`}
                        >
                          {r.nextReviewDate
                            ? formatDate(r.nextReviewDate)
                            : "—"}
                          {overdue && ` · ${t("protection.overdue")}`}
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

      {(cases.data ?? []).length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t("protection.open")}</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={create}
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end"
            >
              <label className="flex flex-col gap-1 text-sm">
                {t("protection.caseNumber")}
                <select
                  className="rounded border px-2 py-1.5"
                  value={caseId}
                  onChange={(e) => setCaseId(e.target.value)}
                  required
                >
                  <option value="">{t("protection.chooseCase")}</option>
                  {(cases.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.caseNumber}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("protection.since")}
                <input
                  type="date"
                  className="rounded border px-2 py-1.5"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("protection.frequencyLabel")}
                <select
                  className="rounded border px-2 py-1.5"
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value)}
                >
                  {["monthly", "quarterly"].map((f) => (
                    <option key={f} value={f}>
                      {t(`protection.frequency.${f}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("protection.reporterReference")}
                <input
                  className="rounded border px-2 py-1.5"
                  maxLength={200}
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                />
              </label>
              <div className="flex items-center gap-3 lg:col-span-4">
                <Button
                  type="submit"
                  size="sm"
                  disabled={busy || caseId === ""}
                >
                  {t("protection.open")}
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
      )}
    </div>
  );
}
