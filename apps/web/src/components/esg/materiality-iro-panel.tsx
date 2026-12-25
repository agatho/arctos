"use client";

// [OP-536] IROs (impacts, risks, opportunities) of a materiality year:
// list, create, edit and delete through /api/v1/esg/materiality/[year]/iro.
// Material risks can be handed to the ERM register through POST
// /api/v1/esg/erm-sync, which reads the same rows.

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  ArrowRight,
  Loader2,
  Pencil,
  Plus,
  Shield,
  Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface MaterialityIroItem {
  id: string;
  esrsTopic: string;
  iroType: string;
  title: string;
  description?: string | null;
  valueChainStage?: string | null;
  timeHorizon?: string | null;
  financialMagnitude?: string | null;
  financialLikelihood?: string | null;
  impactScale?: string | null;
  impactScope?: string | null;
  impactIrremediable?: string | null;
  isPositiveImpact?: boolean | null;
  financialMaterialityScore: number | null;
  impactMaterialityScore: number | null;
  isMaterial: boolean | null;
  ermRiskId: string | null;
  ermSyncedAt: string | null;
}

const ESRS_TOPIC_KEYS = [
  "E1",
  "E2",
  "E3",
  "E4",
  "E5",
  "S1",
  "S2",
  "S3",
  "S4",
  "G1",
  "G2",
] as const;
const IRO_TYPES = ["impact", "risk", "opportunity"] as const;

/** The optional enum fields of an IRO and their values (createIroSchema). */
const ENUM_FIELDS = {
  valueChainStage: ["own_operations", "upstream", "downstream"],
  timeHorizon: ["short_term", "medium_term", "long_term"],
  financialMagnitude: ["low", "medium", "high", "very_high"],
  financialLikelihood: ["remote", "possible", "likely", "very_likely"],
  impactScale: ["limited", "moderate", "significant", "widespread"],
  impactScope: ["limited", "moderate", "deep", "fundamental"],
  impactIrremediable: ["reversible", "partially_reversible", "irremediable"],
} as const;
type EnumField = keyof typeof ENUM_FIELDS;
const ENUM_FIELD_KEYS = Object.keys(ENUM_FIELDS) as EnumField[];

const SELECT_CLASS =
  "h-9 w-full rounded-md border border-gray-300 bg-white px-2 text-sm";

interface Props {
  year: string;
  items: MaterialityIroItem[];
  /** False once the assessment is completed: the IROs are then locked. */
  editable: boolean;
  onChanged: () => Promise<void> | void;
}

