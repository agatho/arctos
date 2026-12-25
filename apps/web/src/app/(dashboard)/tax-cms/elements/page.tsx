"use client";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { TaxCmsElement } from "@grc/shared";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { ModuleGate } from "@/components/module/module-gate";

const MATURITY_COLORS = [
  "bg-gray-100 text-gray-700",
  "bg-red-100 text-red-900",
  "bg-orange-100 text-orange-900",
  "bg-yellow-100 text-yellow-900",
  "bg-blue-100 text-blue-900",
  "bg-green-100 text-green-900",
];

function TaxCmsElementsPageContent() {
  const t = useTranslations("taxCms");
  const label = useEnumLabel();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`).
  const { data: rows = [], isPending: loading } = useQuery<TaxCmsElement[]>({
    queryKey: ["tax-cms", "elements"],
    queryFn: async () => {
      const res = await fetch("/api/v1/tax-cms/elements?limit=20");
      if (!res.ok) return [];
      return (await res.json()).data as TaxCmsElement[];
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
      <h1 className="text-2xl font-bold">{t("nav.elements")}</h1>
      <div className="space-y-2">
        {rows.map((el) => (
          <Card key={el.id}>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="font-medium">
                  {el.elementNumber}. {el.name}
                </p>
                <p className="text-sm text-muted-foreground">
                  {enumLabel(t, "elementTypes", el.elementType)}
                </p>
              </div>
              <div className="flex gap-2">
                <Badge className={MATURITY_COLORS[el.maturityLevel] ?? ""}>
                  {el.maturityLevel}/5
                </Badge>
                <Badge variant="outline">{label("status", el.status)}</Badge>
              </div>
            </CardContent>
          </Card>
        ))}
        {rows.length === 0 && (
          <p className="text-muted-foreground text-center py-8">
            {t("page.emptyElements")}
          </p>
        )}
      </div>
    </div>
  );
}

// [OP-529] Nothing below the gate fetches while the module is off.
export default function TaxCmsElementsPage() {
  return (
    <ModuleGate moduleKey="erm">
      <TaxCmsElementsPageContent />
    </ModuleGate>
  );
}
