"use client";

// [OP-356] Financial and impact score thresholds of a materiality year:
// an IRO whose score reaches either threshold is material. Read from and
// written to /api/v1/esg/materiality/[year]/thresholds; a change re-evaluates
// the year's IROs on the server, so the IRO list is reloaded afterwards.

import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2, SlidersHorizontal } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface Thresholds {
  financialThreshold: number;
  impactThreshold: number;
}

interface Props {
  year: string;
  /** False once the assessment is completed: the thresholds are then locked. */
  editable: boolean;
  onChanged: () => Promise<void> | void;
}

export function MaterialityThresholdPanel({
  year,
  editable,
  onChanged,
}: Props) {
  const t = useTranslations("esgAdvanced");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const url = `/api/v1/esg/materiality/${year}/thresholds`;
  const { data, refetch } = useQuery<Thresholds | null>({
    queryKey: ["esg", "materiality", year, "thresholds"],
    queryFn: async () => {
      const res = await fetch(url);
      if (!res.ok) return null;
      return ((await res.json()) as { data: Thresholds }).data;
    },
  });

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          financialThreshold: Number(form.get("financialThreshold")),
          impactThreshold: Number(form.get("impactThreshold")),
        }),
      });
      if (!res.ok) {
        setError(t("materiality.thresholdPanel.saveFailed"));
        return;
      }
      const json = (await res.json()) as {
        data: { iroCount: number; materialCount: number };
      };
      setInfo(
        t("materiality.thresholdPanel.saved", {
          material: json.data.materialCount,
          total: json.data.iroCount,
        }),
      );
      setEditing(false);
      await refetch();
      await onChanged();
    } catch {
      setError(t("materiality.thresholdPanel.saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="rounded-lg border border-gray-200 bg-white p-6 space-y-3"
      aria-labelledby="threshold-panel-title"
    >
      <div className="flex items-center justify-between gap-2">
        <h2
          id="threshold-panel-title"
          className="text-base font-semibold text-gray-900 flex items-center gap-2"
        >
          <SlidersHorizontal size={16} className="text-blue-600" />
          {t("materiality.thresholdPanel.title")}
        </h2>
        {editable && !editing && data && (
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            {t("materiality.thresholdPanel.change")}
          </Button>
        )}
      </div>
      <p className="text-sm text-gray-500">
        {t("materiality.thresholdPanel.hint")}
      </p>
      {error && (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      )}
      {info && (
        <p className="text-sm text-green-700" role="status">
          {info}
        </p>
      )}
      {data && !editing && (
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-gray-500">
              {t("materiality.thresholdPanel.financial")}
            </dt>
            <dd className="font-medium text-gray-900">
              {data.financialThreshold}
            </dd>
          </div>
          <div>
            <dt className="text-gray-500">
              {t("materiality.thresholdPanel.impact")}
            </dt>
            <dd className="font-medium text-gray-900">
              {data.impactThreshold}
            </dd>
          </div>
        </dl>
      )}
      {data && editing && (
        <form
          onSubmit={submit}
          aria-label={t("materiality.thresholdPanel.title")}
          className="grid gap-3 md:grid-cols-3 items-end"
        >
          <div className="space-y-1">
            <Label htmlFor="threshold-financial">
              {t("materiality.thresholdPanel.financial")}
            </Label>
            <Input
              id="threshold-financial"
              name="financialThreshold"
              type="number"
              min={0}
              max={100}
              step={1}
              required
              defaultValue={data.financialThreshold}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="threshold-impact">
              {t("materiality.thresholdPanel.impact")}
            </Label>
            <Input
              id="threshold-impact"
              name="impactThreshold"
              type="number"
              min={0}
              max={100}
              step={1}
              required
              defaultValue={data.impactThreshold}
            />
          </div>
          <div className="flex gap-2">
            <Button size="sm" type="submit" disabled={busy}>
              {busy && <Loader2 size={14} className="mr-1 animate-spin" />}
              {t("materiality.thresholdPanel.save")}
            </Button>
            <Button
              size="sm"
              type="button"
              variant="outline"
              onClick={() => setEditing(false)}
            >
              {t("materiality.thresholdPanel.cancel")}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
