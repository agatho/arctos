"use client";

// [OP-531] Create an architecture change request. "Create request" on the
// change request list was a button without an action, although
// POST /api/v1/eam/change-requests (admin) existed. The fields are those of
// createAcrSchema; the affected elements are chosen from the organisation's
// architecture elements (at most 100, as the schema allows).

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { useEnumLabel } from "@/lib/enum-label";

const CHANGE_TYPES = [
  "add_element",
  "remove_element",
  "modify_element",
  "add_relationship",
  "migration",
] as const;

const RISK_LEVELS = ["low", "medium", "high", "critical"] as const;

const MAX_ELEMENTS = 100;

const SELECT_CLASS = "rounded-md border border-gray-300 px-2 py-1.5 text-sm";

interface ElementOption {
  id: string;
  name: string;
}

export function ChangeRequestCreateDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (id: string) => void | Promise<void>;
}) {
  const t = useTranslations("eam");
  const label = useEnumLabel();
  const apiErrorMessage = useApiErrorMessage();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [justification, setJustification] = useState("");
  const [changeType, setChangeType] = useState("");
  const [risk, setRisk] = useState<string>("medium");
  const [cost, setCost] = useState("");
  const [deadline, setDeadline] = useState("");
  const [affected, setAffected] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const elementsQuery = useQuery<ElementOption[]>({
    queryKey: ["eam", "change-request-create", "elements"],
    enabled: open,
    queryFn: async () => {
      // Page through: the route returns at most 100 per call.
      const all: ElementOption[] = [];
      for (let offset = 0; offset < 5000; offset += 100) {
        const res = await fetch(
          `/api/v1/eam/elements?limit=100&offset=${offset}`,
        );
        if (!res.ok) throw new Error(String(res.status));
        const page = ((await res.json()).data ?? []) as ElementOption[];
        all.push(...page);
        if (page.length < 100) break;
      }
      return all;
    },
  });

  const costNumber = Number(cost);
  const costValid =
    cost.trim() === "" || (costNumber >= 0 && !isNaN(costNumber));
  const complete =
    title.trim() !== "" &&
    description.trim() !== "" &&
    changeType !== "" &&
    costValid;

  const reset = () => {
    setTitle("");
    setDescription("");
    setJustification("");
    setChangeType("");
    setRisk("medium");
    setCost("");
    setDeadline("");
    setAffected(new Set());
    setError(null);
  };

  const toggle = (id: string) =>
    setAffected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX_ELEMENTS) next.add(id);
      return next;
    });

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/eam/change-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          changeType,
          riskAssessment: risk,
          affectedElementIds: [...affected],
          ...(justification.trim()
            ? { justification: justification.trim() }
            : {}),
          ...(cost.trim() !== "" ? { costEstimate: costNumber } : {}),
          ...(deadline ? { implementationDeadline: deadline } : {}),
        }),
      });
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("changeRequests.createForm.createFailed"),
          ),
        );
        return;
      }
      const json = (await res.json()) as { data?: { id?: string } };
      reset();
      onOpenChange(false);
      if (json.data?.id) await onCreated(json.data.id);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("changeRequests.createForm.title")}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (complete && !saving) void submit();
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            {t("changeRequests.createForm.titleField")}
            <Input
              value={title}
              maxLength={500}
              required
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("changeRequests.detail.description")}
            <Textarea
              value={description}
              rows={3}
              maxLength={10000}
              required
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("changeRequests.detail.justification")}
            <Textarea
              value={justification}
              rows={2}
              maxLength={10000}
              onChange={(e) => setJustification(e.target.value)}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              {t("changeRequests.detail.changeType")}
              <select
                className={SELECT_CLASS}
                value={changeType}
                required
                onChange={(e) => setChangeType(e.target.value)}
              >
                <option value="">{t("changeRequests.detail.choose")}</option>
                {CHANGE_TYPES.map((c) => (
                  <option key={c} value={c}>
                    {t(`values.changeType.${c}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("changeRequests.createForm.risk")}
              <select
                className={SELECT_CLASS}
                value={risk}
                onChange={(e) => setRisk(e.target.value)}
              >
                {RISK_LEVELS.map((r) => (
                  <option key={r} value={r}>
                    {label("riskLevel", r)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("changeRequests.detail.costEstimate")}
              <Input
                type="number"
                min={0}
                step="0.01"
                value={cost}
                onChange={(e) => setCost(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("changeRequests.detail.deadline")}
              <Input
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
              />
            </label>
          </div>
          <fieldset className="grid gap-1 text-sm">
            <legend className="mb-1">
              {t("changeRequests.detail.affectedElements")}
            </legend>
            {elementsQuery.isError ? (
              <p role="alert" className="text-sm text-red-700">
                {t("changeRequests.createForm.elementsLoadFailed")}
              </p>
            ) : (elementsQuery.data ?? []).length === 0 ? (
              <p className="text-xs text-gray-500">
                {elementsQuery.isPending
                  ? t("changeRequests.createForm.elementsLoading")
                  : t("changeRequests.createForm.noElements")}
              </p>
            ) : (
              <div className="max-h-40 overflow-y-auto rounded-md border p-2">
                {(elementsQuery.data ?? []).map((el) => (
                  <label key={el.id} className="flex items-center gap-2 py-0.5">
                    <input
                      type="checkbox"
                      checked={affected.has(el.id)}
                      onChange={() => toggle(el.id)}
                    />
                    {el.name}
                  </label>
                ))}
              </div>
            )}
          </fieldset>
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                reset();
                onOpenChange(false);
              }}
            >
              {t("changeRequests.createForm.cancel")}
            </Button>
            <Button type="submit" disabled={!complete || saving}>
              {t("changeRequests.createForm.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
