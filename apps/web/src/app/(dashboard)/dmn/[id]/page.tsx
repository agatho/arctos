"use client";

// [OP-520] DMN decision table detail. The list linked here, but the page did
// not exist. It shows the decision (columns from `inputSchema` and
// `outputSchema`, rules read from the DMN XML the same way the evaluate route
// reads them), lets the roles of `PUT /api/v1/dmn/:id` edit it and lets the
// roles of `POST /api/v1/dmn/:id/evaluate` evaluate it with input values.
// A decision is retired by setting its status to "deprecated", or [OP-522]
// deleted (softly, DELETE /api/v1/dmn/:id, roles of PUT) behind a
// confirmation; the route refuses with `dmn_decision_in_use` while a process
// step uses the decision. The batch-test route does not evaluate its test
// cases yet, so the page does not offer it.

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Loader2, Trash2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ErrorRetry } from "@/components/ui/error-retry";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel } from "@/lib/enum-label";
import { parseDmnRules } from "@/lib/dmn-evaluate";
import { useDateFormat } from "@/lib/format-date";
import type { DmnColumn, DmnDecision } from "@grc/shared";

// Mirrors withAuth("admin", "process_owner") of PUT and DELETE /api/v1/dmn/:id.
const EDIT_ROLES = ["admin", "process_owner"] as const;
// Mirrors withAuth("admin", "process_owner", "viewer") of the evaluate route.
const EVALUATE_ROLES = ["admin", "process_owner", "viewer"] as const;

const STATUSES = ["draft", "active", "deprecated"] as const;
type Status = (typeof STATUSES)[number];
const HIT_POLICIES = [
  "UNIQUE",
  "FIRST",
  "COLLECT",
  "RULE_ORDER",
  "ANY",
] as const;
type HitPolicy = (typeof HIT_POLICIES)[number];

const INPUT_CLASS = "rounded-md border border-gray-300 px-2 py-1.5 text-sm";
const TEXTAREA_CLASS =
  "min-h-20 rounded-md border border-gray-300 px-2 py-1.5 text-sm";

interface EvaluationResult {
  matchedRules: number[];
  outputs: Record<string, unknown>[];
  totalRules: number;
}

/** The value of a form field in the type its column declares. */
function typedValue(column: DmnColumn, raw: string): unknown {
  if (column.type === "number") return Number(raw);
  if (column.type === "boolean") return raw === "true";
  return raw;
}

export default function DmnDecisionDetailPage() {
  return (
    <ModuleGate moduleKey="bpm">
      <DmnDecisionDetailInner />
    </ModuleGate>
  );
}

