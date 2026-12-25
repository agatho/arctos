"use client";

// [ARCTOS-FULL-2026-08-31 · OP-001] Maintenance form 2 of 4 — `sod_rule`.
//
// Of the ten tables the only one that no import path can ever fill: an
// incompatibility between two business tasks appears in no BPMN XML and in
// no event log. Without this page, layer F3 was dead.
//
// Two subtleties, both from `STUFE2-E-SCHEMA.md` §1.2:
//
//  * **Self-pairing is allowed** and explicitly declared — "the same role
//    is responsible for both tasks" is the violation an ICS auditor looks
//    for, not an input error.
//  * **Deactivate rather than delete** is the normal case; a rule taken out
//    of force stays traceable but no longer produces a conflict.

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { ArrowLeft, Loader2, Plus, Trash2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { ErrorRetry } from "@/components/ui/error-retry";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { fetchJson, ApiRequestError } from "@/lib/api-client";

const SEVERITIES = ["low", "medium", "high", "critical"] as const;
type Severity = (typeof SEVERITIES)[number];

/**
 * Colour pairs, computed against `contrast-pairs.test.ts`: all four above
 * 4.5:1 in the light default theme.
 */
const SEVERITY_CLASS: Record<Severity, string> = {
  low: "bg-blue-100 text-blue-900",
  medium: "bg-amber-100 text-amber-900",
  high: "bg-orange-100 text-orange-900",
  critical: "bg-red-100 text-red-900",
};

interface RuleRow {
  id: string;
  roleAId: string;
  roleAName: string | null;
  roleBId: string;
  roleBName: string | null;
  severity: string;
  rationale: string | null;
  frameworkRef: string | null;
  isActive: boolean;
}

interface Option {
  id: string;
  name: string;
}

interface RulesResponse {
  data: RuleRow[];
  options: { roles: Option[] };
}

export default function SodRulesPage() {
  const t = useTranslations("processGrc");
  const apiErrorMessage = useApiErrorMessage();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading, error and data state (pattern from
  // Wave 7b, `catalogs/objects/page.tsx`). The load error comes from the
  // query; the errors of the mutations (toggle, delete) still end up in a
  // separate state and are shown in the same line.
  const {
    data: resp = null,
    isPending: loading,
    error: queryError,
    refetch,
  } = useQuery<RulesResponse>({
    queryKey: ["processes", "sod-rules"],
    // `limit` stays at the route's default (100). If the rule set grows
    // beyond one page, `fetchAllPages` belongs here — today that would be a
    // paging loop over a list that has no second page.
    queryFn: () => fetchJson<RulesResponse>("/api/v1/processes/sod-rules"),
  });
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [roleAId, setRoleAId] = useState("");
  const [roleBId, setRoleBId] = useState("");
  const [severity, setSeverity] = useState<Severity>("high");
  const [rationale, setRationale] = useState("");
  const [frameworkRef, setFrameworkRef] = useState("");

  const error: string | null =
    mutationError ??
    (queryError ? apiErrorMessage(queryError, t("common.loadFailed")) : null);
  const setError = setMutationError;

  const load = useCallback(async () => {
    setMutationError(null);
    await refetch();
  }, [refetch]);

  const create = async () => {
    setBusy(true);
    setFormError(null);
    try {
      await fetchJson("/api/v1/processes/sod-rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roleAId,
          roleBId,
          severity,
          rationale: rationale || undefined,
          frameworkRef: frameworkRef || undefined,
          isActive: true,
        }),
      });
      setRoleAId("");
      setRoleBId("");
      setRationale("");
      setFrameworkRef("");
      await load();
    } catch (e) {
      setFormError(
        e instanceof ApiRequestError && e.status === 409
          ? t("sod.duplicate")
          : apiErrorMessage(e, t("common.saveFailed")),
      );
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (rule: RuleRow) => {
    setBusy(true);
    try {
      await fetchJson(`/api/v1/processes/sod-rules/${rule.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !rule.isActive }),
      });
      await load();
    } catch (e) {
      setError(apiErrorMessage(e, t("common.actionFailed")));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (rule: RuleRow) => {
    if (!window.confirm(t("sod.deleteConfirm"))) return;
    setBusy(true);
    try {
      await fetchJson(`/api/v1/processes/sod-rules/${rule.id}`, {
        method: "DELETE",
      });
      await load();
    } catch (e) {
      setError(apiErrorMessage(e, t("common.actionFailed")));
    } finally {
      setBusy(false);
    }
  };

  const severityLabel = (value: string) =>
    value === "low"
      ? t("sod.severityLow")
      : value === "medium"
        ? t("sod.severityMedium")
        : value === "critical"
          ? t("sod.severityCritical")
          : t("sod.severityHigh");

  const roles = resp?.options.roles ?? [];

  return (
    <ModuleGate moduleKey="bpm">
      <div className="p-6 space-y-6">
        <div className="space-y-2">
          <Link
            href="/processes"
            className="inline-flex items-center gap-2 text-sm text-blue-700 hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {t("nav.backToProcesses")}
          </Link>
          <h1 className="text-2xl font-semibold">{t("sod.title")}</h1>
          <p className="max-w-3xl text-sm text-gray-600">
            {t("sod.description")}
          </p>
        </div>

        {loading && !resp && (
          <p className="flex items-center gap-2 text-sm text-gray-600">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            {t("common.loading")}
          </p>
        )}

        {error && <ErrorRetry message={error} onRetry={load} />}

        {resp && !error && (
          <>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("sod.newRule")}</CardTitle>
                <CardDescription>{t("sod.selfPairHint")}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {roles.length === 0 ? (
                  <p className="text-sm text-gray-700">{t("sod.noRoles")}</p>
                ) : (
                  <>
                    <div className="grid gap-4 md:grid-cols-3">
                      <div className="space-y-1">
                        <Label htmlFor="role-a">{t("sod.roleA")}</Label>
                        <select
                          id="role-a"
                          className="w-full rounded border border-gray-300 bg-white p-2 text-sm"
                          value={roleAId}
                          onChange={(e) => setRoleAId(e.target.value)}
                        >
                          <option value="">{t("common.none")}</option>
                          {roles.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="role-b">{t("sod.roleB")}</Label>
                        <select
                          id="role-b"
                          className="w-full rounded border border-gray-300 bg-white p-2 text-sm"
                          value={roleBId}
                          onChange={(e) => setRoleBId(e.target.value)}
                        >
                          <option value="">{t("common.none")}</option>
                          {roles.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="severity">{t("sod.severity")}</Label>
                        <select
                          id="severity"
                          className="w-full rounded border border-gray-300 bg-white p-2 text-sm"
                          value={severity}
                          onChange={(e) =>
                            setSeverity(e.target.value as Severity)
                          }
                        >
                          {SEVERITIES.map((s) => (
                            <option key={s} value={s}>
                              {severityLabel(s)}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor="rationale">{t("sod.rationale")}</Label>
                        <Textarea
                          id="rationale"
                          rows={2}
                          value={rationale}
                          placeholder={t("sod.rationalePlaceholder")}
                          onChange={(e) => setRationale(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="framework-ref">
                          {t("sod.frameworkRef")}
                        </Label>
                        <Input
                          id="framework-ref"
                          value={frameworkRef}
                          placeholder={t("sod.frameworkRefPlaceholder")}
                          onChange={(e) => setFrameworkRef(e.target.value)}
                        />
                      </div>
                    </div>

                    {formError && (
                      <p className="text-sm text-red-700">{formError}</p>
                    )}

                    <Button
                      onClick={create}
                      disabled={busy || !roleAId || !roleBId}
                    >
                      <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                      {t("common.add")}
                    </Button>
                  </>
                )}
              </CardContent>
            </Card>

            {resp.data.length === 0 ? (
              <Card>
                <CardContent className="p-6 text-sm text-gray-700">
                  {t("sod.empty")}
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-gray-600">{t("sod.activeHint")}</p>
                {resp.data.map((rule) => (
                  <Card key={rule.id}>
                    <CardContent className="flex flex-wrap items-start justify-between gap-4 p-4">
                      <div className="space-y-1">
                        <p className="font-medium">
                          {rule.roleAName ?? rule.roleAId}
                          {" ↔ "}
                          {rule.roleBName ?? rule.roleBId}
                        </p>
                        <p className="flex flex-wrap items-center gap-2 text-xs">
                          <span
                            className={`rounded px-2 py-0.5 ${
                              SEVERITY_CLASS[rule.severity as Severity] ??
                              "bg-gray-100 text-gray-700"
                            }`}
                          >
                            {severityLabel(rule.severity)}
                          </span>
                          {rule.frameworkRef && (
                            <span className="text-gray-600">
                              {rule.frameworkRef}
                            </span>
                          )}
                        </p>
                        {rule.rationale && (
                          <p className="max-w-2xl text-sm text-gray-700">
                            {rule.rationale}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="flex items-center gap-2">
                          <Checkbox
                            id={`active-${rule.id}`}
                            checked={rule.isActive}
                            disabled={busy}
                            onCheckedChange={() => toggleActive(rule)}
                          />
                          <Label htmlFor={`active-${rule.id}`}>
                            {rule.isActive
                              ? t("sod.active")
                              : t("sod.inactive")}
                          </Label>
                        </div>
                        <Button
                          variant="outline"
                          disabled={busy}
                          onClick={() => remove(rule)}
                        >
                          <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                          {t("common.delete")}
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </ModuleGate>
  );
}
