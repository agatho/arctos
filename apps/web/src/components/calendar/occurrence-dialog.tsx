"use client";

// [OP-501] One occurrence of a manual compliance calendar event: its date,
// recurrence, the template it was created from, and "mark as done" /
// "reopen" (POST/DELETE /api/v1/calendar/events/:id/completions). The series
// is derived, so the next occurrence exists already; after completing, the
// dialog names it.

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useDateFormat } from "@/lib/format-date";
import { calendarEventTitle } from "@/lib/calendar-event-title";
import type { AggregatedCalendarEvent } from "@grc/shared";

// [OP-508] moved to lib/calendar-event-title, re-exported for callers here
export { calendarEventTitle };

export function CalendarOccurrenceDialog({
  event,
  onClose,
  onChanged,
}: {
  event: AggregatedCalendarEvent | null;
  onClose: () => void;
  /** called after the occurrence was completed or reopened */
  onChanged?: () => void;
}) {
  const t = useTranslations("calendar");
  const locale = useLocale();
  const { formatDay, formatDateTime } = useDateFormat();
  const [busy, setBusy] = useState(false);
  const [completed, setCompleted] = useState<boolean | null>(null);
  const [next, setNext] = useState<string | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  const isCompleted = completed ?? event?.isCompleted === true;
  const n = event?.occurrenceIndex ?? 0;

  function close() {
    setCompleted(null);
    setNext(undefined);
    setFailed(false);
    onClose();
  }

  async function toggle() {
    if (!event) return;
    setBusy(true);
    setFailed(false);
    try {
      const base = `/api/v1/calendar/events/${event.entityId}/completions`;
      const res = isCompleted
        ? await fetch(`${base}?occurrenceIndex=${n}`, { method: "DELETE" })
        : await fetch(base, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ occurrenceIndex: n }),
          });
      if (!res.ok) throw new Error(String(res.status));
      if (!isCompleted) {
        const { data } = (await res.json()) as {
          data: { next: { occurrenceAt: string } | null };
        };
        setNext(data.next ? data.next.occurrenceAt : null);
      } else {
        setNext(undefined);
      }
      setCompleted(!isCompleted);
      onChanged?.();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const when = (iso: string) =>
    event?.isAllDay ? formatDay(iso.slice(0, 10)) : formatDateTime(iso);

  return (
    <Dialog open={event !== null} onOpenChange={(o) => !o && close()}>
      <DialogContent>
        {event && (
          <>
            <DialogHeader>
              <DialogTitle>{calendarEventTitle(event, locale)}</DialogTitle>
            </DialogHeader>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">{t("occurrence.date")}</dt>
              <dd>{when(event.startAt)}</dd>
              {event.recurrence && event.recurrence !== "none" && (
                <>
                  <dt className="text-muted-foreground">
                    {t("occurrence.recurrence")}
                  </dt>
                  <dd>{t(`recurrences.${event.recurrence}`)}</dd>
                </>
              )}
              <dt className="text-muted-foreground">
                {t("occurrence.status")}
              </dt>
              <dd>
                <Badge variant={isCompleted ? "secondary" : "outline"}>
                  {isCompleted
                    ? t("occurrence.completed")
                    : t("occurrence.open")}
                </Badge>
              </dd>
            </dl>
            {event.template && (
              <p className="text-sm text-muted-foreground">
                {t("occurrence.fromTemplate", {
                  name:
                    (locale === "de" ? event.template.nameDe : null) ??
                    event.template.name,
                })}
              </p>
            )}
            {next !== undefined && (
              <p role="status" className="text-sm">
                {next
                  ? t("occurrence.next", { date: when(next) })
                  : t("occurrence.noNext")}
              </p>
            )}
            {failed && (
              <p className="text-sm text-destructive">
                {t("occurrence.error")}
              </p>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={close}>
                {t("occurrence.close")}
              </Button>
              <Button onClick={toggle} disabled={busy}>
                {isCompleted
                  ? t("occurrence.reopen")
                  : t("occurrence.complete")}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
