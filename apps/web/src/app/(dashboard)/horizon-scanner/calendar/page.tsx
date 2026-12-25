"use client";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useDateFormat } from "@/lib/format-date";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { HorizonCalendarEvent } from "@grc/shared";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";

const PRIO_COLORS: Record<string, string> = {
  critical: "bg-red-100 text-red-900",
  high: "bg-orange-100 text-orange-900",
  medium: "bg-yellow-100 text-yellow-900",
  low: "bg-blue-100 text-blue-900",
};

export default function HorizonCalendarPage() {
  const t = useTranslations("horizonScanner");
  // [OP-496] Calendar event types are the regulatory calendar's vocabulary.
  const tRegulatory = useTranslations("regulatory");
  const label = useEnumLabel();
  const { formatDay } = useDateFormat();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields an empty list, as
  // before.
  const { data: rows = [], isPending: loading } = useQuery<
    HorizonCalendarEvent[]
  >({
    queryKey: ["horizon-scanner", "calendar"],
    queryFn: async () => {
      const res = await fetch(
        "/api/v1/horizon-scanner/calendar?limit=50&isCompleted=false",
      );
      if (!res.ok) return [];
      return (await res.json()).data as HorizonCalendarEvent[];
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
        <h1 className="text-2xl font-bold">{t("nav.calendar")}</h1>
        <Button>
          <Plus className="h-4 w-4 mr-2" />
          {t("calendarView.addEvent")}
        </Button>
      </div>
      <div className="space-y-2">
        {rows.map((evt) => (
          <Card key={evt.id}>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="font-medium">{evt.title}</p>
                <p className="text-sm text-muted-foreground">
                  {enumLabel(tRegulatory, "eventTypes", evt.eventType)} |{" "}
                  {formatDay(evt.eventDate)} | {evt.jurisdiction ?? ""}
                </p>
              </div>
              <Badge className={PRIO_COLORS[evt.priority] ?? ""}>
                {label("priority", evt.priority)}
              </Badge>
            </CardContent>
          </Card>
        ))}
        {rows.length === 0 && (
          <p className="text-muted-foreground text-center py-8">
            {t("calendarView.empty")}
          </p>
        )}
      </div>
    </div>
  );
}
