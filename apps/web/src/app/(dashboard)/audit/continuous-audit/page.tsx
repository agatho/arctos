"use client";

// [OP-362] Was a placeholder: one card showing "--" after a fake 100 ms
// spinner, with no request. Runs and exceptions written by the
// continuous-audit-runner were shown nowhere and no exception could be
// handled. The page now lists the rules with their latest run and open
// exceptions, and the exceptions with the three decisions an auditor makes:
// acknowledge, escalate to a finding, or close as a false positive.

import { useState } from "react";
import Link from "next/link";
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
import { BuiltinRuleForm } from "@/components/audit/builtin-rule-form";
import { ApiCheckRuleForm } from "@/components/audit/api-check-rule-form";

interface Rule {
  id: string;
  name: string;
  schedule: string;
  severity: string;
  ruleType: string;
  isActive: boolean;
  lastExecutedAt: string | null;
  lastResultStatus: string | null;
  openExceptions: number;
}

interface AuditException {
  id: string;
  ruleId: string;
  ruleName: string;
  ruleSeverity: string;
  description: string;
  status: string;
  escalatedFindingId: string | null;
  acknowledgmentJustification: string | null;
  createdAt: string;
}

type Decision = "acknowledge" | "false-positive";

const RESULT_STYLE: Record<string, string> = {
  pass: "bg-green-100 text-green-800 border-green-200",
  exceptions_found: "bg-yellow-100 text-yellow-800 border-yellow-200",
  error: "bg-red-100 text-red-800 border-red-200",
};

