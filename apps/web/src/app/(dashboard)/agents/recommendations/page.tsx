"use client";

// [OP-529] An empty list showed "Recommendations - Pending" (or, before the
// load settled, only the heading), a failed load looked the same as an empty
// one, and accept/dismiss ignored the response. The page now has a real empty
// state, an error state, checks the PUT response, and shows the actions only
// to the roles the route admits.

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Check, Lightbulb, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { AgentRecommendation } from "@grc/shared";
import { useDateFormat } from "@/lib/format-date";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";

/** Mirrors `withAuth(...)` of PUT /api/v1/agents/recommendations/[id]. */
const DECIDE_ROLES = ["admin"] as const;

const SEVERITY_COLORS: Record<string, string> = {
  info: "bg-blue-100 text-blue-900",
  warning: "bg-yellow-100 text-yellow-900",
  critical: "bg-red-100 text-red-900",
};

export default function RecommendationsPage() {
  const t = useTranslations("agents");
  const label = useEnumLabel();
  const apiErrorMessage = useApiErrorMessage();
  const { formatDateTime } = useDateFormat();
  const canDecide = useHasOrgRole(DECIDE_ROLES);
  // [OP-245 · Gestalt A] Fetch on mount via `@tanstack/react-query` instead
  // of an effect plus mirrored loading/data state (pattern from wave 7b,
  // `catalogs/objects/page.tsx`).
  const {
    data: recs = [],
    isPending,
    isError,
    refetch,
  } = useQuery<AgentRecommendation[]>({
    queryKey: ["agents", "recommendations", { status: "pending" }],
    queryFn: async () => {
      const res = await fetch(
        "/api/v1/agents/recommendations?status=pending&limit=100",
      );
      if (!res.ok) throw new Error(String(res.status));
      const json = await res.json();
      return (json.data ?? []) as AgentRecommendation[];
    },
  });

  const handleAction = async (id: string, status: "accepted" | "dismissed") => {
    const res = await fetch(`/api/v1/agents/recommendations/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      toast.error(
        apiErrorMessage(
          await apiErrorFromResponse(res),
          t("recommendations.updateFailed"),
        ),
      );
      return;
    }
    await refetch();
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{t("recommendations.title")}</h1>

      {isPending ? (
        <div className="flex items-center justify-center h-64">
          <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
        </div>
      ) : isError ? (
        <p role="alert" className="text-sm text-red-700">
          {t("recommendations.loadFailed")}
        </p>
      ) : recs.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <Lightbulb className="h-12 w-12 text-muted-foreground/40 mb-4" />
            <h2 className="text-lg font-semibold mb-1">
              {t("recommendations.emptyTitle")}
            </h2>
            <p className="text-sm text-muted-foreground max-w-md">
              {t("recommendations.emptyDescription")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {recs.map((rec) => (
            <Card key={rec.id}>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Badge className={SEVERITY_COLORS[rec.severity] ?? ""}>
                      {enumLabel(t, "recommendations.severity", rec.severity)}
                    </Badge>
                    <span className="text-sm text-muted-foreground">
                      {label("entityType", rec.entityType)}
                    </span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {formatDateTime(rec.createdAt)}
                  </span>
                </div>
                <p className="font-medium">{rec.title}</p>
                <p className="text-sm text-muted-foreground">{rec.reasoning}</p>
                {canDecide && (
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      onClick={() => handleAction(rec.id, "accepted")}
                    >
                      <Check className="h-3 w-3 mr-1" />
                      {t("recommendations.accept")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleAction(rec.id, "dismissed")}
                    >
                      <X className="h-3 w-3 mr-1" />
                      {t("recommendations.dismiss")}
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
