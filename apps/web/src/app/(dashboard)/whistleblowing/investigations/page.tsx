"use client";

// [OP-381] Was a placeholder: one card showing "--" after a fake 100 ms
// spinner. It now lists the investigations with case number, phase and
// priority, moves one to its next phase (the server enforces the phase
// sequence), and opens an investigation for a case. Auditors see the list
// for oversight; opening and advancing is for the whistleblowing officer
// and the ombudsperson, and the server refuses it to anyone else.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useDateFormat } from "@/lib/format-date";

interface Investigation {
  id: string;
  caseId: string;
  caseNumber: string;
  phase: string;
  priority: string;
  createdAt: string;
  triageDate: string | null;
  decisionDate: string | null;
  closedDate: string | null;
  nextPhases: string[];
}

const PRIORITY_STYLE: Record<string, string> = {
  low: "bg-gray-100 text-gray-700 border-gray-200",
  medium: "bg-yellow-100 text-yellow-800 border-yellow-200",
  high: "bg-orange-100 text-orange-800 border-orange-200",
  critical: "bg-red-100 text-red-800 border-red-200",
};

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
  const [caseId, setCaseId] = useState("");
  const [priority, setPriority] = useState("medium");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const list = useQuery<Investigation[]>({
    queryKey: ["whistleblowing", "investigations"],
    queryFn: async () => {
      const res = await fetch(
        "/api/v1/whistleblowing/investigations?limit=100",
      );
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()).data ?? []) as Investigation[];
    },
  });
  // Readable for case handlers only; for oversight roles the form stays hidden.
  const cases = useQuery<Array<{ id: string; caseNumber: string }>>({
    queryKey: ["whistleblowing", "cases-for-investigation"],
    queryFn: async () => {
      const res = await fetch("/api/v1/whistleblowing/cases?limit=100");
      if (!res.ok) return [];
      return (await res.json()).data ?? [];
    },
  });

  async function send(url: string, method: string, body: unknown) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setMessage(
          res.status === 409
            ? t("investigation.alreadyOpen")
            : t("investigation.actionFailed"),
        );
        return false;
      }
      await list.refetch();
      return true;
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
  const investigated = new Set(rows.map((r) => r.caseId));
  const openCases = (cases.data ?? []).filter((c) => !investigated.has(c.id));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("investigation.title")}</h1>
        <p className="mt-1 text-sm text-gray-500">
          {t("investigation.subtitle")}
        </p>
      </div>

      {list.isError && (
        <p role="alert" className="text-sm text-red-700">
          {t("investigation.loadFailed")}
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
              {t("investigation.empty")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">
                      {t("investigation.caseNumber")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("investigation.phaseLabel")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("investigation.priorityLabel")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("investigation.opened")}
                    </th>
                    <th className="py-2 font-medium">
                      {t("investigation.advance")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-b last:border-0">
                      <td className="py-2 pr-4 font-mono">{r.caseNumber}</td>
                      <td className="py-2 pr-4">
                        <Badge variant="outline">
                          {t(`investigation.phase.${r.phase}`)}
                        </Badge>
                      </td>
                      <td className="py-2 pr-4">
                        <Badge
                          variant="outline"
                          className={PRIORITY_STYLE[r.priority] ?? ""}
                        >
                          {t(`investigation.priority.${r.priority}`)}
                        </Badge>
                      </td>
                      <td className="py-2 pr-4 text-xs text-muted-foreground">
                        {formatDate(r.createdAt)}
                      </td>
                      <td className="py-2">
                        <div className="flex flex-wrap gap-2">
                          {r.nextPhases.map((p) => (
                            <Button
                              key={p}
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() =>
                                send(
                                  `/api/v1/whistleblowing/investigations?id=${r.id}`,
                                  "PATCH",
                                  { newPhase: p },
                                )
                              }
                            >
                              {t(`investigation.phase.${p}`)}
                            </Button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {openCases.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t("investigation.open")}</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end"
              onSubmit={async (e) => {
                e.preventDefault();
                if (
                  await send("/api/v1/whistleblowing/investigations", "POST", {
                    caseId,
                    priority,
                  })
                ) {
                  setCaseId("");
                }
              }}
            >
              <label className="flex flex-col gap-1 text-sm">
                {t("investigation.caseNumber")}
                <select
                  className="rounded border px-2 py-1.5"
                  value={caseId}
                  onChange={(e) => setCaseId(e.target.value)}
                  required
                >
                  <option value="">{t("investigation.chooseCase")}</option>
                  {openCases.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.caseNumber}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("investigation.priorityLabel")}
                <select
                  className="rounded border px-2 py-1.5"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                >
                  {["low", "medium", "high", "critical"].map((p) => (
                    <option key={p} value={p}>
                      {t(`investigation.priority.${p}`)}
                    </option>
                  ))}
                </select>
              </label>
              <Button type="submit" size="sm" disabled={busy || caseId === ""}>
                {t("investigation.open")}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