const SEVERITY_STYLE: Record<string, string> = {
  low: "bg-gray-100 text-gray-700 border-gray-200",
  medium: "bg-yellow-100 text-yellow-800 border-yellow-200",
  high: "bg-orange-100 text-orange-800 border-orange-200",
  critical: "bg-red-100 text-red-800 border-red-200",
};

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(String(res.status));
  const json = await res.json();
  return (json.data ?? []) as T;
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
  const { formatDateTime } = useDateFormat();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<"open" | "all">("open");
  const [pending, setPending] = useState<{
    id: string;
    decision: Decision;
  } | null>(null);
  const [justification, setJustification] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const rules = useQuery<Rule[]>({
    queryKey: ["audit", "continuous-rules"],
    queryFn: () =>
      getJson<Rule[]>("/api/v1/audit-mgmt/continuous-rules?limit=100"),
  });
  const exceptions = useQuery<AuditException[]>({
    queryKey: ["audit", "continuous-exceptions", filter],
    queryFn: () =>
      getJson<AuditException[]>(
        `/api/v1/audit-mgmt/continuous-exceptions?limit=100${
          filter === "open" ? "&status=open" : ""
        }`,
      ),
  });

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["audit"] });
  }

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
        setMessage(t("continuousAudit.actionFailed"));
        return false;
      }
      await refresh();
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function decide() {
    if (!pending || justification.trim() === "") return;
    const ok = await send(
      `/api/v1/audit-mgmt/continuous-exceptions/${pending.id}/${pending.decision}`,
      "POST",
      { justification: justification.trim() },
    );
    if (ok) {
      setPending(null);
      setJustification("");
    }
  }

  if (rules.isPending) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const ruleList = rules.data ?? [];
  const exceptionList = exceptions.data ?? [];
  const activeRules = ruleList.filter((r) => r.isActive).length;
  const openExceptions = ruleList.reduce((n, r) => n + r.openExceptions, 0);
  const failingRules = ruleList.filter(
    (r) => r.isActive && r.lastResultStatus === "error",
  ).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("continuousAudit.title")}</h1>
        <p className="mt-1 text-sm text-gray-500">
          {t("continuousAudit.subtitle")}
        </p>
      </div>

      {/* [OP-403] */}
      <BuiltinRuleForm onCreated={refresh} />
      <ApiCheckRuleForm onCreated={refresh} />

      {(rules.isError || exceptions.isError) && (
        <p role="alert" className="text-sm text-red-700">
          {t("continuousAudit.loadFailed")}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm text-red-700">
          {message}
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <SummaryCard
          label={t("continuousAudit.activeRules")}
          value={activeRules}
        />
        <SummaryCard
          label={t("continuousAudit.openExceptions")}
          value={openExceptions}
        />
        <SummaryCard
          label={t("continuousAudit.failingRules")}
          value={failingRules}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("continuousAudit.rules")}</CardTitle>
        </CardHeader>
        <CardContent>
          {ruleList.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("continuousAudit.noRules")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">
                      {t("continuousAudit.colRule")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("continuousAudit.colSchedule")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("continuousAudit.colSeverity")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("continuousAudit.colLastRun")}
                    </th>
                    <th className="py-2 pr-4 text-right font-medium">
                      {t("continuousAudit.colOpen")}
                    </th>
                    <th className="py-2 font-medium">
                      <span className="sr-only">
                        {t("continuousAudit.colActions")}
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {ruleList.map((r) => (
                    <tr
                      key={r.id}
                      className={`border-b last:border-0 ${r.isActive ? "" : "text-muted-foreground"}`}
                    >
                      <td className="py-2 pr-4">
                        <div>{r.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {t(`continuousAudit.ruleType.${r.ruleType}`)}
                          {r.isActive
                            ? ""
                            : ` · ${t("continuousAudit.inactive")}`}
                        </div>
                      </td>
                      <td className="py-2 pr-4">
                        {t(`continuousAudit.schedule.${r.schedule}`)}
                      </td>
                      <td className="py-2 pr-4">
                        <Badge
                          variant="outline"
                          className={SEVERITY_STYLE[r.severity] ?? ""}
                        >
                          {t(`continuousAudit.severity.${r.severity}`)}
                        </Badge>
                      </td>
                      <td className="py-2 pr-4">
                        {r.lastResultStatus ? (
                          <div className="flex flex-col gap-0.5">
                            <Badge
                              variant="outline"
                              className={`w-fit ${RESULT_STYLE[r.lastResultStatus] ?? ""}`}
                            >
                              {t(
                                `continuousAudit.resultStatus.${r.lastResultStatus}`,
                              )}
                            </Badge>
                            <span className="text-xs text-muted-foreground">
                              {formatDateTime(r.lastExecutedAt)}
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {t("continuousAudit.never")}
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-4 text-right tabular-nums">
                        {r.openExceptions}
                      </td>
                      <td className="py-2 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            send(
                              `/api/v1/audit-mgmt/continuous-rules/${r.id}`,
                              "PATCH",
                              { isActive: !r.isActive },
                            )
                          }
                        >
                          {r.isActive
                            ? t("continuousAudit.deactivate")
                            : t("continuousAudit.activate")}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <CardTitle>{t("continuousAudit.exceptions")}</CardTitle>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant={filter === "open" ? "default" : "outline"}
              onClick={() => setFilter("open")}
            >
              {t("continuousAudit.filterOpen")}
            </Button>
            <Button
              size="sm"
              variant={filter === "all" ? "default" : "outline"}
              onClick={() => setFilter("all")}
            >
              {t("continuousAudit.filterAll")}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {exceptions.isPending ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : exceptionList.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("continuousAudit.noExceptions")}
            </p>
          ) : (
            <ul className="divide-y">
              {exceptionList.map((e) => {
                const open = e.status === "new" || e.status === "acknowledged";
                const deciding = pending?.id === e.id;
                return (
                  <li key={e.id} className="space-y-2 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium">{e.ruleName}</div>
                        <div className="break-all font-mono text-xs text-muted-foreground">
                          {e.description}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {t("continuousAudit.flaggedAt", {
                            date: formatDateTime(e.createdAt),
                          })}
                        </div>
                        {e.acknowledgmentJustification && (
                          <div className="mt-1 text-xs">
                            {e.acknowledgmentJustification}
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline">
                          {t(`continuousAudit.exceptionStatus.${e.status}`)}
                        </Badge>
                        {e.escalatedFindingId && (
                          <Link
                            href={`/controls/findings/${e.escalatedFindingId}`}
                            className="text-xs underline underline-offset-2"
                          >
                            {t("continuousAudit.viewFinding")}
                          </Link>
                        )}
                        {open && !deciding && (
                          <>
                            {e.status === "new" && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() => {
                                  setPending({
                                    id: e.id,
                                    decision: "acknowledge",
                                  });
                                  setJustification("");
                                }}
                              >
                                {t("continuousAudit.acknowledge")}
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() =>
                                send(
                                  `/api/v1/audit-mgmt/continuous-exceptions/${e.id}/escalate`,
                                  "POST",
                                  {},
                                )
                              }
                            >
                              {t("continuousAudit.escalate")}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => {
                                setPending({
                                  id: e.id,
                                  decision: "false-positive",
                                });
                                setJustification("");
                              }}
                            >
                              {t("continuousAudit.falsePositive")}
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                    {deciding && (
                      <div className="space-y-2">
                        <label className="flex flex-col gap-1 text-sm">
                          {t("continuousAudit.justification")}
                          <Textarea
                            value={justification}
                            onChange={(ev) => setJustification(ev.target.value)}
                            rows={2}
                          />
                        </label>
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            disabled={busy || justification.trim() === ""}
                            onClick={decide}
                          >
                            {pending.decision === "acknowledge"
                              ? t("continuousAudit.acknowledge")
                              : t("continuousAudit.falsePositive")}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setPending(null)}
                          >
                            {t("continuousAudit.cancel")}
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
    </div>
  );
}

function SummaryCard({ label, value }: { label: string; value: number }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-2xl font-bold tabular-nums">{value}</p>
      </CardContent>
    </Card>
  );
}
