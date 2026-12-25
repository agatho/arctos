"use client";

// [OP-422] Texts were hard-coded (the default locale is English); they come from `processGrc.ropaPage` now.

import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Save, AlertTriangle } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";

interface RopaProfile {
  isProcessingActivity: boolean;
  processingPurpose: string | null;
  legalBasis: string | null;
  legalBasisDetail: string | null;
  dataSubjectCategories: string[] | null;
  personalDataCategories: string[] | null;
  specialCategories: string[] | null;
  recipients: string[] | null;
  thirdCountryTransfers: boolean;
  thirdCountrySafeguards: string | null;
  retentionPeriodDescription: string | null;
  retentionPeriodMonths: number | null;
  tomDescription: string | null;
  requiresDpia: boolean;
  dpiaTriggerReason: string | null;
}

const empty: RopaProfile = {
  isProcessingActivity: false,
  processingPurpose: "",
  legalBasis: null,
  legalBasisDetail: "",
  dataSubjectCategories: [],
  personalDataCategories: [],
  specialCategories: [],
  recipients: [],
  thirdCountryTransfers: false,
  thirdCountrySafeguards: "",
  retentionPeriodDescription: "",
  retentionPeriodMonths: null,
  tomDescription: "",
  requiresDpia: false,
  dpiaTriggerReason: "",
};

const LEGAL_BASES = [
  "consent",
  "contract",
  "legal_obligation",
  "vital_interest",
  "public_interest",
  "legitimate_interest",
] as const;

function csvField(v: string[] | null | undefined): string {
  return (v ?? []).join(", ");
}

