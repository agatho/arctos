"use client";

// [OP-520] Risk appetite thresholds in the quantification context. The
// overview's appetite card linked here, and the page did not exist. The
// route stores one threshold per risk category (unique per organisation):
// the maximum residual score (1-25) and, quantified, the maximum residual
// annual loss expectancy. Rows that the ERM appetite configuration retired
// (deletedAt set) are not shown.

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { createRiskAppetiteThresholdSchema } from "@grc/shared";

import { ModuleGate } from "@/components/module/module-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ErrorRetry } from "@/components/ui/error-retry";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  RQ_SELECT_CLASS,
  RqPageHeader,
  toAmount,
  useRqConfig,
  type RqListResponse,
} from "@/components/risk-quantification/rq-shared";
import { fetchJson, apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel } from "@/lib/enum-label";
import { useDateFormat } from "@/lib/format-date";
import { useHasOrgRole } from "@/hooks/use-has-org-role";

// Mirrors withAuth("admin", "risk_manager") on POST /appetite and
// PATCH /appetite/[id].
const EDIT_ROLES = ["admin", "risk_manager"] as const;
// Mirrors withAuth("admin") on DELETE /appetite/[id].
const DELETE_ROLES = ["admin"] as const;

const CATEGORIES = createRiskAppetiteThresholdSchema.shape.riskCategory.options;
// The escalation roles the ERM appetite configuration offers as well.
const ESCALATION_ROLES = ["admin", "risk_manager", "auditor"] as const;

const QUERY_KEY = ["risk-quantification", "appetite"] as const;

interface ThresholdRow {
  id: string;
  riskCategory: string;
  maxResidualScore: number;
  maxResidualAle: string | null;
  escalationRole: string | null;
  isActive: boolean;
  updatedAt: string;
  deletedAt: string | null;
}

export default function RiskAppetitePage() {
  return (
    <ModuleGate moduleKey="erm">
      <RiskAppetiteInner />
    </ModuleGate>
  );
}

