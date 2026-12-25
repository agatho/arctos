"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Download, Loader2, Shield } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";

interface TemplatePack {
  id: string;
  key: string;
  name: string;
  description: string | null;
  frameworkKey: string;
  version: string;
  itemCount: number;
  // [OP-404] False when no framework catalog stands behind the pack.
  available: boolean;
  isDefault: boolean;
}

interface ImportJobRow {
  id: string;
  templatePackId: string | null;
  status: string;
  totalItems: number | null;
  processedItems: number | null;
  createdAt: string;
}

export default function TemplateLibraryPage() {
  const t = useTranslations("onboarding");
  const apiErrorMessage = useApiErrorMessage();
  const [applying, setApplying] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const jobs = useQuery<ImportJobRow[]>({
    queryKey: ["onboarding", "import-jobs"],
    queryFn: async () => {
      const res = await fetch("/api/v1/import-jobs?limit=20");
      if (!res.ok) return [];
      return ((await res.json()).data ?? []) as ImportJobRow[];
    },
  });

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields an empty list, as
  // before.
  const { data: packs = [], isPending: loading } = useQuery<TemplatePack[]>({
    queryKey: ["onboarding", "template-packs"],
    queryFn: async () => {
      const res = await fetch("/api/v1/template-packs");
      if (!res.ok) return [];
      const data = await res.json();
      return (data.data ?? []) as TemplatePack[];
    },
  });

  const applyPack = async (packId: string) => {
    setApplying(packId);
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/template-packs/${packId}/apply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ packId, options: {} }),
      });
      const json = await res.json().catch(() => ({}));
      setMessage(
        res.ok
          ? t("templates.queued", { count: json.data?.totalItems ?? 0 })
          : apiErrorMessage(
              apiErrorFromBody(res.status, json),
              t("templates.applyFailed"),
            ),
      );
      await jobs.refetch();
    } finally {
      setApplying(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">
          {t("templates.title")}
        </h1>
        <p className="text-muted-foreground">{t("templates.subtitle")}</p>
      </div>

      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {packs.map((pack) => (
          <Card key={pack.id}>
            <CardHeader>
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
                  <Shield className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <CardTitle className="text-base">{pack.name}</CardTitle>
                  <CardDescription>v{pack.version}</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {pack.description}
              </p>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Badge variant="outline">
                    {pack.itemCount} {t("templates.items")}
                  </Badge>
                  {pack.isDefault && (
                    <Badge variant="secondary">
                      {t("templates.recommended")}
                    </Badge>
                  )}
                </div>
                <Button
                  size="sm"
                  onClick={() => applyPack(pack.id)}
                  disabled={applying === pack.id || !pack.available}
                  title={pack.available ? undefined : t("templates.noContent")}
                >
                  {applying === pack.id ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="mr-2 h-4 w-4" />
                  )}
                  {t("templates.apply")}
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {(jobs.data ?? []).some((j) => j.templatePackId) && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t("templates.imports")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1 text-sm">
              {(jobs.data ?? [])
                .filter((j) => j.templatePackId)
                .map((j) => {
                  const pack = packs.find((p) => p.id === j.templatePackId);
                  return (
                    <li key={j.id}>
                      {pack?.name ?? "–"}:{" "}
                      {t(`templates.jobStatus.${j.status}`)}
                      {j.status === "completed" &&
                        ` · ${t("templates.created", { count: j.processedItems ?? 0 })}`}
                    </li>
                  );
                })}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