function parseCsv(s: string): string[] {
  return s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

// [Wave 7b · OP-080, Shape A] The page made its fetch in an effect and
// wrote the result and loading state back synchronously with
// `setProfile`/`setLoading` (`react-hooks/set-state-in-effect`). The fetch
// now lives in `@tanstack/react-query` — the resolution intended for
// exactly this shape.
//
// In the process the form has moved into its own component. This is not
// incidental: the server state is the SEED of the form, not its content (the
// route sets `requiresDpia` itself, see the card's description). A separate
// component that is MOUNTED with the loaded state needs no mirroring
// effect for this — React sets the initial value on mount.
export default function RopaProfilePage() {
  const params = useParams<{ id: string }>();
  const processId = params?.id ?? "";

  const { data, isPending, refetch } = useQuery<RopaProfile>({
    queryKey: ["processes", processId, "ropa-profile"],
    enabled: processId !== "",
    queryFn: async () => {
      const resp = await fetch(`/api/v1/processes/${processId}/ropa-profile`);
      if (!resp.ok) return empty;
      const j = await resp.json();
      return j.data ? { ...empty, ...j.data } : empty;
    },
  });

  // The key is incremented ONLY after a successful save, not on every
  // fetch. Otherwise a background fetch would pull the form out from under
  // the user.
  const [seedVersion, setSeedVersion] = useState(0);

  // Without an `id` in the URL the query fetches nothing; `isPending` would
  // then stay true permanently and the page would show the spinner forever.
  if (processId !== "" && isPending) {
    return (
      <Loader2 className="mx-auto mt-12 h-6 w-6 animate-spin text-muted-foreground" />
    );
  }

  return (
    <RopaProfileForm
      key={seedVersion}
      processId={processId}
      initial={data ?? empty}
      onSaved={async () => {
        await refetch();
        setSeedVersion((v) => v + 1);
      }}
    />
  );
}

function RopaProfileForm({
  processId,
  initial,
  onSaved,
}: {
  processId: string;
  initial: RopaProfile;
  onSaved: () => Promise<void>;
}) {
  const t = useTranslations("processGrc.ropaPage");
  const apiErrorMessage = useApiErrorMessage();
  const [profile, setProfile] = useState<RopaProfile>(initial);
  const [saving, setSaving] = useState(false);

  const save = useCallback(async () => {
    setSaving(true);
    const resp = await fetch(`/api/v1/processes/${processId}/ropa-profile`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(profile),
    });
    if (resp.ok) {
      toast.success(t("saved"));
      await onSaved();
    } else {
      toast.error(
        apiErrorMessage(await apiErrorFromResponse(resp), t("saveFailed")),
      );
    }
    setSaving(false);
  }, [processId, profile, onSaved, t, apiErrorMessage]);

  return (
    <ModuleGate moduleKey="bpm">
      <div className="space-y-4 p-4">
        <Link
          href={`/processes/${processId}`}
          className="inline-flex items-center text-sm text-muted-foreground hover:underline"
        >
          <ArrowLeft className="mr-1 h-4 w-4" /> {t("back")}
        </Link>

        <Card>
          <CardHeader>
            <CardTitle>{t("title")}</CardTitle>
            <CardDescription>{t("description")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-2">
              <Switch
                checked={profile.isProcessingActivity}
                onCheckedChange={(v) =>
                  setProfile({ ...profile, isProcessingActivity: v })
                }
              />
              <Label>{t("isProcessingActivity")}</Label>
            </div>

            {profile.isProcessingActivity && (
              <>
                <Field label={t("fields.processingPurpose")}>
                  <Textarea
                    value={profile.processingPurpose ?? ""}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        processingPurpose: e.target.value,
                      })
                    }
                  />
                </Field>

                <Field label={t("fields.legalBasis")}>
                  <Select
                    value={profile.legalBasis ?? ""}
                    onValueChange={(v) =>
                      setProfile({ ...profile, legalBasis: v })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t("legalBasisPlaceholder")} />
                    </SelectTrigger>
                    <SelectContent>
                      {LEGAL_BASES.map((v) => (
                        <SelectItem key={v} value={v}>
                          {t(`legalBasis.${v}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                <Field label={t("fields.legalBasisDetail")}>
                  <Textarea
                    value={profile.legalBasisDetail ?? ""}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        legalBasisDetail: e.target.value,
                      })
                    }
                  />
                </Field>

                <Field label={t("fields.dataSubjectCategories")}>
                  <Input
                    value={csvField(profile.dataSubjectCategories)}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        dataSubjectCategories: parseCsv(e.target.value),
                      })
                    }
                  />
                </Field>

                <Field label={t("fields.personalDataCategories")}>
                  <Input
                    value={csvField(profile.personalDataCategories)}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        personalDataCategories: parseCsv(e.target.value),
                      })
                    }
                  />
                </Field>

                <Field label={t("fields.specialCategories")}>
                  <Input
                    value={csvField(profile.specialCategories)}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        specialCategories: parseCsv(e.target.value),
                      })
                    }
                  />
                </Field>

                <Field label={t("fields.recipients")}>
                  <Input
                    value={csvField(profile.recipients)}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        recipients: parseCsv(e.target.value),
                      })
                    }
                  />
                </Field>

                <div className="flex items-center gap-2">
                  <Switch
                    checked={profile.thirdCountryTransfers}
                    onCheckedChange={(v) =>
                      setProfile({ ...profile, thirdCountryTransfers: v })
                    }
                  />
                  <Label>{t("thirdCountryTransfers")}</Label>
                </div>

                {profile.thirdCountryTransfers && (
                  <Field label={t("fields.thirdCountrySafeguards")}>
                    <Textarea
                      value={profile.thirdCountrySafeguards ?? ""}
                      onChange={(e) =>
                        setProfile({
                          ...profile,
                          thirdCountrySafeguards: e.target.value,
                        })
                      }
                    />
                  </Field>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <Field label={t("fields.retentionPeriodDescription")}>
                    <Input
                      value={profile.retentionPeriodDescription ?? ""}
                      onChange={(e) =>
                        setProfile({
                          ...profile,
                          retentionPeriodDescription: e.target.value,
                        })
                      }
                    />
                  </Field>
                  <Field label={t("fields.retentionPeriodMonths")}>
                    <Input
                      type="number"
                      value={profile.retentionPeriodMonths ?? ""}
                      onChange={(e) =>
                        setProfile({
                          ...profile,
                          retentionPeriodMonths: e.target.value
                            ? parseInt(e.target.value, 10)
                            : null,
                        })
                      }
                    />
                  </Field>
                </div>

                <Field label={t("fields.tomDescription")}>
                  <Textarea
                    value={profile.tomDescription ?? ""}
                    onChange={(e) =>
                      setProfile({ ...profile, tomDescription: e.target.value })
                    }
                  />
                </Field>

                {(profile.specialCategories?.length ?? 0) > 0 ||
                profile.thirdCountryTransfers ? (
                  <div className="flex items-start gap-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm">
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                    <div>
                      <strong>{t("dpiaHint.title")}</strong>{" "}
                      {t("dpiaHint.body")}
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </CardContent>
        </Card>

        <div className="flex justify-end">
          <Button onClick={save} disabled={saving}>
            {saving ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Save className="mr-2 h-4 w-4" />
            )}
            {t("saveProfile")}
          </Button>
        </div>
      </div>
    </ModuleGate>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <Label className="mb-1 block">{label}</Label>
      {children}
    </div>
  );
}
