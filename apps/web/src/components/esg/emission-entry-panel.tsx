"use client";

// [OP-473] Data entry for /esg/emissions: emission sources
// (POST /api/v1/esg/carbon/sources) and their activity data
// (POST /api/v1/esg/emissions). Until now neither had a form, so the
// emissions page could only ever show zeros.
// [OP-356] "Manage sources" lists every source, active or retired, and
// changes name and facility or retires / reactivates a source through
// PATCH /api/v1/esg/carbon/sources/[id].

import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { Loader2, Pencil, Plus, Settings2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ACTIVITY_UNITS } from "@/lib/esg-emissions";

interface SourceOption {
  id: string;
  scope: number;
  scope3Category: number | null;
  sourceName: string;
  sourceType: string;
  fuelType: string | null;
  facilityName: string | null;
  isActive: boolean;
}

const SOURCE_TYPES = [
  "stationary_combustion",
  "mobile_combustion",
  "process_emissions",
  "fugitive_emissions",
  "electricity",
  "district_heating",
  "business_travel",
  "commuting",
  "waste",
  "water",
  "purchased_goods",
  "other",
] as const;
type SourceType = (typeof SOURCE_TYPES)[number];

const DEFAULT_SCOPE: Record<SourceType, number> = {
  stationary_combustion: 1,
  mobile_combustion: 1,
  process_emissions: 1,
  fugitive_emissions: 1,
  electricity: 2,
  district_heating: 2,
  business_travel: 3,
  commuting: 3,
  waste: 3,
  water: 3,
  purchased_goods: 3,
  other: 3,
};

/** Fuel / variant codes of the emission factor library, per activity type. */
const FUEL_SUGGESTIONS: Partial<Record<SourceType, string[]>> = {
  stationary_combustion: ["natural_gas", "heating_oil", "lpg"],
  mobile_combustion: ["diesel", "petrol"],
  electricity: ["grid_mix"],
  district_heating: ["heat_mix"],
  business_travel: [
    "short_haul_flight",
    "long_haul_flight",
    "economy_flight",
    "business_flight",
    "train_local",
    "train_long_distance",
    "taxi",
    "hotel_night",
  ],
  commuting: ["car_average", "bus", "bicycle", "ebike"],
  waste: [
    "mixed_waste_landfill",
    "mixed_waste_incineration",
    "paper_recycling",
    "ewaste_recycling",
  ],
  water: ["water_supply", "wastewater"],
};

const QUALITIES = ["measured", "calculated", "estimated"] as const;

const inputClass =
  "w-full rounded-md border border-gray-300 px-3 py-1.5 text-sm";
const labelClass = "block text-xs font-medium text-gray-600 mb-1";

export function EmissionEntryPanel({
  year,
  onSaved,
}: {
  year: number;
  onSaved: () => Promise<unknown> | void;
}) {
  const t = useTranslations("esg");
  const [mode, setMode] = useState<"none" | "source" | "activity" | "manage">(
    "none",
  );
  const [message, setMessage] = useState<string | null>(null);

  const { data: sources = [], refetch: refetchSources } = useQuery<
    SourceOption[]
  >({
    queryKey: ["esg", "carbon", "sources"],
    queryFn: async () => {
      const res = await fetch("/api/v1/esg/carbon/sources?limit=100");
      if (!res.ok) return [];
      const json = (await res.json()) as { data?: SourceOption[] };
      return json.data ?? [];
    },
  });
  const activeSources = sources.filter((s) => s.isActive);

  const toggle = (next: "source" | "activity" | "manage") => {
    setMessage(null);
    setMode((m) => (m === next ? "none" : next));
  };

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <Button
          size="sm"
          variant={mode === "source" ? "default" : "outline"}
          onClick={() => toggle("source")}
        >
          <Plus size={14} className="mr-1" />
          {t("emissions.newSourceButton")}
        </Button>
        <Button
          size="sm"
          variant={mode === "activity" ? "default" : "outline"}
          onClick={() => toggle("activity")}
        >
          <Plus size={14} className="mr-1" />
          {t("emissions.recordButton")}
        </Button>
        <Button
          size="sm"
          variant={mode === "manage" ? "default" : "outline"}
          onClick={() => toggle("manage")}
        >
          <Settings2 size={14} className="mr-1" />
          {t("emissions.manageSourcesButton")}
        </Button>
      </div>

      {message && (
        <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
          {message}
        </p>
      )}

      {mode === "source" && (
        <SourceForm
          onCancel={() => setMode("none")}
          onError={setMessage}
          onSaved={async () => {
            await refetchSources();
            setMode("activity");
          }}
        />
      )}

      {mode === "manage" && (
        <SourceManager
          sources={sources}
          onError={setMessage}
          onChanged={async () => {
            await refetchSources();
          }}
        />
      )}

      {mode === "activity" &&
        (activeSources.length === 0 ? (
          <p className="text-sm text-gray-500">{t("emissions.noSources")}</p>
        ) : (
          <ActivityForm
            year={year}
            sources={activeSources}
            onCancel={() => setMode("none")}
            onError={setMessage}
            onSaved={async (factorResolved) => {
              setMode("none");
              setMessage(factorResolved ? null : t("emissions.factorMissing"));
              await onSaved();
            }}
          />
        ))}
    </div>
  );
}

