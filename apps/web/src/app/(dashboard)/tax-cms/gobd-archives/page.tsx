"use client";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { TaxGobdArchive } from "@grc/shared";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { ModuleGate } from "@/components/module/module-gate";

function TaxGobdArchivesPageContent() {
  const t = useTranslations("taxCms");
  const label = useEnumLabel();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`).
  const { data: rows = [], isPending: loading } = useQuery<TaxGobdArchive[]>({
    queryKey: ["tax-cms", "gobd-archives"],
    queryFn: async () => {
      const res = await fetch("/api/v1/tax-cms/gobd-archives?limit=50");
      if (!res.ok) return [];
      return (await res.json()).data as TaxGobdArchive[];
    },
  });
  if (loading)
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("nav.gobdArchives")}</h1>
        <Button>
          <Plus className="h-4 w-4 mr-2" />
          {t("page.addDocument")}
        </Button>
      </div>
      <div className="space-y-2">
        {rows.map((doc) => (
          <Card key={doc.id}>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="font-medium">
                  {doc.archiveCode} - {doc.documentTitle}
                </p>
                <p className="text-sm text-muted-foreground">
                  {enumLabel(t, "documentTypes", doc.documentType)} |{" "}
                  {doc.taxYear} |{" "}
                  {t("page.retention", { years: doc.retentionYears })}
                </p>
              </div>
              <div className="flex gap-2">
                <Badge variant={doc.gobdCompliant ? "default" : "destructive"}>
                  {doc.gobdCompliant
                    ? t("page.gobdCompliant")
                    : t("page.gobdNonCompliant")}
                </Badge>
                <Badge variant="outline">{label("status", doc.status)}</Badge>
              </div>
            </CardContent>
          </Card>
        ))}
        {rows.length === 0 && (
          <p className="text-muted-foreground text-center py-8">
            {t("page.emptyGobd")}
          </p>
        )}
      </div>
    </div>
  );
}

// [OP-529] Nothing below the gate fetches while the module is off.
export default function TaxGobdArchivesPage() {
  return (
    <ModuleGate moduleKey="erm">
      <TaxGobdArchivesPageContent />
    </ModuleGate>
  );
}
