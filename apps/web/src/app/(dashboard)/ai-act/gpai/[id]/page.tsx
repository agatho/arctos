"use client";

import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AI_GPAI_MODEL_STATUSES, AI_GPAI_MODEL_TYPES } from "@grc/shared";
import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Loader2,
  ArrowLeft,
  Save,
  AlertTriangle,
  ClipboardCheck,
} from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEnumLabel } from "@/lib/enum-label";
import { useDateFormat } from "@/lib/format-date";
import { withoutEmptyValues } from "@/lib/json-payload";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";

/**
 * [ARCTOS-FULL-2026-08-31 · OP-070] Wave 6b. Hard-wired German with
 * transliterated umlauts ("Zurueck", "Begruendung", "Faehigkeiten",
 * "Einschraenkungen", "EU-Bevollmaechtigter", "erfuellt").
 *
 * `ART56_CHECKLIST` carried the seven requirements as finished LABELS;
 * it now carries only the key. Resolution happens via a
 * template (`t(`gpai.art56.${item.key}`)`) — the form that the detector in
 * `scripts/audit-i18n-usage.mjs` knows.
 */
interface GpaiModel {
  id: string;
  name: string;
  provider: string;
  model_type: string;
  is_systemic_risk: boolean;
  systemic_risk_justification: string | null;
  training_data_summary: string | null;
  computational_resources: string | null;
  energy_consumption_kwh: number | null;
  version: string | null;
  status: string;
  capabilities_summary: string | null;
  limitations_summary: string | null;
  intended_use: string | null;
  cybersecurity_measures: string | null;
  eu_representative_name: string | null;
  eu_representative_contact: string | null;
  code_of_practice_adherence: boolean;
  code_of_practice_notes: string | null;
  incident_reporting_enabled: boolean;
  release_date: string | null;
  created_at: string;
  updated_at: string;
}

// Art. 56 Code of Practice checklist items
const ART56_CHECKLIST = [
  { key: "transparency_obligations" },
  { key: "copyright_policy" },
  { key: "risk_identification" },
  { key: "risk_mitigation" },
  { key: "incident_reporting" },
  { key: "cybersecurity_measures" },
  { key: "energy_reporting" },
] as const;

interface CodeOfPracticeData {
  adherenceDate?: string;
  checklist?: Record<string, boolean>;
  notes?: string;
}

function parseCodeOfPracticeNotes(raw: string | null): CodeOfPracticeData {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as CodeOfPracticeData;
  } catch {
    // Legacy plain-text notes — migrate gracefully
    return { notes: raw };
  }
}

function serializeCodeOfPracticeNotes(data: CodeOfPracticeData): string {
  return JSON.stringify(data);
}

const gpaiKey = (id: string) => ["ai-act", "gpai", id] as const;

function GpaiDetailInner() {
  const _router = useRouter();
  const t = useTranslations("aiAct");
  const { id } = useParams<{ id: string }>();

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `processes/[id]/ropa/page.tsx`): the form is seeded from the server
  // state, which is why it lives in a component of its own that is only
  // mounted once the data is there. A non-ok response yields
  // "not found" as before.
  const { data = null, isPending: loading } = useQuery<GpaiModel | null>({
    queryKey: gpaiKey(id),
    queryFn: async () => {
      const res = await fetch(`/api/v1/ai-act/gpai/${id}`);
      if (!res.ok) return null;
      return (await res.json()).data as GpaiModel;
    },
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="text-center py-12 text-muted-foreground">
        {t("gpai.notFound")}
      </div>
    );
  }

  return <GpaiForm id={id} initial={data} />;
}

