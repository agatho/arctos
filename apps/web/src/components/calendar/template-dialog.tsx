"use client";

// [OP-501] "Create from template" for the compliance calendar: lists the
// platform templates (catalog c1040000-…, migration 0519) and creates one
// recurring event per selected template via
// POST /api/v1/calendar/templates/apply.

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useOrgUsers } from "@/components/admin-workflows/api";
import { fetchJson } from "@/lib/api-client";
import { useDateFormat } from "@/lib/format-date";
import { firstTemplateDueDate, type CalendarTemplate } from "@grc/shared";

const MODULE_LABELS: Record<string, string> = {
  erm: "ERM",
  isms: "ISMS",
  dpms: "DPMS",
  audit: "Audit",
  tprm: "TPRM",
  bcms: "BCMS",
  esg: "ESG",
  ics: "ICS",
};

function todayIso(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

interface ApplyResult {
  created: Array<{ templateId: string }>;
  skipped: Array<{ templateId: string }>;
}

export function CalendarTemplateDialog({
  open,
  onOpenChange,
  onApplied,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** called after events were created (to refresh the calendar) */
  onApplied?: () => void;
}) {
  const t = useTranslations("calendar");
  const tRoles = useTranslations("roles");
  const locale = useLocale();
  const { formatDay } = useDateFormat();
  const queryClient = useQueryClient();

  const [startDate, setStartDate] = useState(todayIso);
  const [ownerId, setOwnerId] = useState("");
  // templateId -> overridden first date ("" = computed from startDate)
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const templatesQuery = useQuery<CalendarTemplate[]>({
    queryKey: ["calendar", "templates"],
    enabled: open,
    queryFn: async () =>
      (
        await fetchJson<{ data: CalendarTemplate[] }>(
          "/api/v1/calendar/templates",
        )
      ).data,
  });
  const { data: users = [] } = useOrgUsers();
  const templates = useMemo(
    () => templatesQuery.data ?? [],
    [templatesQuery.data],
  );

  const de = locale === "de";
  const nameOf = (tpl: CalendarTemplate) =>
    (de ? tpl.nameDe : null) ?? tpl.name;
  const descriptionOf = (tpl: CalendarTemplate) =>
    (de ? tpl.descriptionDe : null) ?? tpl.description;

  const validStart = /^\d{4}-\d{2}-\d{2}$/.test(startDate);
  const computedFirst = (tpl: CalendarTemplate) =>
    validStart
      ? firstTemplateDueDate(
          {
            recurrence: tpl.recurrence,
            default_month: tpl.defaultMonth,
            default_day: tpl.defaultDay,
          },
          startDate,
        )
      : "";

  const selectedIds = Object.keys(selected);

  function toggle(tpl: CalendarTemplate) {
    setMessage(null);
    setSelected((prev) => {
      const next = { ...prev };
      if (tpl.id in next) delete next[tpl.id];
      else next[tpl.id] = "";
      return next;
    });
  }

  async function submit() {
    if (selectedIds.length === 0 || !validStart) return;
    setSubmitting(true);
    setMessage(null);
    setFailed(false);
    try {
      const res = await fetch("/api/v1/calendar/templates/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startDate,
          ownerId: ownerId || undefined,
          language: de ? "de" : "en",
          items: selectedIds.map((templateId) => ({
            templateId,
            firstDueDate: selected[templateId] || undefined,
          })),
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const { data } = (await res.json()) as { data: ApplyResult };
      setMessage(
        t("fromTemplate.result", {
          created: data.created.length,
          skipped: data.skipped.length,
        }),
      );
      setSelected({});
      await queryClient.invalidateQueries({
        queryKey: ["calendar", "templates"],
      });
      if (data.created.length > 0) onApplied?.();
    } catch {
      setFailed(true);
      setMessage(t("fromTemplate.error"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("fromTemplate.title")}</DialogTitle>
          <DialogDescription>{t("fromTemplate.intro")}</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="tpl-start-date">
              {t("fromTemplate.startDate")}
            </Label>
            <Input
              id="tpl-start-date"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="tpl-owner">{t("fromTemplate.owner")}</Label>
            <select
              id="tpl-owner"
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              value={ownerId}
              onChange={(e) => setOwnerId(e.target.value)}
            >
              <option value="">{t("fromTemplate.ownerNone")}</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name ? `${u.name} (${u.email})` : u.email}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="max-h-[50vh] space-y-2 overflow-y-auto pr-1">
          {templatesQuery.isLoading && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t("fromTemplate.loading")}
            </p>
          )}
          {templatesQuery.isError && (
            <p className="text-sm text-destructive">
              {t("fromTemplate.loadError")}
            </p>
          )}
          {templatesQuery.isSuccess && templates.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {t("fromTemplate.empty")}
            </p>
          )}
          {templates.map((tpl) => {
            const isSelected = tpl.id in selected;
            const checkboxId = `tpl-${tpl.id}`;
            const moduleLabel = tpl.moduleScope
              ? (MODULE_LABELS[tpl.moduleScope] ?? tpl.moduleScope)
              : null;
            return (
              <div
                key={tpl.id}
                data-testid={`calendar-template-${tpl.code}`}
                className={`rounded-md border p-3 ${
                  tpl.moduleEnabled ? "" : "opacity-60"
                } ${isSelected ? "border-primary" : ""}`}
              >
                <div className="flex items-start gap-3">
                  <input
                    id={checkboxId}
                    type="checkbox"
                    className="mt-1"
                    checked={isSelected}
                    disabled={!tpl.moduleEnabled}
                    onChange={() => toggle(tpl)}
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <label
                      htmlFor={checkboxId}
                      className="block font-medium leading-tight"
                    >
                      {nameOf(tpl)}
                    </label>
                    {descriptionOf(tpl) && (
                      <p className="text-sm text-muted-foreground">
                        {descriptionOf(tpl)}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-1 text-xs">
                      <Badge variant="secondary">
                        {t(`recurrences.${tpl.recurrence}`)}
                      </Badge>
                      <Badge variant="outline">
                        {t(`types.${tpl.eventType}`)}
                      </Badge>
                      <Badge variant="outline">
                        {t("fromTemplate.duration", { days: tpl.durationDays })}
                      </Badge>
                      {moduleLabel && (
                        <Badge variant="outline">{moduleLabel}</Badge>
                      )}
                      {tpl.responsibleRole && (
                        <span className="text-muted-foreground">
                          {t("fromTemplate.responsibleRole", {
                            role: tRoles.has(tpl.responsibleRole)
                              ? tRoles(tpl.responsibleRole)
                              : tpl.responsibleRole,
                          })}
                        </span>
                      )}
                    </div>
                    {tpl.frameworkRefs.length > 0 && (
                      <div
                        className="flex flex-wrap items-center gap-1 text-xs"
                        aria-label={t("fromTemplate.frameworks")}
                      >
                        {tpl.frameworkRefs.map((ref) => (
                          <Badge key={ref} variant="outline">
                            {ref}
                          </Badge>
                        ))}
                      </div>
                    )}
                    {!tpl.moduleEnabled && moduleLabel && (
                      <p className="text-xs text-muted-foreground">
                        {t("fromTemplate.moduleDisabled", {
                          module: moduleLabel,
                        })}
                      </p>
                    )}
                    {tpl.appliedStartDates.length > 0 && (
                      <p className="text-xs text-muted-foreground">
                        {t("fromTemplate.alreadyApplied", {
                          dates: tpl.appliedStartDates
                            .map((d) => formatDay(d))
                            .join(", "),
                        })}
                      </p>
                    )}
                    {isSelected && (
                      <div className="flex items-center gap-2 pt-1">
                        <Label
                          htmlFor={`${checkboxId}-first`}
                          className="text-xs"
                        >
                          {t("fromTemplate.firstDueDate")}
                        </Label>
                        <Input
                          id={`${checkboxId}-first`}
                          type="date"
                          className="h-8 w-44"
                          value={selected[tpl.id] || computedFirst(tpl)}
                          onChange={(e) =>
                            setSelected((prev) => ({
                              ...prev,
                              [tpl.id]: e.target.value,
                            }))
                          }
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {message && (
          <p
            role="status"
            className={`text-sm ${failed ? "text-destructive" : "text-muted-foreground"}`}
          >
            {message}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("fromTemplate.cancel")}
          </Button>
          <Button
            onClick={submit}
            disabled={selectedIds.length === 0 || !validStart || submitting}
          >
            {submitting
              ? t("fromTemplate.submitting")
              : t("fromTemplate.submit", { count: selectedIds.length })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
