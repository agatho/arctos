"use client";
// [OP-423] Texts were hard-coded (the default locale is English); they come from `bpmAdvanced.processComplianceTab` now.

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Plus, Loader2, Trash2, Sparkles } from "lucide-react";

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";

async function syntheticUuid(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

interface Mapping {
  id: string;
  catalogEntryId: string | null;
  frameworkCode: string | null;
  entryCode: string | null;
  entryTitle: string | null;
  mappingStrength: string;
  rationale: string | null;
}

interface Suggestion {
  frameworkCode: string;
  entryCode?: string;
  title?: string;
  mappingStrength?: "covers" | "partial" | "references";
  rationale?: string;
}

const frameworkLabels: Record<string, string> = {
  "iso-9001": "ISO 9001",
  "iso-27001": "ISO 27001",
  "iso-27002": "ISO 27002",
  "iso-22301": "ISO 22301",
  gdpr: "GDPR",
  nis2: "NIS2",
  dora: "DORA",
  coso: "COSO",
  cobit: "COBIT",
};

const MAPPING_STRENGTHS: readonly string[] = [
  "covers",
  "partial",
  "references",
];

export function ProcessComplianceTab({ processId }: { processId: string }) {
  const t = useTranslations("bpmAdvanced.processComplianceTab");
  const apiErrorMessage = useApiErrorMessage();
  const strengthLabel = (v: string) =>
    MAPPING_STRENGTHS.includes(v) ? t(`strength.${v}`) : v;
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [suggesting, setSuggesting] = useState(false);

  // [OP-245 · Gestalt A] Fetch on mount via `@tanstack/react-query` instead
  // of an effect plus mirrored loading/data state (pattern from wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields an empty list,
  // as before.
  const {
    data: mappings = [],
    isPending: loading,
    refetch,
  } = useQuery<Mapping[]>({
    queryKey: ["processes", processId, "coverage"],
    queryFn: async () => {
      const resp = await fetch(`/api/v1/processes/${processId}/coverage`);
      if (!resp.ok) return [];
      const j = await resp.json();
      return (j.data?.mappings ?? []) as Mapping[];
    },
  });

  const reload = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const suggest = useCallback(async () => {
    setSuggesting(true);
    try {
      const resp = await fetch(
        `/api/v1/processes/${processId}/ai/map-frameworks`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      if (resp.ok) {
        const j = await resp.json();
        setSuggestions(j.data?.suggestions ?? []);
      } else {
        toast.error(
          apiErrorMessage(await apiErrorFromResponse(resp), t("suggestFailed")),
        );
      }
    } finally {
      setSuggesting(false);
    }
  }, [processId, t, apiErrorMessage]);

  const accept = useCallback(
    async (s: Suggestion) => {
      // We map to a synthetic catalogEntryId — server will store it via process_framework_mapping.
      // To produce a stable uuid for the catalog entry we'd ideally look up the catalog_entry,
      // but for the simple case we deterministically hash code+framework.
      const fakeUuid = await syntheticUuid(
        `${s.frameworkCode}:${s.entryCode ?? ""}`,
      );
      const resp = await fetch(`/api/v1/processes/${processId}/coverage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          catalogEntryId: fakeUuid,
          frameworkCode: s.frameworkCode,
          mappingStrength: s.mappingStrength ?? "covers",
          rationale: s.rationale ?? null,
        }),
      });
      if (resp.ok) {
        toast.success(
          t("mapped", {
            framework: s.frameworkCode,
            entry: s.entryCode ?? "",
          }),
        );
        reload();
      } else {
        toast.error(
          apiErrorMessage(await apiErrorFromResponse(resp), t("mappingFailed")),
        );
      }
    },
    [processId, reload, t, apiErrorMessage],
  );

  const remove = useCallback(
    async (mappingId: string) => {
      const resp = await fetch(
        `/api/v1/processes/${processId}/coverage?mappingId=${mappingId}`,
        { method: "DELETE" },
      );
      if (resp.status === 204) {
        toast.success(t("removed"));
        reload();
      } else {
        toast.error(t("removeFailed"));
      }
    },
    [processId, reload, t],
  );

  const byFramework = mappings.reduce<Record<string, Mapping[]>>((acc, m) => {
    const k = m.frameworkCode ?? "unknown";
    (acc[k] ??= []).push(m);
    return acc;
  }, {});

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>{t("title")}</CardTitle>
            <CardDescription>
              {t("summary", {
                mappings: mappings.length,
                frameworks: Object.keys(byFramework).length,
              })}
            </CardDescription>
          </div>
          <Button size="sm" onClick={suggest} disabled={suggesting}>
            {suggesting ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="mr-2 h-4 w-4" />
            )}
            {t("suggest")}
          </Button>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
          ) : mappings.length === 0 ? (
            <p className="text-center text-sm text-muted-foreground">
              {t("empty")}
            </p>
          ) : (
            <div className="space-y-4">
              {Object.entries(byFramework).map(([code, ms]) => (
                <div key={code}>
                  <div className="mb-1 flex items-center gap-2 font-medium">
                    <Badge>{frameworkLabels[code] ?? code}</Badge>
                    <span className="text-sm text-muted-foreground">
                      {ms.length}
                    </span>
                  </div>
                  <ul className="ml-3 space-y-1 text-sm">
                    {ms.map((m) => (
                      <li
                        key={m.id}
                        className="flex items-start justify-between gap-2"
                      >
                        <div>
                          <span className="font-mono text-xs">
                            {m.entryCode ??
                              (m.catalogEntryId
                                ? m.catalogEntryId.slice(0, 8) + "…"
                                : "—")}
                          </span>
                          {m.entryTitle ? (
                            <span className="text-muted-foreground">
                              {" "}
                              — {m.entryTitle}
                            </span>
                          ) : null}{" "}
                          <Badge variant="outline">
                            {strengthLabel(m.mappingStrength)}
                          </Badge>
                          {!m.catalogEntryId && (
                            <Badge
                              variant="outline"
                              className="ml-1 bg-amber-50 text-amber-800"
                            >
                              {t("unresolved")}
                            </Badge>
                          )}
                          {m.rationale && (
                            <div className="text-xs text-muted-foreground">
                              {m.rationale}
                            </div>
                          )}
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => remove(m.id)}
                          aria-label={t("remove")}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {suggestions.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t("suggestionsTitle")}</CardTitle>
            <CardDescription>{t("suggestionsDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {suggestions.map((s, i) => (
                <li
                  key={i}
                  className="flex items-start justify-between gap-2 rounded border p-2 text-sm"
                >
                  <div>
                    <div className="font-medium">
                      <Badge>
                        {frameworkLabels[s.frameworkCode] ?? s.frameworkCode}
                      </Badge>{" "}
                      {s.entryCode}{" "}
                      {s.title && (
                        <span className="text-muted-foreground">
                          — {s.title}
                        </span>
                      )}
                    </div>
                    {s.rationale && (
                      <div className="mt-1 text-xs text-muted-foreground">
                        {s.rationale}
                      </div>
                    )}
                  </div>
                  <Button size="sm" variant="outline" onClick={() => accept(s)}>
                    <Plus className="mr-1 h-3 w-3" />
                    {t("accept")}
                  </Button>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