export function MaterialityIroPanel({
  year,
  items,
  editable,
  onChanged,
}: Props) {
  const t = useTranslations("esgAdvanced");
  const [editing, setEditing] = useState<MaterialityIroItem | "new" | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncInfo, setSyncInfo] = useState<string | null>(null);

  const base = `/api/v1/esg/materiality/${year}/iro`;

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {
      esrsTopic: String(data.get("esrsTopic")),
      iroType: String(data.get("iroType")),
      title: String(data.get("title") ?? "").trim(),
      description: String(data.get("description") ?? ""),
      isPositiveImpact: data.get("isPositiveImpact") === "on",
    };
    for (const field of ENUM_FIELD_KEYS) {
      const v = String(data.get(field) ?? "");
      if (v) body[field] = v;
    }
    for (const field of [
      "financialMaterialityScore",
      "impactMaterialityScore",
    ]) {
      const v = String(data.get(field) ?? "");
      if (v !== "") body[field] = Number(v);
    }
    setBusy(true);
    setError(null);
    try {
      const res =
        editing === "new"
          ? await fetch(base, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            })
          : await fetch(`${base}/${editing?.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            });
      if (!res.ok) {
        setError(t("materiality.iroPanel.saveFailed"));
        return;
      }
      setEditing(null);
      await onChanged();
    } catch {
      setError(t("materiality.iroPanel.saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (item: MaterialityIroItem) => {
    if (
      !confirm(t("materiality.iroPanel.deleteConfirm", { title: item.title }))
    )
      return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${base}/${item.id}`, { method: "DELETE" });
      if (!res.ok) {
        setError(t("materiality.iroPanel.deleteFailed"));
        return;
      }
      await onChanged();
    } catch {
      setError(t("materiality.iroPanel.deleteFailed"));
    } finally {
      setBusy(false);
    }
  };

  const syncErm = async () => {
    setBusy(true);
    setError(null);
    setSyncInfo(null);
    try {
      const res = await fetch("/api/v1/esg/erm-sync", { method: "POST" });
      if (!res.ok) {
        setError(t("materiality.iroPanel.syncFailed"));
        return;
      }
      const json = (await res.json()) as { data?: { syncedCount?: number } };
      setSyncInfo(
        t("materiality.iroPanel.synced", {
          count: json.data?.syncedCount ?? 0,
        }),
      );
      await onChanged();
    } catch {
      setError(t("materiality.iroPanel.syncFailed"));
    } finally {
      setBusy(false);
    }
  };

  const current = editing !== null && editing !== "new" ? editing : null;
  const hasPendingRisk = items.some(
    (i) => i.iroType === "risk" && i.isMaterial && !i.ermRiskId,
  );

  return (
    <section
      className="rounded-lg border border-gray-200 bg-white p-6 space-y-4"
      aria-labelledby="iro-panel-title"
    >
      <div className="flex items-center justify-between gap-2">
        <h2
          id="iro-panel-title"
          className="text-base font-semibold text-gray-900 flex items-center gap-2"
        >
          <Shield size={16} className="text-blue-600" />
          {t("materiality.iroPanel.title")}
        </h2>
        <div className="flex gap-2">
          {hasPendingRisk && (
            <Button
              size="sm"
              variant="outline"
              onClick={syncErm}
              disabled={busy}
            >
              <ArrowRight size={14} className="mr-1" />
              {t("materiality.iroPanel.syncErm")}
            </Button>
          )}
          {editable && editing === null && (
            <Button size="sm" onClick={() => setEditing("new")}>
              <Plus size={14} className="mr-1" />
              {t("materiality.iroPanel.add")}
            </Button>
          )}
        </div>
      </div>

      {!editable && (
        <p className="text-sm text-gray-500">
          {t("materiality.iroPanel.locked")}
        </p>
      )}
      {error && (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      )}
      {syncInfo && (
        <p className="text-sm text-green-700" role="status">
          {syncInfo}
        </p>
      )}

      {editing !== null && (
        <form
          key={current?.id ?? "new"}
          onSubmit={submit}
          aria-label={t("materiality.iroPanel.formTitle")}
          className="grid gap-3 md:grid-cols-3 rounded-md border border-gray-100 bg-gray-50 p-4"
        >
          <div className="space-y-1">
            <Label htmlFor="iro-esrsTopic">
              {t("materiality.iroPanel.esrsTopic")}
            </Label>
            <select
              id="iro-esrsTopic"
              name="esrsTopic"
              defaultValue={current?.esrsTopic ?? "E1"}
              className={SELECT_CLASS}
            >
              {ESRS_TOPIC_KEYS.map((k) => (
                <option key={k} value={k}>
                  {k} – {t(`materiality.esrsTopics.${k}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="iro-iroType">
              {t("materiality.iroPanel.iroType")}
            </Label>
            <select
              id="iro-iroType"
              name="iroType"
              defaultValue={current?.iroType ?? "risk"}
              className={SELECT_CLASS}
            >
              {IRO_TYPES.map((k) => (
                <option key={k} value={k}>
                  {t(`materiality.iroTypes.${k}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="iro-title">
              {t("materiality.iroPanel.titleField")}
            </Label>
            <Input
              id="iro-title"
              name="title"
              required
              maxLength={500}
              defaultValue={current?.title ?? ""}
            />
          </div>
          <div className="space-y-1 md:col-span-3">
            <Label htmlFor="iro-description">
              {t("materiality.iroPanel.description")}
            </Label>
            <textarea
              id="iro-description"
              name="description"
              maxLength={10000}
              rows={2}
              defaultValue={current?.description ?? ""}
              className="w-full rounded-md border border-gray-300 bg-white px-2 py-1 text-sm"
            />
          </div>
          {ENUM_FIELD_KEYS.map((field) => (
            <div key={field} className="space-y-1">
              <Label htmlFor={`iro-${field}`}>
                {t(`materiality.iroPanel.fields.${field}`)}
              </Label>
              <select
                id={`iro-${field}`}
                name={field}
                defaultValue={current?.[field] ?? ""}
                className={SELECT_CLASS}
              >
                <option value="">{t("materiality.iroPanel.notSet")}</option>
                {ENUM_FIELDS[field].map((v) => (
                  <option key={v} value={v}>
                    {t(`materiality.iroPanel.values.${field}.${v}`)}
                  </option>
                ))}
              </select>
            </div>
          ))}
          <div className="space-y-1">
            <Label htmlFor="iro-financialMaterialityScore">
              {t("materiality.iroPanel.financialScore")}
            </Label>
            <Input
              id="iro-financialMaterialityScore"
              name="financialMaterialityScore"
              type="number"
              min={0}
              max={100}
              step={1}
              defaultValue={current?.financialMaterialityScore ?? ""}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="iro-impactMaterialityScore">
              {t("materiality.iroPanel.impactScore")}
            </Label>
            <Input
              id="iro-impactMaterialityScore"
              name="impactMaterialityScore"
              type="number"
              min={0}
              max={100}
              step={1}
              defaultValue={current?.impactMaterialityScore ?? ""}
            />
          </div>
          <div className="flex items-center gap-2 pt-6">
            <input
              id="iro-isPositiveImpact"
              name="isPositiveImpact"
              type="checkbox"
              defaultChecked={current?.isPositiveImpact ?? false}
            />
            <Label htmlFor="iro-isPositiveImpact">
              {t("materiality.iroPanel.positiveImpact")}
            </Label>
          </div>
          <div className="md:col-span-3 flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setEditing(null)}
            >
              {t("materiality.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={busy}>
              {busy && <Loader2 size={14} className="mr-1 animate-spin" />}
              {t("materiality.iroPanel.save")}
            </Button>
          </div>
        </form>
      )}

      {items.length === 0 ? (
        <p className="text-sm text-gray-400 py-4 text-center">
          {t("materiality.iroPanel.empty")}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-3 py-2 text-left text-xs font-medium text-gray-500">
                  {t("materiality.iroPanel.esrsTopic")}
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-gray-500">
                  {t("materiality.iroPanel.iroType")}
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-gray-500">
                  {t("materiality.iroPanel.titleField")}
                </th>
                <th className="px-3 py-2 text-right text-xs font-medium text-gray-500">
                  {t("materiality.iroPanel.financialScore")}
                </th>
                <th className="px-3 py-2 text-right text-xs font-medium text-gray-500">
                  {t("materiality.iroPanel.impactScore")}
                </th>
                <th className="px-3 py-2 text-center text-xs font-medium text-gray-500">
                  {t("materiality.isMaterial")}
                </th>
                <th className="px-3 py-2 text-center text-xs font-medium text-gray-500">
                  {t("materiality.iroPanel.ermStatus")}
                </th>
                {editable && (
                  <th className="px-3 py-2 text-right text-xs font-medium text-gray-500">
                    {t("materiality.iroPanel.actions")}
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="px-3 py-2">
                    <Badge variant="outline" className="text-[10px]">
                      {item.esrsTopic}
                    </Badge>
                  </td>
                  <td className="px-3 py-2">
                    {(IRO_TYPES as readonly string[]).includes(item.iroType)
                      ? t(`materiality.iroTypes.${item.iroType}`)
                      : item.iroType}
                  </td>
                  <td className="px-3 py-2 font-medium text-gray-900">
                    {item.title}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {item.financialMaterialityScore ?? "-"}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {item.impactMaterialityScore ?? "-"}
                  </td>
                  <td className="px-3 py-2 text-center">
                    {item.isMaterial
                      ? t("materiality.iroPanel.yes")
                      : t("materiality.iroPanel.no")}
                  </td>
                  <td className="px-3 py-2 text-center">
                    {item.iroType !== "risk"
                      ? "-"
                      : item.ermRiskId
                        ? t("materiality.iroPanel.inErm")
                        : t("materiality.iroPanel.notInErm")}
                  </td>
                  {editable && (
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t("materiality.iroPanel.edit", {
                          title: item.title,
                        })}
                        onClick={() => setEditing(item)}
                        disabled={busy}
                      >
                        <Pencil size={14} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t("materiality.iroPanel.delete", {
                          title: item.title,
                        })}
                        onClick={() => remove(item)}
                        disabled={busy}
                      >
                        <Trash2 size={14} />
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
