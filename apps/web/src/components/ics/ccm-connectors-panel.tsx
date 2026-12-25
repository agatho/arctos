"use client";

// [OP-483] CCM connectors on the CCM page: create one (an HTTPS endpoint
// that answers JSON, the controls it covers, the rules its answer must
// meet), run it now, pause or resume it. The collector runs every due
// connector on schedule (worker cron ccm-collector). Before, a connector
// could only be created through the API and nothing ever ran it.

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useSession } from "next-auth/react";
import { Loader2, Pause, Play, Plus, RefreshCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";

import type { CCMConnector } from "@grc/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ErrorRetry } from "@/components/ui/error-retry";
import { fetchAllPages, apiErrorFromResponse } from "@/lib/api-client";
import { useDateFormat } from "@/lib/format-date";
import { useApiErrorMessage } from "@/lib/api-error-message";

type Rule = CCMConnector["evaluationRules"][number];
type Operator = Rule["operator"];

const OPERATORS: Operator[] = [
  "gte",
  "lte",
  "eq",
  "ne",
  "contains",
  "not_contains",
];
const SCHEDULES: CCMConnector["schedule"][] = ["hourly", "daily", "weekly"];
const MANAGE_ROLES = new Set(["admin", "control_owner", "ciso"]);

interface ControlOption {
  id: string;
  title: string;
  elementId?: string | null;
}

interface RuleDraft {
  field: string;
  operator: Operator;
  expectedValue: string;
}

/** "5" → 5, "true" → true, anything else stays text. */
function typedValue(raw: string): string | number | boolean {
  const trimmed = raw.trim();
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (trimmed !== "" && Number.isFinite(Number(trimmed)))
    return Number(trimmed);
  return raw;
}

export function CcmConnectorsPanel({
  onCollected,
}: {
  /** Called after a run, so the dashboard above reloads. */
  onCollected: () => void;
}) {
  const t = useTranslations("icsAdvanced.ccmConnector");
  const tr = useTranslations("icsAdvanced");
  const apiErrorMessage = useApiErrorMessage();
  // [OP-506] A failed request in the reader's language; the server's text
  // is not appended to the page's sentence any more.
  const failure = async (res: Response, fallback: string) =>
    apiErrorMessage(await apiErrorFromResponse(res), fallback);
  const { formatDateTime } = useDateFormat();
  const queryClient = useQueryClient();
  const { data: auth } = useSession();
  const currentOrgId =
    auth?.user?.currentOrgId ?? auth?.user?.roles?.[0]?.orgId;
  const canManage =
    auth?.user?.roles?.some(
      (r) => r.orgId === currentOrgId && MANAGE_ROLES.has(r.role),
    ) ?? false;

  const key = ["ics", "ccm", "connectors"];
  const {
    data: connectors = [],
    isPending,
    isError,
    refetch,
  } = useQuery<CCMConnector[]>({
    queryKey: key,
    queryFn: () => fetchAllPages<CCMConnector>("/api/v1/ics/ccm/connectors"),
  });

  const [open, setOpen] = useState(false);
  const { data: controls = [] } = useQuery<ControlOption[]>({
    queryKey: ["controls", "options"],
    queryFn: () => fetchAllPages<ControlOption>("/api/v1/controls"),
    enabled: open || connectors.length > 0,
  });
  const controlTitle = new Map(controls.map((c) => [c.id, c.title]));

  const [name, setName] = useState("");
  const [url, setUrl] = useState("https://");
  const [authHeaderName, setAuthHeaderName] = useState("");
  const [credential, setCredential] = useState("");
  const [schedule, setSchedule] = useState<CCMConnector["schedule"]>("daily");
  const [targets, setTargets] = useState<string[]>([]);
  const [rules, setRules] = useState<RuleDraft[]>([
    { field: "", operator: "eq", expectedValue: "" },
  ]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  const openCreate = () => {
    setName("");
    setUrl("https://");
    setAuthHeaderName("");
    setCredential("");
    setSchedule("daily");
    setTargets([]);
    setRules([{ field: "", operator: "eq", expectedValue: "" }]);
    setFormError(null);
    setOpen(true);
  };

  const refresh = () => queryClient.invalidateQueries({ queryKey: key });

  const create = async () => {
    setSaving(true);
    setFormError(null);
    try {
      const res = await fetch("/api/v1/ics/ccm/connectors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          connectorType: "custom_api",
          config: {
            url,
            ...(authHeaderName.trim()
              ? { authHeaderName: authHeaderName.trim() }
              : {}),
          },
          ...(credential ? { credential } : {}),
          schedule,
          targetControlIds: targets,
          evaluationRules: rules.map((r) => ({
            field: r.field.trim(),
            operator: r.operator,
            expectedValue: typedValue(r.expectedValue),
          })),
        }),
      });
      if (!res.ok) {
        setFormError(await failure(res, t("createFailed")));
        return;
      }
      toast.success(t("created"));
      setOpen(false);
      void refresh();
      // The dashboard counts active connectors.
      onCollected();
    } catch {
      setFormError(t("createFailed"));
    } finally {
      setSaving(false);
    }
  };

  const run = async (c: CCMConnector) => {
    setBusyId(c.id);
    setRowError(null);
    try {
      const res = await fetch(`/api/v1/ics/ccm/connectors/${c.id}/run`, {
        method: "POST",
      });
      if (!res.ok) {
        setRowError(await failure(res, t("runFailed")));
        return;
      }
      const json = (await res.json()) as {
        data: {
          evaluationResult: string;
          errorCode: string | null;
          httpStatus: number | null;
          rules: Array<{ passed: boolean }>;
        };
      };
      // [OP-486] Worded here: the server's `detail` is the English record
      // kept on the evidence.
      const outcome = json.data;
      toast.message(
        `${c.name}: ${tr(`ccmResult.${outcome.evaluationResult}`)}`,
        {
          description: outcome.errorCode
            ? t(`runErrors.${outcome.errorCode}`, {
                status: String(outcome.httpStatus ?? ""),
              })
            : t("rulesPassed", {
                passed: outcome.rules.filter((r) => r.passed).length,
                total: outcome.rules.length,
              }),
        },
      );
      void refresh();
      onCollected();
    } finally {
      setBusyId(null);
    }
  };

  const setActive = async (c: CCMConnector, isActive: boolean) => {
    setBusyId(c.id);
    setRowError(null);
    try {
      const res = await fetch(`/api/v1/ics/ccm/connectors/${c.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      });
      if (!res.ok) {
        setRowError(await failure(res, t("saveFailed")));
        return;
      }
      void refresh();
      onCollected();
    } finally {
      setBusyId(null);
    }
  };

  const canCreate =
    name.trim() &&
    url.startsWith("https://") &&
    url.length > "https://".length &&
    targets.length > 0 &&
    rules.length > 0 &&
    rules.every((r) => r.field.trim());

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>{tr("connectors")}</CardTitle>
        {canManage && (
          <Button size="sm" onClick={openCreate}>
            <Plus size={14} /> {tr("addConnector")}
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
        {rowError && (
          <p role="alert" className="text-sm text-red-600">
            {rowError}
          </p>
        )}
        {isError ? (
          <ErrorRetry onRetry={() => void refetch()} />
        ) : isPending ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : connectors.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("none")}</p>
        ) : (
          connectors.map((c) => (
            <div key={c.id} className="rounded border px-4 py-3 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{c.name}</span>
                <div className="flex items-center gap-2">
                  <Badge variant="outline">
                    {t(`schedules.${c.schedule}`)}
                  </Badge>
                  {!c.isActive ? (
                    <Badge variant="secondary">{t("paused")}</Badge>
                  ) : c.lastRunStatus === "error" ? (
                    <Badge variant="destructive">{t("lastRunError")}</Badge>
                  ) : c.lastRunAt ? (
                    <Badge variant="default">{t("lastRunOk")}</Badge>
                  ) : (
                    <Badge variant="outline">{t("neverRun")}</Badge>
                  )}
                </div>
              </div>
              <p className="text-xs text-muted-foreground break-all">
                {c.config.url}
                {c.hasCredential &&
                  ` · ${t("credentialIn", { header: c.config.authHeaderName ?? "Authorization" })}`}
              </p>
              <p className="text-xs text-muted-foreground">
                {t("covers")}:{" "}
                {c.targetControlIds
                  .map((id) => controlTitle.get(id) ?? id)
                  .join(", ")}
              </p>
              <p className="text-xs text-muted-foreground">
                {t("rulesLabel")}:{" "}
                {c.evaluationRules
                  .map(
                    (r) =>
                      `${r.field} ${t(`operators.${r.operator}`)} ${String(r.expectedValue)}`,
                  )
                  .join(" · ")}
              </p>
              <p className="text-xs text-muted-foreground">
                {t("lastRun")}:{" "}
                {c.lastRunAt ? formatDateTime(c.lastRunAt) : "—"}
              </p>
              {canManage && (
                <div className="flex gap-2 pt-1">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!c.isActive || busyId === c.id}
                    onClick={() => void run(c)}
                  >
                    {busyId === c.id ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <RefreshCcw size={14} />
                    )}
                    {tr("manualRun")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busyId === c.id}
                    onClick={() => void setActive(c, !c.isActive)}
                  >
                    {c.isActive ? <Pause size={14} /> : <Play size={14} />}
                    {c.isActive ? t("pause") : t("resume")}
                  </Button>
                </div>
              )}
            </div>
          ))
        )}
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{tr("addConnector")}</DialogTitle>
            <DialogDescription>{t("formIntro")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 max-h-[60vh] overflow-y-auto">
            <label className="block text-sm font-medium">
              {t("name")}
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-md border px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-sm font-medium">
              {t("url")}
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className="mt-1 w-full rounded-md border px-3 py-2 text-sm"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm font-medium">
                {t("authHeaderName")}
                {/* [OP-486] A text field before a password field reads as a
                    login form: the browser filled in the signed-in user's
                    e-mail here and the account password next to it, which
                    would have been sealed and sent to the endpoint. */}
                <input
                  value={authHeaderName}
                  placeholder="Authorization"
                  name="ccm-auth-header"
                  autoComplete="off"
                  data-1p-ignore
                  data-lpignore="true"
                  onChange={(e) => setAuthHeaderName(e.target.value)}
                  className="mt-1 w-full rounded-md border px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-sm font-medium">
                {t("credential")}
                <input
                  type="password"
                  name="ccm-credential"
                  autoComplete="new-password"
                  data-1p-ignore
                  data-lpignore="true"
                  value={credential}
                  onChange={(e) => setCredential(e.target.value)}
                  className="mt-1 w-full rounded-md border px-3 py-2 text-sm"
                />
              </label>
            </div>
            <p className="text-xs text-muted-foreground">
              {t("credentialHint")}
            </p>
            <label className="block text-sm font-medium">
              {t("schedule")}
              <select
                value={schedule}
                onChange={(e) =>
                  setSchedule(e.target.value as CCMConnector["schedule"])
                }
                className="mt-1 w-full rounded-md border px-3 py-2 text-sm"
              >
                {SCHEDULES.map((s) => (
                  <option key={s} value={s}>
                    {t(`schedules.${s}`)}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="space-y-1">
              <legend className="text-sm font-medium">{t("covers")}</legend>
              <div className="max-h-40 overflow-y-auto rounded border p-2 space-y-1">
                {controls.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={targets.includes(c.id)}
                      onChange={(e) =>
                        setTargets((cur) =>
                          e.target.checked
                            ? [...cur, c.id]
                            : cur.filter((id) => id !== c.id),
                        )
                      }
                    />
                    {c.elementId ? `${c.elementId} · ` : ""}
                    {c.title}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{t("rulesLabel")}</legend>
              <p className="text-xs text-muted-foreground">{t("rulesHint")}</p>
              {rules.map((r, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    aria-label={t("field")}
                    placeholder={t("fieldPlaceholder")}
                    value={r.field}
                    onChange={(e) =>
                      setRules((cur) =>
                        cur.map((x, j) =>
                          j === i ? { ...x, field: e.target.value } : x,
                        ),
                      )
                    }
                    className="flex-1 rounded-md border px-2 py-1 text-sm"
                  />
                  <select
                    aria-label={t("operator")}
                    value={r.operator}
                    onChange={(e) =>
                      setRules((cur) =>
                        cur.map((x, j) =>
                          j === i
                            ? { ...x, operator: e.target.value as Operator }
                            : x,
                        ),
                      )
                    }
                    className="rounded-md border px-2 py-1 text-sm"
                  >
                    {OPERATORS.map((op) => (
                      <option key={op} value={op}>
                        {t(`operators.${op}`)}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label={t("expectedValue")}
                    value={r.expectedValue}
                    onChange={(e) =>
                      setRules((cur) =>
                        cur.map((x, j) =>
                          j === i ? { ...x, expectedValue: e.target.value } : x,
                        ),
                      )
                    }
                    className="w-32 rounded-md border px-2 py-1 text-sm"
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t("removeRule")}
                    disabled={rules.length === 1}
                    onClick={() =>
                      setRules((cur) => cur.filter((_, j) => j !== i))
                    }
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              ))}
              <Button
                size="sm"
                variant="outline"
                disabled={rules.length >= 20}
                onClick={() =>
                  setRules((cur) => [
                    ...cur,
                    { field: "", operator: "eq", expectedValue: "" },
                  ])
                }
              >
                <Plus size={14} /> {t("addRule")}
              </Button>
            </fieldset>
            {formError && (
              <p role="alert" className="text-sm text-red-600">
                {formError}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t("cancel")}
            </Button>
            <Button
              disabled={!canCreate || saving}
              onClick={() => void create()}
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              {t("create")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
