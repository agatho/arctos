"use client";

import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { Calendar, Clock, ArrowRight, Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { AggregatedCalendarEvent } from "@grc/shared";
import { useDateFormat } from "@/lib/format-date";
import { calendarEventTitle } from "@/lib/calendar-event-title";
// [OP-515] one route map for the calendar and the widget, without dead links
import { calendarEntityRoute } from "@/lib/calendar-entity-route";

const MODULE_LABELS: Record<string, string> = {
  erm: "ERM",
  isms: "ISMS",
  dpms: "DPMS",
  audit: "Audit",
  tprm: "TPRM",
  bcms: "BCMS",
  esg: "ESG",
  ics: "ICS",
  rcsa: "RCSA",
  manual: "Manual",
};

interface UpcomingEvent extends AggregatedCalendarEvent {
  daysUntil: number;
  urgency: "green" | "yellow" | "red";
}

export function CalendarUpcomingWidget() {
  const t = useTranslations("calendar");
  const tEnums = useTranslations("enums");
  const locale = useLocale();
  const { formatDate, formatDay } = useDateFormat();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead
  // of an effect plus mirrored loading/data state (pattern from wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields an empty list, as
  // before.
  const { data: events = [], isPending: loading } = useQuery<UpcomingEvent[]>({
    queryKey: ["calendar", "upcoming", { limit: 5 }],
    queryFn: async () => {
      const res = await fetch("/api/v1/calendar/upcoming?limit=5");
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as UpcomingEvent[];
    },
  });

  const urgencyColors: Record<string, string> = {
    // [ARCTOS-FULL-2026-08-31 · OP-049] green-700 instead of -800 is the
    // family convention (red, yellow, blue … all -100/-700) — only for
    // GREEN does exactly this pair miss 4.5:1 (4.497). Hence one step
    // darker here, and nowhere else.
    green: "bg-green-100 text-green-800",
    yellow: "bg-yellow-100 text-yellow-700",
    red: "bg-red-100 text-red-700",
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4" />
            <CardTitle className="text-sm font-medium">
              {t("upcomingTitle")}
            </CardTitle>
          </div>
          <Link
            href="/calendar"
            className="text-xs text-primary hover:underline flex items-center gap-1"
          >
            {t("viewAll")}
            <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        {loading ? (
          <div className="flex items-center justify-center py-4">
            <Loader2 className="h-4 w-4 animate-spin" />
          </div>
        ) : events.length === 0 ? (
          <div className="text-sm text-muted-foreground text-center py-4">
            {t("noUpcoming")}
          </div>
        ) : (
          <div className="space-y-2">
            {events.map((event) => (
              <Link
                key={`${event.entityType}-${event.id}`}
                href={calendarEntityRoute(event)}
                className="flex items-center gap-2 p-2 rounded-lg hover:bg-muted/50 transition-colors"
              >
                <div
                  className="w-2 h-2 rounded-full flex-shrink-0"
                  style={{ backgroundColor: event.color }}
                />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate">
                    {calendarEventTitle(event, locale, t, tEnums)}
                  </div>
                  <div className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Clock className="h-3 w-3" />
                    {event.allDay
                      ? formatDay(event.day)
                      : formatDate(event.startAt)}
                  </div>
                </div>
                <Badge variant="outline" className="text-xs flex-shrink-0">
                  {event.module === "manual"
                    ? t("moduleManual")
                    : (MODULE_LABELS[event.module] ?? event.module)}
                </Badge>
                <Badge
                  className={`text-xs flex-shrink-0 ${urgencyColors[event.urgency]}`}
                >
                  {event.daysUntil <= 0 ? t("today") : `${event.daysUntil}d`}
                </Badge>
              </Link>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
