"use client";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { CertMockAudit } from "@grc/shared";

export default function CertMockAuditsPage() {
  const t = useTranslations("certWizard");
  const label = useEnumLabel();
  // [OP-245 · Gestalt A] Fetch on mount via `@tanstack/react-query` instead
  // of an effect plus mirrored loading/data state (pattern from wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields an empty list, as
  // before.
  const { data: rows = [], isPending: loading } = useQuery<CertMockAudit[]>({
    queryKey: ["cert-wizard", "mock-audits"],
    queryFn: async () => {
      const res = await fetch("/api/v1/cert-wizard/mock-audits?limit=50");
      if (!res.ok) return [];
      return (await res.json()).data as CertMockAudit[];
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
        <h1 className="text-2xl font-bold">{t("nav.mockAudits")}</h1>
        <Button>
          <Plus className="h-4 w-4 mr-2" />
          {t("mockAuditList.newMockAudit")}
        </Button>
      </div>
      <div className="space-y-2">
        {rows.map((audit) => (
          <Card key={audit.id}>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="font-medium">
                  {audit.auditCode} - {audit.title}
                </p>
                <p className="text-sm text-muted-foreground">
                  {enumLabel(t, "frameworks", audit.framework)} |{" "}
                  {enumLabel(t, "auditTypes", audit.auditType)} |{" "}
                  {t("mockAuditList.answered", {
                    answered: audit.answeredQuestions,
                    total: audit.totalQuestions,
                  })}
                </p>
              </div>
              <div className="flex gap-2 items-center">
                {audit.overallScore != null && (
                  <p className="text-lg font-bold">
                    {Number(audit.overallScore).toFixed(0)}%
                  </p>
                )}
                <Badge variant="outline">{label("status", audit.status)}</Badge>
              </div>
            </CardContent>
          </Card>
        ))}
        {rows.length === 0 && (
          <p className="text-muted-foreground text-center py-8">
            {t("mockAuditList.empty")}
          </p>
        )}
      </div>
    </div>
  );
}
