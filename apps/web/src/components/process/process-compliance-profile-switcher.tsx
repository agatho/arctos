"use client";
// [OP-423] Texts were hard-coded (the default locale is English); they come from `bpmAdvanced.processComplianceProfileSwitcher` now.

// BPM Overhaul Phase 4 C2: Compliance Profile dropdown.
// Toggles which set of fields the process detail page foregrounds.

import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Layers } from "lucide-react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const PROFILES: readonly string[] = [
  "standard",
  "gdpr_ropa",
  "iso_22301_bia",
  "nis2_critical",
  "iso_9001_quality",
  "dora_critical_ict",
];

export function ProcessComplianceProfileSwitcher({
  processId,
  initialProfile,
  onChange,
}: {
  processId: string;
  initialProfile?: string | null;
  onChange?: (newProfile: string) => void;
}) {
  const t = useTranslations("bpmAdvanced.processComplianceProfileSwitcher");
  const profileLabel = useCallback(
    (v: string) => (PROFILES.includes(v) ? t(`profiles.${v}`) : v),
    [t],
  );
  // [Wave 7a · OP-080] `profile` was read here but was not in the
  // dependency list; the comment "Only react to initialProfile changes"
  // described the intent and not the code.
  //
  // [OP-245 · Shape E] The effect that mirrored `initialProfile` into state
  // is gone: the prop applies as long as there is no choice of its own. The
  // own choice remembers the prop value under which it was made, and lapses
  // as soon as the caller supplies a new `initialProfile` — "only react to
  // initialProfile changes", now without an effect.
  const [override, setOverride] = useState<{
    base: string | null | undefined;
    value: string;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const profile =
    override && override.base === initialProfile
      ? override.value
      : (initialProfile ?? "standard");

  const change = useCallback(
    async (v: string) => {
      const prev = override;
      setOverride({ base: initialProfile, value: v });
      setPending(true);
      try {
        // [OP-469] The route exports PUT (all fields optional); PATCH answered 405.
        const resp = await fetch(`/api/v1/processes/${processId}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ complianceProfile: v }),
        });
        if (!resp.ok) {
          // Fallback to PUT if PATCH not supported
          const put = await fetch(`/api/v1/processes/${processId}`, {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ complianceProfile: v }),
          });
          if (!put.ok) {
            throw new Error(t("updateFailed"));
          }
        }
        toast.success(t("profileChanged", { profile: profileLabel(v) }));
        onChange?.(v);
      } catch (e) {
        toast.error((e as Error).message);
        setOverride(prev);
      } finally {
        setPending(false);
      }
    },
    [processId, initialProfile, override, onChange, t, profileLabel],
  );

  return (
    <div className="inline-flex items-center gap-2">
      <Layers className="h-4 w-4 text-muted-foreground" />
      <Select value={profile} onValueChange={change} disabled={pending}>
        <SelectTrigger className="h-8 w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PROFILES.map((p) => (
            <SelectItem key={p} value={p}>
              {profileLabel(p)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
