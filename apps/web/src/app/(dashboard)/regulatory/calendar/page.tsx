"use client";

import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useDateFormat } from "@/lib/format-date";
import { Calendar, Plus, Check } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { RegulatoryCalendarEvent } from "@grc/shared";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";

const PRIORITY_COLORS: Record<string, string> = {
  critical: "bg-red-100 text-red-900",
  high: "bg-orange-100 text-orange-900",
  medium: "bg-yellow-100 text-yellow-900",
  low: "bg-blue-100 text-blue-900",
};

export default function RegulatoryCalendarPage() {
  const t = useTranslations("regulatory");
  const label = useEnumLabel();
  const { formatDay } = useDateFormat();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields an empty list, as
  // before.
  const {
    data: events = [],
    isPending: loading,
    refetch,
  } = useQuery<RegulatoryCalendarEvent[]>({
    queryKey: ["regulatory", "calendar", "open"],
    queryFn: async () => {
      const res = await fetch(
        "/api/v1/regulatory-changes/calendar?limit=100&isCompleted=false",
      );
      if (!res.ok) return [];
      return (await res.json()).data as RegulatoryCalendarEvent[];
    },
  });

  const fetchEvents = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const markComplete = async (id: string) => {
    await fetch(`/api/v1/regulatory-changes/calendar/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isCompleted: true }),
    });
    await fetchEvents();
  };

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
        <h1 className="text-2xl font-bold">{t("calendar.title")}</h1>
        <Button>
          <Plus className="h-4 w-4 mr-2" />
          {t("calendar.addEvent")}
        </Button>
      </div>
      <Card>
        <CardContent className="p-0">
          <div className="divide-y">
            {events.map((event) => (
              <div
                key={event.id}
                className="flex items-center justify-between p-4 hover:bg-muted/50"
              >
                <div className="flex items-center gap-3">
                  <Calendar className="h-5 w-5 text-muted-foreground" />
                  <div>
                    <p className="font-medium text-sm">{event.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDay(event.eventDate)} -{" "}
                      {enumLabel(t, "eventTypes", event.eventType)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge className={PRIORITY_COLORS[event.priority] ?? ""}>
                    {label("priority", event.priority)}
                  </Badge>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => markComplete(event.id)}
                  >
                    <Check className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