function DmnDecisionDetailInner() {
  const t = useTranslations("abac");
  const apiErrorMessage = useApiErrorMessage();
  const { formatDateTime } = useDateFormat();
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const router = useRouter();
  const canEdit = useHasOrgRole(EDIT_ROLES);
  const canEvaluate = useHasOrgRole(EVALUATE_ROLES);

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<Status>("draft");
  const [hitPolicy, setHitPolicy] = useState<HitPolicy>("UNIQUE");
  const [dmnXml, setDmnXml] = useState("");

  const [inputValues, setInputValues] = useState<Record<string, string>>({});
  const [evaluating, setEvaluating] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [result, setResult] = useState<EvaluationResult | null>(null);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const {
    data: decision,
    isPending,
    isError,
    refetch,
  } = useQuery<DmnDecision>({
    queryKey: ["dmn", "decision", id],
    queryFn: async () => {
      const res = await fetch(`/api/v1/dmn/${id}`);
      if (!res.ok) throw new Error(`dmn ${res.status}`);
      const json = await res.json();
      return json.data as DmnDecision;
    },
  });

  if (isPending) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  if (isError || !decision) {
    return (
      <ErrorRetry
        title={t("dmn.detail.loadFailed")}
        onRetry={() => void refetch()}
      />
    );
  }

  const inputColumns = decision.inputSchema ?? [];
  const outputColumns = decision.outputSchema ?? [];
  const rules = parseDmnRules(decision.dmnXml ?? "");
  const inputCount = Math.max(
    inputColumns.length,
    ...rules.map((r) => r.inputs.length),
  );
  const outputCount = Math.max(
    outputColumns.length,
    ...rules.map((r) => r.outputs.length),
  );
  const matched = new Set(result?.matchedRules ?? []);

  const startEdit = () => {
    setName(decision.name);
    setDescription(decision.description ?? "");
    setStatus(decision.status as Status);
    setHitPolicy(decision.hitPolicy as HitPolicy);
    setDmnXml(decision.dmnXml);
    setEditError(null);
    setEditing(true);
  };

  const save = async () => {
    const changes: Record<string, unknown> = {};
    if (name.trim() !== decision.name) changes.name = name.trim();
    if (description.trim() !== (decision.description ?? ""))
      changes.description = description.trim();
    if (status !== decision.status) changes.status = status;
    if (hitPolicy !== decision.hitPolicy) changes.hitPolicy = hitPolicy;
    if (dmnXml !== decision.dmnXml) changes.dmnXml = dmnXml;
    if (Object.keys(changes).length === 0) {
      setEditing(false);
      return;
    }
    setSaving(true);
    setEditError(null);
    try {
      const res = await fetch(`/api/v1/dmn/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes),
      });
      if (!res.ok) {
        setEditError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("dmn.detail.saveFailed"),
          ),
        );
        return;
      }
      setEditing(false);
      setResult(null);
      await queryClient.invalidateQueries({ queryKey: ["dmn"] });
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/v1/dmn/${id}`, { method: "DELETE" });
      if (!res.ok) {
        setConfirmDelete(false);
        setDeleteError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("dmn.detail.deleteFailed"),
          ),
        );
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["dmn"] });
      router.push("/dmn");
    } finally {
      setDeleting(false);
    }
  };

  const evaluate = async () => {
    const inputs: Record<string, unknown> = {};
    for (const column of inputColumns) {
      const raw = inputValues[column.id] ?? "";
      if (raw !== "") inputs[column.id] = typedValue(column, raw);
    }
    setEvaluating(true);
    setEvalError(null);
    setResult(null);
    try {
      const res = await fetch(`/api/v1/dmn/${id}/evaluate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inputs }),
      });
      if (!res.ok) {
        setEvalError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("dmn.detail.evaluateFailed"),
          ),
        );
        return;
      }
      const json = await res.json();
      setResult(json.data as EvaluationResult);
    } finally {
      setEvaluating(false);
    }
  };

  const columnName = (columns: DmnColumn[], index: number) =>
    columns[index]?.name ?? `#${index + 1}`;

  return (
    <div className="space-y-6 p-6">
      <div>
        <Link
          href="/dmn"
          className="inline-flex items-center text-sm text-muted-foreground hover:underline"
        >
          <ArrowLeft className="mr-1 h-4 w-4" aria-hidden="true" />
          {t("dmn.detail.back")}
        </Link>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold">{decision.name}</h1>
            <Badge variant="outline">
              {enumLabel(t, "dmn", decision.status)}
            </Badge>
          </div>
          {canEdit && !editing && (
            <div className="flex gap-2">
              <Button variant="outline" onClick={startEdit}>
                {t("dmn.editDecision")}
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  setDeleteError(null);
                  setConfirmDelete(true);
                }}
              >
                <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                {t("dmn.detail.delete")}
              </Button>
            </div>
          )}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("dmn.version")} {decision.version} · {t("dmn.hitPolicy")}:{" "}
          {enumLabel(t, "dmn.hitPolicies", decision.hitPolicy)} ·{" "}
          {t("dmn.detail.updatedAt")} {formatDateTime(decision.updatedAt)}
        </p>
        {decision.description && (
          <p className="mt-2 text-sm">{decision.description}</p>
        )}
        {deleteError && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {deleteError}
          </p>
        )}
      </div>

      {editing && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("dmn.editDecision")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <label className="flex flex-col gap-1 text-sm">
              {t("dmn.name")}
              <input
                className={INPUT_CLASS}
                value={name}
                required
                maxLength={500}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("dmn.detail.description")}
              <textarea
                className={TEXTAREA_CLASS}
                value={description}
                maxLength={5000}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm">
                {t("dmn.status")}
                <select
                  className={INPUT_CLASS}
                  value={status}
                  onChange={(e) => setStatus(e.target.value as Status)}
                >
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {enumLabel(t, "dmn", s)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("dmn.hitPolicy")}
                <select
                  className={INPUT_CLASS}
                  value={hitPolicy}
                  onChange={(e) => setHitPolicy(e.target.value as HitPolicy)}
                >
                  {HIT_POLICIES.map((p) => (
                    <option key={p} value={p}>
                      {enumLabel(t, "dmn.hitPolicies", p)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="flex flex-col gap-1 text-sm">
              {t("dmn.detail.dmnXml")}
              <textarea
                className={`${TEXTAREA_CLASS} min-h-48 font-mono text-xs`}
                value={dmnXml}
                required
                onChange={(e) => setDmnXml(e.target.value)}
              />
            </label>
            <p className="text-xs text-muted-foreground">
              {t("dmn.detail.retireHint")}
            </p>
            {editError && (
              <p role="alert" className="text-sm text-red-700">
                {editError}
              </p>
            )}
            <div className="flex gap-2">
              <Button
                onClick={() => void save()}
                disabled={saving || !name.trim() || !dmnXml.trim()}
              >
                {t("dmn.detail.save")}
              </Button>
              <Button
                variant="outline"
                onClick={() => setEditing(false)}
                disabled={saving}
              >
                {t("dmn.detail.cancel")}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {t("dmn.detail.decisionTable")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {rules.length === 0 && inputCount === 0 && outputCount === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("dmn.detail.noRules")}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <caption className="sr-only">
                  {t("dmn.detail.decisionTable")}
                </caption>
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th scope="col" className="p-2 text-left">
                      {t("dmn.detail.rule")}
                    </th>
                    {Array.from({ length: inputCount }, (_, i) => (
                      <th key={`in-${i}`} scope="col" className="p-2 text-left">
                        <span className="text-xs text-muted-foreground">
                          {t("dmn.detail.inputHeader")}
                        </span>{" "}
                        {columnName(inputColumns, i)}
                      </th>
                    ))}
                    {Array.from({ length: outputCount }, (_, i) => (
                      <th
                        key={`out-${i}`}
                        scope="col"
                        className="border-l p-2 text-left"
                      >
                        <span className="text-xs text-muted-foreground">
                          {t("dmn.detail.outputHeader")}
                        </span>{" "}
                        {columnName(outputColumns, i)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rules.map((rule, r) => (
                    <tr
                      key={r}
                      className={`border-b ${matched.has(r) ? "bg-green-50" : ""}`}
                    >
                      <th scope="row" className="p-2 text-left font-medium">
                        {r + 1}
                        {matched.has(r) && (
                          <span className="ml-2 text-xs text-green-800">
                            {t("dmn.detail.matched")}
                          </span>
                        )}
                      </th>
                      {Array.from({ length: inputCount }, (_, i) => (
                        <td key={`in-${i}`} className="p-2 font-mono text-xs">
                          {rule.inputs[i] || "-"}
                        </td>
                      ))}
                      {Array.from({ length: outputCount }, (_, i) => (
                        <td
                          key={`out-${i}`}
                          className="border-l p-2 font-mono text-xs"
                        >
                          {rule.outputs[i] || "-"}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {rules.length === 0 && (
                    <tr>
                      <td
                        colSpan={1 + inputCount + outputCount}
                        className="p-4 text-center text-muted-foreground"
                      >
                        {t("dmn.detail.noRules")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {canEvaluate && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("dmn.evaluate")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {inputColumns.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t("dmn.detail.noInputColumns")}
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {inputColumns.map((column) => (
                  <label
                    key={column.id}
                    className="flex flex-col gap-1 text-sm"
                  >
                    {column.name}
                    {column.type === "boolean" ? (
                      <select
                        className={INPUT_CLASS}
                        value={inputValues[column.id] ?? ""}
                        onChange={(e) =>
                          setInputValues((v) => ({
                            ...v,
                            [column.id]: e.target.value,
                          }))
                        }
                      >
                        <option value="">{t("dmn.detail.noValue")}</option>
                        <option value="true">{t("dmn.detail.yes")}</option>
                        <option value="false">{t("dmn.detail.no")}</option>
                      </select>
                    ) : (
                      <input
                        className={INPUT_CLASS}
                        type={
                          column.type === "number"
                            ? "number"
                            : column.type === "date"
                              ? "date"
                              : "text"
                        }
                        value={inputValues[column.id] ?? ""}
                        onChange={(e) =>
                          setInputValues((v) => ({
                            ...v,
                            [column.id]: e.target.value,
                          }))
                        }
                      />
                    )}
                  </label>
                ))}
              </div>
            )}
            <Button
              onClick={() => void evaluate()}
              disabled={evaluating || inputColumns.length === 0}
            >
              {t("dmn.evaluate")}
            </Button>
            {evalError && (
              <p role="alert" className="text-sm text-red-700">
                {evalError}
              </p>
            )}
            {result && (
              <div role="status" className="space-y-2 rounded-md border p-3">
                <p className="text-sm font-medium">
                  {t("dmn.matchedRules")}:{" "}
                  {result.matchedRules.length === 0
                    ? t("dmn.detail.noMatch")
                    : result.matchedRules.map((r) => r + 1).join(", ")}{" "}
                  <span className="text-muted-foreground">
                    {t("dmn.detail.ofRules", { total: result.totalRules })}
                  </span>
                </p>
                {result.outputs.map((output, i) => (
                  <dl key={i} className="grid gap-1 text-sm sm:grid-cols-2">
                    {outputColumns.map((column) => (
                      <div key={column.id} className="flex gap-2">
                        <dt className="text-muted-foreground">
                          {column.name}:
                        </dt>
                        <dd className="font-mono">
                          {String(output[column.id] ?? "-")}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("dmn.detail.deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("dmn.detail.deleteText", { name: decision.name })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>
              {t("dmn.detail.cancel")}
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={deleting}
              onClick={() => void remove()}
            >
              {deleting && <Loader2 size={14} className="mr-1 animate-spin" />}
              {t("dmn.detail.confirmDelete")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