function GpaiForm({ id, initial }: { id: string; initial: GpaiModel }) {
  const t = useTranslations("aiAct");
  const tCommon = useTranslations("common");
  const label = useEnumLabel();
  const { formatDate } = useDateFormat();
  const queryClient = useQueryClient();
  const [data, setData] = useState<GpaiModel>(initial);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<Partial<GpaiModel>>(initial);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/ai-act/gpai/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        // [OP-540] Without the null fields of the stored row, which the
        // update schema rejects (it accepts an absent field, not null).
        // A numeric column arrives as a string ("45000"); the schema wants
        // a number.
        body: JSON.stringify(
          withoutEmptyValues(
            {
              ...form,
              energy_consumption_kwh:
                form.energy_consumption_kwh == null
                  ? null
                  : Number(form.energy_consumption_kwh),
              // A date column may arrive as a full timestamp; the schema
              // takes YYYY-MM-DD.
              release_date: form.release_date?.slice(0, 10) ?? null,
            },
            { keepEmptyStrings: true },
          ),
        ),
      });
      if (res.ok) {
        const updated = (await res.json()).data as GpaiModel;
        setData(updated);
        setForm(updated);
        // Update the query cache as well, so that a remount does not take the
        // old state as its seed.
        queryClient.setQueryData(gpaiKey(id), updated);
      }
    } finally {
      setSaving(false);
    }
  };

  const set = (key: string, value: unknown) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Link
          href="/ai-act/gpai"
          className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> {t("shared.backToList")}
        </Link>
        <Button onClick={handleSave} disabled={saving}>
          {saving ? (
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          ) : (
            <Save className="h-4 w-4 mr-2" />
          )}
          {tCommon("actions.save")}
        </Button>
      </div>

      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-bold">{data.name}</h1>
        {data.is_systemic_risk && (
          <Badge className="bg-red-100 text-red-900">
            <AlertTriangle className="h-3 w-3 mr-1" /> {t("gpai.systemicRisk")}
          </Badge>
        )}
        <Badge variant="outline">{label("status", data.status)}</Badge>
      </div>

      {/* Stammdaten */}
      <Card>
        <CardHeader>
          <CardTitle>{t("shared.masterData")}</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <Label>{t("shared.name")}</Label>
            <Input
              value={form.name ?? ""}
              onChange={(e) => set("name", e.target.value)}
            />
          </div>
          <div>
            <Label>{t("systemDetail.roleOption.provider")}</Label>
            <Input
              value={form.provider ?? ""}
              onChange={(e) => set("provider", e.target.value)}
            />
          </div>
          <div>
            <Label>{t("gpai.modelType")}</Label>
            <Select
              value={form.model_type ?? "general_purpose"}
              onValueChange={(v) => set("model_type", v)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {AI_GPAI_MODEL_TYPES.map((v) => (
                  <SelectItem key={v} value={v}>
                    {t(`gpai.modelTypeOption.${v}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>{t("gpai.version")}</Label>
            <Input
              value={form.version ?? ""}
              onChange={(e) => set("version", e.target.value)}
            />
          </div>
          <div>
            <Label>{t("shared.status")}</Label>
            <Select
              value={form.status ?? "draft"}
              onValueChange={(v) => set("status", v)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {AI_GPAI_MODEL_STATUSES.map((v) => (
                  <SelectItem key={v} value={v}>
                    {t(`gpai.statusOption.${v}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>{t("gpai.releaseDate")}</Label>
            <Input
              type="date"
              value={form.release_date?.slice(0, 10) ?? ""}
              onChange={(e) => set("release_date", e.target.value || null)}
            />
          </div>
        </CardContent>
      </Card>

      {/* Systemisches Risiko (Art. 51) */}
      <Card>
        <CardHeader>
          <CardTitle>{t("gpai.systemicRiskSection")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-3">
            <Switch
              checked={form.is_systemic_risk ?? false}
              onCheckedChange={(v) => set("is_systemic_risk", v)}
            />
            <Label>{t("gpai.systemicRisk")}</Label>
          </div>
          <div>
            <Label>{t("gpai.systemicRiskJustification")}</Label>
            <Textarea
              value={form.systemic_risk_justification ?? ""}
              onChange={(e) =>
                set("systemic_risk_justification", e.target.value)
              }
              rows={3}
            />
          </div>
        </CardContent>
      </Card>

      {/* Technische Details (Art. 52-53) */}
      <Card>
        <CardHeader>
          <CardTitle>{t("gpai.technicalSection")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Label>{t("gpai.trainingData")}</Label>
            <Textarea
              value={form.training_data_summary ?? ""}
              onChange={(e) => set("training_data_summary", e.target.value)}
              rows={3}
            />
          </div>
          <div>
            <Label>{t("gpai.computationalResources")}</Label>
            <Textarea
              value={form.computational_resources ?? ""}
              onChange={(e) => set("computational_resources", e.target.value)}
              rows={2}
            />
          </div>
          <div>
            <Label>{t("gpai.energyConsumption")}</Label>
            <Input
              type="number"
              value={form.energy_consumption_kwh ?? ""}
              onChange={(e) =>
                set(
                  "energy_consumption_kwh",
                  e.target.value ? Number(e.target.value) : null,
                )
              }
            />
          </div>
          <div>
            <Label>{t("gpai.capabilities")}</Label>
            <Textarea
              value={form.capabilities_summary ?? ""}
              onChange={(e) => set("capabilities_summary", e.target.value)}
              rows={3}
            />
          </div>
          <div>
            <Label>{t("gpai.limitations")}</Label>
            <Textarea
              value={form.limitations_summary ?? ""}
              onChange={(e) => set("limitations_summary", e.target.value)}
              rows={3}
            />
          </div>
          <div>
            <Label>{t("gpai.intendedUse")}</Label>
            <Textarea
              value={form.intended_use ?? ""}
              onChange={(e) => set("intended_use", e.target.value)}
              rows={3}
            />
          </div>
          <div>
            <Label>{t("gpai.cybersecurityMeasures")}</Label>
            <Textarea
              value={form.cybersecurity_measures ?? ""}
              onChange={(e) => set("cybersecurity_measures", e.target.value)}
              rows={2}
            />
          </div>
        </CardContent>
      </Card>

      {/* EU-Vertreter (Art. 54) */}
      <Card>
        <CardHeader>
          <CardTitle>{t("gpai.euRepresentativeSection")}</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <Label>{t("gpai.euRepresentativeName")}</Label>
            <Input
              value={form.eu_representative_name ?? ""}
              onChange={(e) => set("eu_representative_name", e.target.value)}
            />
          </div>
          <div>
            <Label>{t("gpai.euRepresentativeContact")}</Label>
            <Input
              value={form.eu_representative_contact ?? ""}
              onChange={(e) => set("eu_representative_contact", e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      {/* Verhaltenskodex (Art. 56) — Code of Practice Workflow */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5" />
            {t("gpai.codeOfPracticeSection")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Adherence toggle + date */}
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-3">
              <Switch
                checked={form.code_of_practice_adherence ?? false}
                onCheckedChange={(v) => set("code_of_practice_adherence", v)}
              />
              <Label className="font-medium">
                {t("gpai.codeOfPracticeAdherence")}
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <Label className="text-sm text-muted-foreground">
                {t("gpai.adherenceDate")}
              </Label>
              <Input
                type="date"
                className="w-44"
                value={
                  parseCodeOfPracticeNotes(form.code_of_practice_notes ?? null)
                    .adherenceDate ?? ""
                }
                onChange={(e) => {
                  const existing = parseCodeOfPracticeNotes(
                    form.code_of_practice_notes ?? null,
                  );
                  set(
                    "code_of_practice_notes",
                    serializeCodeOfPracticeNotes({
                      ...existing,
                      adherenceDate: e.target.value,
                    }),
                  );
                }}
              />
            </div>
          </div>

          {/* Art. 56 Requirements Checklist */}
          <div>
            <Label className="font-medium mb-3 block">
              {t("gpai.art56Title")}
            </Label>
            <div className="space-y-3 rounded-md border p-4">
              {ART56_CHECKLIST.map((item) => {
                const copData = parseCodeOfPracticeNotes(
                  form.code_of_practice_notes ?? null,
                );
                const checked = copData.checklist?.[item.key] ?? false;
                return (
                  <div key={item.key} className="flex items-start gap-3">
                    <Checkbox
                      id={`cop-${item.key}`}
                      checked={checked}
                      onCheckedChange={(v) => {
                        const existing = parseCodeOfPracticeNotes(
                          form.code_of_practice_notes ?? null,
                        );
                        const newChecklist = {
                          ...(existing.checklist ?? {}),
                          [item.key]: !!v,
                        };
                        set(
                          "code_of_practice_notes",
                          serializeCodeOfPracticeNotes({
                            ...existing,
                            checklist: newChecklist,
                          }),
                        );
                      }}
                    />
                    <label
                      htmlFor={`cop-${item.key}`}
                      className="text-sm leading-tight cursor-pointer"
                    >
                      {t(`gpai.art56.${item.key}`)}
                    </label>
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              {(() => {
                const copData = parseCodeOfPracticeNotes(
                  form.code_of_practice_notes ?? null,
                );
                const total = ART56_CHECKLIST.length;
                const done = ART56_CHECKLIST.filter(
                  (i) => copData.checklist?.[i.key],
                ).length;
                return t("gpai.art56Progress", { done, total });
              })()}
            </p>
          </div>

          {/* Notes */}
          <div>
            <Label>{t("gpai.codeOfPracticeNotes")}</Label>
            <Textarea
              value={
                parseCodeOfPracticeNotes(form.code_of_practice_notes ?? null)
                  .notes ?? ""
              }
              onChange={(e) => {
                const existing = parseCodeOfPracticeNotes(
                  form.code_of_practice_notes ?? null,
                );
                set(
                  "code_of_practice_notes",
                  serializeCodeOfPracticeNotes({
                    ...existing,
                    notes: e.target.value,
                  }),
                );
              }}
              rows={3}
              placeholder={t("gpai.codeOfPracticeNotesPlaceholder")}
            />
          </div>
        </CardContent>
      </Card>

      {/* Metadaten */}
      <Card>
        <CardHeader>
          <CardTitle>{t("shared.metadata")}</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm text-muted-foreground">
          <div>
            <span className="font-medium text-foreground">
              {t("shared.createdAt")}
            </span>{" "}
            {formatDate(data.created_at)}
          </div>
          <div>
            <span className="font-medium text-foreground">
              {t("shared.updatedAt")}
            </span>{" "}
            {formatDate(data.updated_at)}
          </div>
          <div>
            <span className="font-medium text-foreground">
              {t("shared.id")}
            </span>{" "}
            {data.id}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function GpaiDetailPage() {
  return (
    <ModuleGate moduleKey="isms">
      <ModuleTabNav />
      <GpaiDetailInner />
    </ModuleGate>
  );
}
