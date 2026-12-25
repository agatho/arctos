"use client";

// [OP-536] Stakeholder engagements of a materiality year: list, create, edit
// and delete through /api/v1/esg/materiality/[year]/engagements. An
// engagement can name the IROs of the same year it informed.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Pencil, Plus, Trash2, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDateFormat } from "@/lib/format-date";
import type { MaterialityIroItem } from "@/components/esg/materiality-iro-panel";

export interface MaterialityEngagementItem {
  id: string;
  stakeholderGroup: string;
  engagementMethod: string;
  keyConcerns: string | null;
  participantCount: number | null;
  engagementDate: string | null;
  linkedIroIds: string[] | null;
}

const STAKEHOLDER_GROUPS = [
  "employees",
  "customers",
  "suppliers",
  "communities",
  "investors",
  "regulators",
  "ngos",
] as const;
const ENGAGEMENT_METHODS = [
  "survey",
  "interview",
  "workshop",
  "panel",
  "written_consultation",
] as const;

const SELECT_CLASS =
  "h-9 w-full rounded-md border border-gray-300 bg-white px-2 text-sm";

interface Props {
  year: string;
  items: MaterialityEngagementItem[];
  iros: MaterialityIroItem[];
  editable: boolean;
  onChanged: () => Promise<void> | void;
}