function SourceForm({
  onCancel,
  onError,
  onSaved,
}: {
  onCancel: () => void;
  onError: (message: string | null) => void;
  onSaved: () => Promise<void>;
}) {
  const t = useTranslations("esg");
  const apiErrorMessage = useApiErrorMessage();
  const [sourceType, setSourceType] = useState<SourceType>(
    "stationary_combustion",
  );
  const [scope, setScope] = useState(1);
  const [scope3Category, setScope3Category] = useState("");
  const [sourceName, setSourceName] = useState("");
  const [fuelType, setFuelType] = useState("");
  const [facilityName, setFacilityName] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    onError(null);
    try {
      const res = await fetch("/api/v1/esg/carbon/sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope,
          scope3Category:
            scope === 3 && scope3Category ? Number(scope3Category) : undefined,
          sourceName,
          sourceType,
          fuelType: fuelType || undefined,
          facilityName: facilityName || undefined,
        }),
      });
      if (!res.ok) {
        onError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("emissions.saveFailed"),
          ),
        );
        return;
      }
      await onSaved();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-lg border border-blue-200 bg-blue-50 p-4 space-y-3"
    >
      <h3 className="text-sm font-semibold text-gray-900">
        {t("emissions.newSourceButton")}
      </h3>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        <div>
          <label className={labelClass} htmlFor="em-src-name">
            {t("emissions.form.sourceName")}
          </label>
          <input
            id="em-src-name"
            required
            maxLength={500}
            value={sourceName}
            onChange={(e) => setSourceName(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="em-src-type">
            {t("emissions.form.sourceType")}
          </label>
          <select
            id="em-src-type"
            value={sourceType}
            onChange={(e) => {
              const next = e.target.value as SourceType;
              setSourceType(next);
              setScope(DEFAULT_SCOPE[next]);
              setFuelType("");
            }}
            className={inputClass}
          >
            {SOURCE_TYPES.map((st) => (
              <option key={st} value={st}>
                {t(`emissions.sourceTypes.${st}`)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="em-src-scope">
            {t("emissions.form.scope")}
          </label>
          <select
            id="em-src-scope"
            value={scope}
            onChange={(e) => setScope(Number(e.target.value))}
            className={inputClass}
          >
            <option value={1}>{t("scopes.scope1")}</option>
            <option value={2}>{t("emissions.tabs.scope2")}</option>
            <option value={3}>{t("scopes.scope3")}</option>
          </select>
        </div>
        {scope === 3 && (
          <div>
            <label className={labelClass} htmlFor="em-src-cat">
              {t("emissions.form.scope3Category")}
            </label>
            <select
              id="em-src-cat"
              value={scope3Category}
              onChange={(e) => setScope3Category(e.target.value)}
              className={inputClass}
            >
              <option value="">{t("emissions.form.none")}</option>
              {Array.from({ length: 15 }, (_, i) => i + 1).map((c) => (
                <option key={c} value={c}>
                  C{c}
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className={labelClass} htmlFor="em-src-fuel">
            {t("emissions.form.fuelType")}
          </label>
          <input
            id="em-src-fuel"
            list="em-src-fuel-options"
            maxLength={100}
            value={fuelType}
            onChange={(e) => setFuelType(e.target.value)}
            className={inputClass}
          />
          <datalist id="em-src-fuel-options">
            {(FUEL_SUGGESTIONS[sourceType] ?? []).map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
        </div>
        <div>
          <label className={labelClass} htmlFor="em-src-facility">
            {t("emissions.form.facility")}
          </label>
          <input
            id="em-src-facility"
            maxLength={200}
            value={facilityName}
            onChange={(e) => setFacilityName(e.target.value)}
            className={inputClass}
          />
        </div>
      </div>
      <FormButtons submitting={submitting} onCancel={onCancel} />
    </form>
  );
}

function SourceManager({
  sources,
  onError,
  onChanged,
}: {
  sources: SourceOption[];
  onError: (message: string | null) => void;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations("esg");
  const apiErrorMessage = useApiErrorMessage();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [sourceName, setSourceName] = useState("");
  const [facilityName, setFacilityName] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const patch = async (id: string, body: Record<string, unknown>) => {
    setBusyId(id);
    onError(null);
    try {
      const res = await fetch(`/api/v1/esg/carbon/sources/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        onError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("emissions.saveFailed"),
          ),
        );
        return false;
      }
      await onChanged();
      return true;
    } finally {
      setBusyId(null);
    }
  };

  const startEdit = (s: SourceOption) => {
    setEditingId(s.id);
    setSourceName(s.sourceName);
    setFacilityName(s.facilityName ?? "");
  };

  const saveEdit = async (e: FormEvent, id: string) => {
    e.preventDefault();
    const ok = await patch(id, {
      sourceName,
      facilityName: facilityName.trim() === "" ? null : facilityName,
    });
    if (ok) setEditingId(null);
  };

  if (sources.length === 0) {
    return <p className="text-sm text-gray-500">{t("emissions.noSources")}</p>;
  }

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4 space-y-2">
      <h3 className="text-sm font-semibold text-gray-900">
        {t("emissions.manageSourcesButton")}
      </h3>
      <p className="text-xs text-gray-500">{t("emissions.manage.hint")}</p>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-gray-500">
            <th className="py-1 pr-2">{t("emissions.form.sourceName")}</th>
            <th className="py-1 pr-2">{t("emissions.form.facility")}</th>
            <th className="py-1 pr-2">{t("emissions.form.scope")}</th>
            <th className="py-1 pr-2">{t("emissions.form.sourceType")}</th>
            <th className="py-1 pr-2">{t("emissions.manage.status")}</th>
            <th className="py-1">
              <span className="sr-only">{t("emissions.manage.actions")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {sources.map((s) =>
            editingId === s.id ? (
              <tr key={s.id} className="border-t border-gray-100">
                <td colSpan={6} className="py-2">
                  <form
                    onSubmit={(e) => saveEdit(e, s.id)}
                    className="grid grid-cols-2 gap-3"
                  >
                    <div>
                      <label
                        className={labelClass}
                        htmlFor={`em-edit-name-${s.id}`}
                      >
                        {t("emissions.form.sourceName")}
                      </label>
                      <input
                        id={`em-edit-name-${s.id}`}
                        required
                        maxLength={500}
                        value={sourceName}
                        onChange={(e) => setSourceName(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label
                        className={labelClass}
                        htmlFor={`em-edit-facility-${s.id}`}
                      >
                        {t("emissions.form.facility")}
                      </label>
                      <input
                        id={`em-edit-facility-${s.id}`}
                        maxLength={200}
                        value={facilityName}
                        onChange={(e) => setFacilityName(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div className="col-span-2">
                      <FormButtons
                        submitting={busyId === s.id}
                        onCancel={() => setEditingId(null)}
                      />
                    </div>
                  </form>
                </td>
              </tr>
            ) : (
              <tr key={s.id} className="border-t border-gray-100">
                <td className="py-1 pr-2">{s.sourceName}</td>
                <td className="py-1 pr-2">{s.facilityName ?? "-"}</td>
                <td className="py-1 pr-2">
                  {s.scope}
                  {s.scope3Category !== null ? ` · C${s.scope3Category}` : ""}
                </td>
                <td className="py-1 pr-2">
                  {(SOURCE_TYPES as readonly string[]).includes(s.sourceType)
                    ? t(`emissions.sourceTypes.${s.sourceType}`)
                    : s.sourceType}
                </td>
                <td className="py-1 pr-2">
                  {s.isActive
                    ? t("emissions.manage.active")
                    : t("emissions.manage.retired")}
                </td>
                <td className="py-1 text-right whitespace-nowrap">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busyId !== null}
                    onClick={() => startEdit(s)}
                    aria-label={t("emissions.manage.edit")}
                  >
                    <Pencil size={14} />
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyId !== null}
                    onClick={() => patch(s.id, { isActive: !s.isActive })}
                  >
                    {busyId === s.id && (
                      <Loader2 size={14} className="mr-1 animate-spin" />
                    )}
                    {s.isActive
                      ? t("emissions.manage.retire")
                      : t("emissions.manage.reactivate")}
                  </Button>
                </td>
              </tr>
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}

function ActivityForm({
  year,
  sources,
  onCancel,
  onError,
  onSaved,
}: {
  year: number;
  sources: SourceOption[];
  onCancel: () => void;
  onError: (message: string | null) => void;
  onSaved: (factorResolved: boolean) => Promise<void>;
}) {
  const t = useTranslations("esg");
  const apiErrorMessage = useApiErrorMessage();
  const [sourceId, setSourceId] = useState("");
  const [periodStart, setPeriodStart] = useState(`${year}-01-01`);
  const [periodEnd, setPeriodEnd] = useState(`${year}-12-31`);
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState<(typeof ACTIVITY_UNITS)[number]>("kWh");
  const [dataQuality, setDataQuality] =
    useState<(typeof QUALITIES)[number]>("measured");
  const [method, setMethod] = useState<"location_based" | "market_based">(
    "location_based",
  );
  const [evidence, setEvidence] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const selected = sources.find((s) => s.id === sourceId);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    onError(null);
    try {
      const res = await fetch("/api/v1/esg/emissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceId,
          reportingPeriodStart: periodStart,
          reportingPeriodEnd: periodEnd,
          quantity: Number(quantity),
          unit,
          dataQuality,
          evidenceReference: evidence || undefined,
          computationMethod: selected?.scope === 2 ? method : undefined,
        }),
      });
      if (!res.ok) {
        onError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("emissions.saveFailed"),
          ),
        );
        return;
      }
      const json = (await res.json()) as {
        data?: { factorResolved?: boolean };
      };
      await onSaved(json.data?.factorResolved !== false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-lg border border-blue-200 bg-blue-50 p-4 space-y-3"
    >
      <h3 className="text-sm font-semibold text-gray-900">
        {t("emissions.recordButton")}
      </h3>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="col-span-2">
          <label className={labelClass} htmlFor="em-act-source">
            {t("emissions.form.source")}
          </label>
          <select
            id="em-act-source"
            required
            value={sourceId}
            onChange={(e) => setSourceId(e.target.value)}
            className={inputClass}
          >
            <option value="">{t("emissions.form.selectSource")}</option>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {`S${s.scope}${s.scope3Category ? ` C${s.scope3Category}` : ""} · ${s.sourceName}${s.fuelType ? ` (${s.fuelType})` : ""}`}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="em-act-start">
            {t("emissions.form.periodStart")}
          </label>
          <input
            id="em-act-start"
            type="date"
            required
            value={periodStart}
            onChange={(e) => setPeriodStart(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="em-act-end">
            {t("emissions.form.periodEnd")}
          </label>
          <input
            id="em-act-end"
            type="date"
            required
            value={periodEnd}
            onChange={(e) => setPeriodEnd(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="em-act-qty">
            {t("emissions.form.quantity")}
          </label>
          <input
            id="em-act-qty"
            type="number"
            min={0}
            step="any"
            required
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="em-act-unit">
            {t("emissions.form.unit")}
          </label>
          <select
            id="em-act-unit"
            value={unit}
            onChange={(e) =>
              setUnit(e.target.value as (typeof ACTIVITY_UNITS)[number])
            }
            className={inputClass}
          >
            {ACTIVITY_UNITS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="em-act-quality">
            {t("emissions.form.dataQuality")}
          </label>
          <select
            id="em-act-quality"
            value={dataQuality}
            onChange={(e) =>
              setDataQuality(e.target.value as (typeof QUALITIES)[number])
            }
            className={inputClass}
          >
            {QUALITIES.map((q) => (
              <option key={q} value={q}>
                {t(`quality.${q}`)}
              </option>
            ))}
          </select>
        </div>
        {selected?.scope === 2 && (
          <div>
            <label className={labelClass} htmlFor="em-act-method">
              {t("emissions.form.method")}
            </label>
            <select
              id="em-act-method"
              value={method}
              onChange={(e) =>
                setMethod(e.target.value as "location_based" | "market_based")
              }
              className={inputClass}
            >
              <option value="location_based">
                {t("emissions.form.locationBased")}
              </option>
              <option value="market_based">
                {t("emissions.form.marketBased")}
              </option>
            </select>
          </div>
        )}
        <div className="col-span-2">
          <label className={labelClass} htmlFor="em-act-evidence">
            {t("emissions.form.evidence")}
          </label>
          <input
            id="em-act-evidence"
            maxLength={2000}
            value={evidence}
            onChange={(e) => setEvidence(e.target.value)}
            className={inputClass}
          />
        </div>
      </div>
      <FormButtons submitting={submitting} onCancel={onCancel} />
    </form>
  );
}

function FormButtons({
  submitting,
  onCancel,
}: {
  submitting: boolean;
  onCancel: () => void;
}) {
  const t = useTranslations("esg");
  return (
    <div className="flex gap-2">
      <Button size="sm" type="submit" disabled={submitting}>
        {submitting ? (
          <Loader2 size={14} className="animate-spin" />
        ) : (
          t("save")
        )}
      </Button>
      <Button variant="outline" size="sm" type="button" onClick={onCancel}>
        {t("cancel")}
      </Button>
    </div>
  );
}
