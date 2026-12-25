"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { enumLabel } from "@/lib/enum-label";
import { ModuleGate } from "@/components/module/module-gate";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2, ArrowLeft } from "lucide-react";
import { useDateFormat } from "@/lib/format-date";

interface EventRow {
  id: string;
  eventType: string;
  occurredAt: string;
  actorId: string | null;
  payload: Record<string, unknown>;
  stepId: string | null;
}

export default function EventsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const t = useTranslations("programme");
  // [OP-496] Event types are dotted ("step.transition"); the catalogue keys
  // use underscores because next-intl reads a dot as nesting.
  const eventLabel = (type: string) => {
    const key = type.replace(/\./g, "_");
    const own = enumLabel(t, "events.type", key);
    return own === key ? type : own;
  };
  const { formatDateTime } = useDateFormat();
  const [events, setEvents] = useState<EventRow[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // [ARCTOS-FULL-2026-08-31 · OP-050] like eam/*: the route clamps by
      // itself (`Math.min(500, …)`) and does not use `paginate()`. No 422
      // today, no contract tomorrow. Switching the route over: track 1a.
      const r = await fetch(
        `/api/v1/programmes/journeys/${id}/events?limit=200`,
      );
      if (r.ok) {
        const json = await r.json();
        if (!cancelled) setEvents(json.data ?? []);
      } else {
        console.error("programmes/events: events not loaded", r.status);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <ModuleGate moduleKey="programme">
      <div className="mx-auto max-w-4xl space-y-6 p-6">
        <Link
          href={`/programmes/${id}`}
          className="inline-flex items-center gap-1 text-sm text-slate-500 hover:underline"
        >
          <ArrowLeft className="size-4" />
          {t("step.backToCockpit")}
        </Link>
        <Card>
          <CardHeader>
            <CardTitle>{t("events.title")}</CardTitle>
          </CardHeader>
          <CardContent>
            {events == null && (
              <div className="flex items-center gap-2 text-slate-500">
                <Loader2 className="size-4 animate-spin" /> {t("loading")}
              </div>
            )}
            {events && events.length === 0 && (
              <p className="text-sm text-slate-500">{t("events.empty")}</p>
            )}
            {events && events.length > 0 && (
              <ol className="space-y-2">
                {events.map((e) => (
                  <li
                    key={e.id}
                    className="rounded border border-slate-200 p-3 text-sm dark:border-slate-700"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs text-slate-500">
                        {formatDateTime(e.occurredAt)}
                      </span>
                      <span className="font-medium">
                        {eventLabel(e.eventType)}
                      </span>
                    </div>
                    <pre className="mt-2 whitespace-pre-wrap break-all text-xs text-slate-600 dark:text-slate-500">
                      {JSON.stringify(e.payload, null, 2)}
                    </pre>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>
    </ModuleGate>
  );
}