export function MaterialityEngagementPanel({
  year,
  items,
  iros,
  editable,
  onChanged,
}: Props) {
  const t = useTranslations("esgAdvanced");
  const { formatDate } = useDateFormat();
  const [editing, setEditing] = useState<
    MaterialityEngagementItem | "new" | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const base = `/api/v1/esg/materiality/${year}/engagements`;
  const iroTitle = new Map(iros.map((i) => [i.id, i.title]));
  const current = editing !== null && editing !== "new" ? editing : null;

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {
      stakeholderGroup: String(data.get("stakeholderGroup")),
      engagementMethod: String(data.get("engagementMethod")),
      keyConcerns: String(data.get("keyConcerns") ?? ""),
      linkedIroIds: data.getAll("linkedIroIds").map(String),
    };
    const count = String(data.get("participantCount") ?? "");
    if (count !== "") body.participantCount = Number(count);
    const date = String(data.get("engagementDate") ?? "");
    if (date) body.engagementDate = date;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(current ? `${base}/${current.id}` : base, {
        method: current ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setError(t("materiality.engagementPanel.saveFailed"));
        return;
      }
      setEditing(null);
      await onChanged();
    } catch {
      setError(t("materiality.engagementPanel.saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (item: MaterialityEngagementItem) => {
    if (!confirm(t("materiality.engagementPanel.deleteConfirm"))) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${base}/${item.id}`, { method: "DELETE" });
      if (!res.ok) {
        setError(t("materiality.engagementPanel.deleteFailed"));
        return;
      }
      await onChanged();
    } catch {
      setError(t("materiality.engagementPanel.deleteFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="rounded-lg border border-gray-200 bg-white p-6 space-y-4"
      aria-labelledby="engagement-panel-title"
    >
      <div className="flex items-center justify-between gap-2">
        <h2
          id="engagement-panel-title"
          className="text-base font-semibold text-gray-900 flex items-center gap-2"
        >
          <Users size={16} className="text-blue-600" />
          {t("materiality.stakeholder")}
        </h2>
        {editable && editing === null && (
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus size={14} className="mr-1" />
            {t("materiality.engagementPanel.add")}
          </Button>
        )}
      </div>

      {error && (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      )}

      {editing !== null && (
        <form
          key={current?.id ?? "new"}
          onSubmit={submit}
          aria-label={t("materiality.engagementPanel.formTitle")}
          className="grid gap-3 md:grid-cols-3 rounded-md border border-gray-100 bg-gray-50 p-4"
        >
          <div className="space-y-1">
            <Label htmlFor="eng-stakeholderGroup">
              {t("materiality.engagementPanel.group")}
            </Label>
            <select
              id="eng-stakeholderGroup"
              name="stakeholderGroup"
              defaultValue={current?.stakeholderGroup ?? "employees"}
              className={SELECT_CLASS}
            >
              {STAKEHOLDER_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {t(`materiality.engagementPanel.groups.${g}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="eng-engagementMethod">
              {t("materiality.engagementPanel.method")}
            </Label>
            <select
              id="eng-engagementMethod"
              name="engagementMethod"
              defaultValue={current?.engagementMethod ?? "survey"}
              className={SELECT_CLASS}
            >
              {ENGAGEMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {t(`materiality.engagementPanel.methods.${m}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="eng-engagementDate">
              {t("materiality.engagementPanel.date")}
            </Label>
            <Input
              id="eng-engagementDate"
              name="engagementDate"
              type="date"
              defaultValue={current?.engagementDate ?? ""}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="eng-participantCount">
              {t("materiality.engagementPanel.participants")}
            </Label>
            <Input
              id="eng-participantCount"
              name="participantCount"
              type="number"
              min={0}
              step={1}
              defaultValue={current?.participantCount ?? ""}
            />
          </div>
          <div className="space-y-1 md:col-span-2">
            <Label htmlFor="eng-keyConcerns">
              {t("materiality.engagementPanel.concerns")}
            </Label>
            <textarea
              id="eng-keyConcerns"
              name="keyConcerns"
              maxLength={5000}
              rows={2}
              defaultValue={current?.keyConcerns ?? ""}
              className="w-full rounded-md border border-gray-300 bg-white px-2 py-1 text-sm"
            />
          </div>
          {iros.length > 0 && (
            <fieldset className="md:col-span-3 space-y-1">
              <legend className="text-sm font-medium">
                {t("materiality.engagementPanel.linkedIros")}
              </legend>
              {iros.map((iro) => (
                <label key={iro.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="linkedIroIds"
                    value={iro.id}
                    defaultChecked={
                      current?.linkedIroIds?.includes(iro.id) ?? false
                    }
                  />
                  {iro.esrsTopic} · {iro.title}
                </label>
              ))}
            </fieldset>
          )}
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
              {t("materiality.engagementPanel.save")}
            </Button>
          </div>
        </form>
      )}

      {items.length === 0 ? (
        <p className="text-sm text-gray-400 py-4 text-center">
          {t("materiality.engagementPanel.empty")}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-3 py-2 text-left text-xs font-medium text-gray-500">
                  {t("materiality.engagementPanel.group")}
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-gray-500">
                  {t("materiality.engagementPanel.method")}
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-gray-500">
                  {t("materiality.engagementPanel.date")}
                </th>
                <th className="px-3 py-2 text-right text-xs font-medium text-gray-500">
                  {t("materiality.engagementPanel.participants")}
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-gray-500">
                  {t("materiality.engagementPanel.concerns")}
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-gray-500">
                  {t("materiality.engagementPanel.linkedIros")}
                </th>
                {editable && (
                  <th className="px-3 py-2 text-right text-xs font-medium text-gray-500">
                    {t("materiality.iroPanel.actions")}
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {items.map((item) => {
                const group = (
                  STAKEHOLDER_GROUPS as readonly string[]
                ).includes(item.stakeholderGroup)
                  ? t(
                      `materiality.engagementPanel.groups.${item.stakeholderGroup}`,
                    )
                  : item.stakeholderGroup;
                return (
                  <tr key={item.id}>
                    <td className="px-3 py-2 font-medium text-gray-900">
                      {group}
                    </td>
                    <td className="px-3 py-2">
                      {(ENGAGEMENT_METHODS as readonly string[]).includes(
                        item.engagementMethod,
                      )
                        ? t(
                            `materiality.engagementPanel.methods.${item.engagementMethod}`,
                          )
                        : item.engagementMethod}
                    </td>
                    <td className="px-3 py-2">
                      {item.engagementDate
                        ? formatDate(item.engagementDate)
                        : "-"}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {item.participantCount ?? "-"}
                    </td>
                    <td className="px-3 py-2 text-gray-600">
                      {item.keyConcerns || "-"}
                    </td>
                    <td className="px-3 py-2 text-gray-600">
                      {(item.linkedIroIds ?? [])
                        .map((id) => iroTitle.get(id))
                        .filter(Boolean)
                        .join(", ") || "-"}
                    </td>
                    {editable && (
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t("materiality.engagementPanel.edit", {
                            group,
                          })}
                          onClick={() => setEditing(item)}
                          disabled={busy}
                        >
                          <Pencil size={14} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t("materiality.engagementPanel.delete", {
                            group,
                          })}
                          onClick={() => remove(item)}
                          disabled={busy}
                        >
                          <Trash2 size={14} />
                        </Button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