function RiskAppetiteInner() {
  const t = useTranslations("riskQuantification");
  const apiErrorMessage = useApiErrorMessage();
  const queryClient = useQueryClient();
  const { formatCurrency, formatDate, formatNumber } = useDateFormat();
  const { currency } = useRqConfig();
  const canEdit = useHasOrgRole(EDIT_ROLES);
  const canDelete = useHasOrgRole(DELETE_ROLES);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ThresholdRow | null>(null);
  const [deleting, setDeleting] = useState<ThresholdRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: QUERY_KEY,
    // Seven categories at most; one page holds them all.
    queryFn: () =>
      fetchJson<RqListResponse<ThresholdRow>>(
        "/api/v1/risk-quantification/appetite?limit=100",
      ),
  });
  const allRows = data?.data ?? [];
  const rows = allRows.filter((r) => r.deletedAt === null);
  // The category is unique per organisation, retired rows included.
  const freeCategories = CATEGORIES.filter(
    (c) => !allRows.some((r) => r.riskCategory === c),
  );

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      const res = await fetch(
        `/api/v1/risk-quantification/appetite/${deleting.id}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        toast.error(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("appetite.deleteFailed"),
          ),
        );
        return;
      }
      toast.success(t("appetite.deleted"));
      setDeleting(null);
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <RqPageHeader
        title={t("appetite.title")}
        description={t("appetite.description")}
        actions={
          canEdit && freeCategories.length > 0 ? (
            <Button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              <Plus className="mr-2 h-4 w-4" />
              {t("appetite.addThreshold")}
            </Button>
          ) : null
        }
      />

      {isPending ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : isError ? (
        <ErrorRetry
          className=""
          message={apiErrorMessage(error, t("loadFailed"))}
          onRetry={() => void refetch()}
        />
      ) : rows.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            {t("appetite.empty")}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="px-3 py-2 font-medium">
                    {t("appetite.category")}
                  </th>
                  <th className="px-3 py-2 text-right font-medium">
                    {t("appetite.maxResidualScore")}
                  </th>
                  <th className="px-3 py-2 text-right font-medium">
                    {t("appetite.maxResidualAle")}
                  </th>
                  <th className="px-3 py-2 font-medium">
                    {t("appetite.escalationRole")}
                  </th>
                  <th className="px-3 py-2 font-medium">
                    {t("appetite.status")}
                  </th>
                  <th className="px-3 py-2 font-medium">
                    {t("appetite.updated")}
                  </th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-b last:border-0">
                    <td className="px-3 py-2 font-medium">
                      {enumLabel(t, "appetite.categoryValue", row.riskCategory)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {t("appetite.scoreOf", {
                        score: formatNumber(row.maxResidualScore),
                      })}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {formatCurrency(toAmount(row.maxResidualAle), currency)}
                    </td>
                    <td className="px-3 py-2">
                      {enumLabel(t, "appetite.roleValue", row.escalationRole)}
                    </td>
                    <td className="px-3 py-2">
                      <Badge variant={row.isActive ? "default" : "secondary"}>
                        {row.isActive
                          ? t("appetite.active")
                          : t("appetite.inactive")}
                      </Badge>
                    </td>
                    <td className="px-3 py-2">{formatDate(row.updatedAt)}</td>
                    <td className="px-3 py-2">
                      <div className="flex justify-end gap-1">
                        {canEdit && (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={t("appetite.edit")}
                            onClick={() => {
                              setEditing(row);
                              setFormOpen(true);
                            }}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                        )}
                        {canDelete && (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={t("appetite.delete")}
                            onClick={() => setDeleting(row)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {canEdit && (
        <ThresholdDialog
          open={formOpen}
          row={editing}
          categories={freeCategories}
          onOpenChange={setFormOpen}
          onSaved={() => queryClient.invalidateQueries({ queryKey: QUERY_KEY })}
        />
      )}

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("appetite.deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("appetite.deleteConfirm", {
                category: enumLabel(
                  t,
                  "appetite.categoryValue",
                  deleting?.riskCategory,
                ),
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteBusy}
              onClick={(e) => {
                e.preventDefault();
                void confirmDelete();
              }}
            >
              {t("appetite.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function ThresholdDialog({
  open,
  row,
  categories,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  /** `null` creates a threshold, a row edits it. */
  row: ThresholdRow | null;
  categories: readonly string[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => Promise<void>;
}) {
  const tForm = useTranslations("riskQuantification");
  const apiErrorMessage = useApiErrorMessage();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {row ? tForm("appetite.editTitle") : tForm("appetite.addThreshold")}
          </DialogTitle>
        </DialogHeader>
        {/* Keyed on the row so that another row starts from its values. */}
        {open && (
          <ThresholdForm
            key={row?.id ?? "new"}
            row={row}
            categories={categories}
            apiErrorMessage={apiErrorMessage}
            onCancel={() => onOpenChange(false)}
            onSaved={async () => {
              onOpenChange(false);
              await onSaved();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ThresholdForm({
  row,
  categories,
  apiErrorMessage,
  onCancel,
  onSaved,
}: {
  row: ThresholdRow | null;
  categories: readonly string[];
  apiErrorMessage: ReturnType<typeof useApiErrorMessage>;
  onCancel: () => void;
  onSaved: () => Promise<void>;
}) {
  const tFields = useTranslations("riskQuantification");
  const [category, setCategory] = useState(row?.riskCategory ?? "");
  const [score, setScore] = useState(String(row?.maxResidualScore ?? ""));
  const [ale, setAle] = useState(
    row?.maxResidualAle != null ? String(toAmount(row.maxResidualAle)) : "",
  );
  const [role, setRole] = useState(row?.escalationRole ?? "admin");
  const [active, setActive] = useState(row?.isActive ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const scoreNumber = Number(score);
  const scoreValid =
    score.trim() !== "" &&
    Number.isInteger(scoreNumber) &&
    scoreNumber >= 1 &&
    scoreNumber <= 25;
  const aleNumber = Number(ale);
  const aleValid =
    ale.trim() === "" || (Number.isFinite(aleNumber) && aleNumber >= 0);
  const complete = (row !== null || category !== "") && scoreValid && aleValid;

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = row
        ? await fetch(`/api/v1/risk-quantification/appetite/${row.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              maxResidualScore: scoreNumber,
              maxResidualAle: ale.trim() === "" ? null : aleNumber,
              escalationRole: role,
              isActive: active,
            }),
          })
        : await fetch("/api/v1/risk-quantification/appetite", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              riskCategory: category,
              maxResidualScore: scoreNumber,
              ...(ale.trim() === "" ? {} : { maxResidualAle: aleNumber }),
              escalationRole: role,
              isActive: active,
            }),
          });
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            tFields("appetite.saveFailed"),
          ),
        );
        return;
      }
      toast.success(tFields("appetite.saved"));
      await onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (complete && !saving) void submit();
      }}
    >
      {row === null && (
        <label className="flex flex-col gap-1 text-sm">
          {tFields("appetite.category")}
          <select
            className={RQ_SELECT_CLASS}
            value={category}
            required
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">{tFields("appetite.chooseCategory")}</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {enumLabel(tFields, "appetite.categoryValue", c)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1 text-sm">
        {tFields("appetite.maxResidualScore")}
        <Input
          type="number"
          min={1}
          max={25}
          step={1}
          required
          value={score}
          onChange={(e) => setScore(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {tFields("appetite.maxResidualAle")}
        <Input
          type="number"
          min={0}
          step="any"
          value={ale}
          onChange={(e) => setAle(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {tFields("appetite.escalationRole")}
        <select
          className={RQ_SELECT_CLASS}
          value={role}
          onChange={(e) => setRole(e.target.value)}
        >
          {ESCALATION_ROLES.map((r) => (
            <option key={r} value={r}>
              {enumLabel(tFields, "appetite.roleValue", r)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={active}
          onChange={(e) => setActive(e.target.checked)}
        />
        {tFields("appetite.active")}
      </label>
      {!scoreValid && score.trim() !== "" && (
        <p className="text-sm text-red-700">{tFields("appetite.scoreRange")}</p>
      )}
      {error && <p className="text-sm text-red-700">{error}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          {tFields("cancel")}
        </Button>
        <Button type="submit" disabled={!complete || saving}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {tFields("save")}
        </Button>
      </DialogFooter>
    </form>
  );
}
