"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEnumLabel } from "@/lib/enum-label";
import { ListChecks, Sparkles } from "lucide-react";

import { ChecklistActions } from "@/components/control/test-checklist-actions";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { ControlTestChecklist } from "@grc/shared";
import { useDateFormat } from "@/lib/format-date";
import { ModuleGate } from "@/components/module/module-gate";

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-gray-100 text-gray-700",
  in_progress: "bg-blue-100 text-blue-900",
  completed: "bg-green-100 text-green-900",
  archived: "bg-gray-100 text-gray-500",
};

function ControlTestChecklistsPageContent() {
  const t = useTranslations("controlTesting");
  const label = useEnumLabel();
  const { formatDate } = useDateFormat();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields an empty list as
  // before.
  const {
    data: checklists = [],
    isPending: loading,
    refetch,
  } = useQuery<ControlTestChecklist[]>({
    queryKey: ["control-testing", "checklists"],
    queryFn: async () => {
      const res = await fetch("/api/v1/control-testing/checklists?limit=50");
      if (!res.ok) return [];
      return (await res.json()).data as ControlTestChecklist[];
    },
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("checklists.title")}</h1>
        {/* [OP-517] Create and generate dialogs; hidden from roles the
            routes refuse. */}
        <ChecklistActions onCreated={() => void refetch()} />
      </div>
      <div className="space-y-3">
        {checklists.map((cl) => (
          <Card key={cl.id}>
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <ListChecks className="h-5 w-5 text-muted-foreground" />
                  <div>
                    <p className="font-medium">{cl.name}</p>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground mt-1">
                      <span>
                        {cl.completedItems}/{cl.totalItems}{" "}
                        {t("checklists.items")}
                      </span>
                      {cl.aiGenerated && (
                        <Badge variant="secondary">
                          <Sparkles className="h-3 w-3 mr-1" />
                          AI
                        </Badge>
                      )}
                      {cl.dueDate && (
                        <span>
                          {t("checklists.due")}: {formatDate(cl.dueDate)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <Badge className={STATUS_COLORS[cl.status] ?? ""}>
                  {label("status", cl.status)}
                </Badge>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

// [OP-529] Nothing below the gate fetches while the module is off.
export default function ControlTestChecklistsPage() {
  return (
    <ModuleGate moduleKey="ics">
      <ControlTestChecklistsPageContent />
    </ModuleGate>
  );
}
