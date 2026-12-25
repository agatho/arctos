"use client";
// [OP-423] Texts were hard-coded (the default locale is English); they come from `bpmAdvanced.processControlsTab` now.

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { enumLabel } from "@/lib/enum-label";
import { toast } from "sonner";
import { Plus, Loader2, Unlink, ShieldCheck } from "lucide-react";
import Link from "next/link";

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { apiErrorFromResponse, fetchAllPages } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";

interface Control {
  id: string;
  title: string;
  status: string;
  controlType?: string;
  description?: string | null;
}

interface ProcessControlLink {
  linkId: string;
  controlId: string;
  title: string;
  status: string;
  controlType?: string;
  controlContext?: string | null;
  createdAt?: string;
}

interface CoverageSummary {
  totalActivities: number;
  activitiesWithoutControl: number;
  coveragePct: number;
  totalControls: number;
  effectiveCount: number;
  effectivenessAvgPct: number;
}

const statusColor: Record<string, string> = {
  effective: "bg-emerald-100 text-emerald-800",
  implemented: "bg-blue-100 text-blue-800",
  designed: "bg-amber-100 text-amber-800",
  ineffective: "bg-red-100 text-red-800",
  retired: "bg-gray-100 text-gray-800",
};

const CONTROL_STATUSES: readonly string[] = Object.keys(statusColor);

export function ProcessControlsTab({ processId }: { processId: string }) {
  const t = useTranslations("bpmAdvanced.processControlsTab");
  const apiErrorMessage = useApiErrorMessage();
  const tControls = useTranslations("controls");
  const statusLabel = (v: string) =>
    CONTROL_STATUSES.includes(v) ? t(`status.${v}`) : v;
  const [search, setSearch] = useState("");
  const [available, setAvailable] = useState<Control[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pickerOpen, setPickerOpen] = useState(false);
  // [OP-050] Why the selection is empty belongs in the dialog and not in
  // the console — otherwise an empty dialog claims "there are no
  // controls".
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead
  // of an effect plus mirrored loading/data state (pattern from wave 7b,
  // `catalogs/objects/page.tsx`). Both requests were always issued together,
  // so one query returns an object with both parts.
  const {
    data,
    isPending: loading,
    refetch,
  } = useQuery<{
    links: ProcessControlLink[];
    summary: CoverageSummary | null;
  }>({
    queryKey: ["processes", processId, "controls"],
    queryFn: async () => {
      const [linksResp, coverageResp] = await Promise.all([
        fetch(`/api/v1/processes/${processId}/controls`),
        fetch(`/api/v1/processes/${processId}/control-coverage`),
      ]);
      let links: ProcessControlLink[] = [];
      let summary: CoverageSummary | null = null;
      if (linksResp.ok) {
        const j = await linksResp.json();
        links = j.data ?? [];
      }
      if (coverageResp.ok) {
        const j = await coverageResp.json();
        summary = j.data?.summary ?? null;
      }
      return { links, summary };
    },
  });
  const links = data?.links ?? [];
  const summary = data?.summary ?? null;

  const reload = useCallback(async () => {
    await refetch();
  }, [refetch]);

  // [ARCTOS-FULL-2026-08-31 · OP-050] This said
  // `fetch("/api/v1/controls?limit=200")` with `if (resp.ok)` and no `else`.
  // `GET /api/v1/controls` uses `paginate()`, and since #NIGHT-059 that
  // rejects every `limit > 100` with 422 instead of silently capping it. So
  // the branch was never true: the picker dialog **always opened empty**,
  // and with the same empty list that means "this organisation has no
  // controls". A process owner could not link any control and had no clue
  // why.
  //
  // `fetchAllPages` requests with an allowed page size and pages through;
  // a non-2xx throws instead of turning into an empty list.
  const openPicker = useCallback(async () => {
    setPickerOpen(true);
    setPickerError(null);
    try {
      setAvailable(await fetchAllPages<Control>("/api/v1/controls"));
    } catch (err) {
      setAvailable([]);
      setPickerError(apiErrorMessage(err, t("loadFailed")));
    }
  }, [t, apiErrorMessage]);

  const submit = useCallback(async () => {
    if (selected.size === 0) return;
    setLinking(true);
    try {
      const resp = await fetch(
        `/api/v1/processes/${processId}/controls/bulk-link`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ controlIds: Array.from(selected) }),
        },
      );
      if (!resp.ok) {
        throw await apiErrorFromResponse(resp);
      }
      const j = await resp.json();
      toast.success(
        j.data?.skippedDuplicates
          ? t("linkedWithDuplicates", {
              count: j.data?.created ?? 0,
              duplicates: j.data.skippedDuplicates,
            })
          : t("linked", { count: j.data?.created ?? 0 }),
      );
      setSelected(new Set());
      setPickerOpen(false);
      reload();
    } catch (e) {
      toast.error(apiErrorMessage(e, t("bulkLinkFailed")));
    } finally {
      setLinking(false);
    }
  }, [processId, selected, reload, t, apiErrorMessage]);

  const unlink = useCallback(
    async (linkId: string) => {
      const resp = await fetch(
        `/api/v1/processes/${processId}/controls/${linkId}`,
        {
          method: "DELETE",
        },
      );
      if (resp.ok) {
        toast.success(t("unlinked"));
        reload();
      } else {
        toast.error(t("unlinkFailed"));
      }
    },
    [processId, reload, t],
  );

  const filtered = available.filter(
    (c) => !search || c.title.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="space-y-4">
      {summary && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5" />
              {t("coverageTitle")}
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Stat label={t("coverage")} value={`${summary.coveragePct}%`} />
            <Stat
              label={t("activitiesWithoutControl")}
              value={String(summary.activitiesWithoutControl)}
              tone={summary.activitiesWithoutControl > 0 ? "warn" : "ok"}
            />
            <Stat
              label={t("totalControls")}
              value={String(summary.totalControls)}
            />
            <Stat
              label={t("effectiveness")}
              value={`${summary.effectivenessAvgPct}%`}
              tone={summary.effectivenessAvgPct >= 70 ? "ok" : "warn"}
            />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>{t("linkedTitle")}</CardTitle>
            <CardDescription>
              {t("linkedCount", { count: links.length })}
            </CardDescription>
          </div>
          <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
            <DialogTrigger asChild>
              <Button size="sm" onClick={openPicker}>
                <Plus className="mr-2 h-4 w-4" /> {t("linkControls")}
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-2xl">
              <DialogHeader>
                <DialogTitle>{t("dialogTitle")}</DialogTitle>
              </DialogHeader>
              <Input
                placeholder={t("searchPlaceholder")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {/*
                [OP-050] The difference between "there are no controls" and
                "the controls could not be loaded" must be visible. Before,
                both were the same empty box.
              */}
              {pickerError !== null && (
                <p role="alert" className="text-sm text-destructive">
                  {pickerError}
                </p>
              )}
              <div className="max-h-96 space-y-1 overflow-auto rounded border p-2">
                {filtered.map((c) => (
                  <label
                    key={c.id}
                    className="flex cursor-pointer items-start gap-2 rounded px-2 py-1 hover:bg-muted"
                  >
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={selected.has(c.id)}
                      onChange={(e) => {
                        const next = new Set(selected);
                        if (e.target.checked) next.add(c.id);
                        else next.delete(c.id);
                        setSelected(next);
                      }}
                    />
                    <div className="flex-1">
                      <div className="font-medium">{c.title}</div>
                      <div className="text-xs text-muted-foreground">
                        {enumLabel(tControls, "type", c.controlType)} ·{" "}
                        <span className={statusColor[c.status]}>
                          {statusLabel(c.status)}
                        </span>
                      </div>
                    </div>
                  </label>
                ))}
                {filtered.length === 0 && (
                  <p className="p-4 text-center text-sm text-muted-foreground">
                    {t("noneFound")}
                  </p>
                )}
              </div>
              <DialogFooter>
                <Button
                  onClick={submit}
                  disabled={selected.size === 0 || linking}
                >
                  {linking ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : null}
                  {t("linkSelected", { count: selected.size })}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
          ) : links.length === 0 ? (
            <p className="text-center text-sm text-muted-foreground">
              {t("empty")}
            </p>
          ) : (
            <ul className="divide-y">
              {links.map((l) => (
                <li
                  key={l.linkId}
                  className="flex items-center justify-between py-2"
                >
                  <div className="flex-1">
                    <Link
                      href={`/controls/${l.controlId}`}
                      className="font-medium hover:underline"
                    >
                      {l.title}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      <Badge
                        variant="outline"
                        className={statusColor[l.status]}
                      >
                        {statusLabel(l.status)}
                      </Badge>{" "}
                      {enumLabel(tControls, "type", l.controlType, "")}
                      {l.controlContext ? ` — ${l.controlContext}` : ""}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => unlink(l.linkId)}
                    aria-label={t("unlink")}
                  >
                    <Unlink className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "ok" | "warn";
}) {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={
          tone === "warn"
            ? "text-2xl font-semibold text-amber-600"
            : tone === "ok"
              ? "text-2xl font-semibold text-emerald-600"
              : "text-2xl font-semibold"
        }
      >
        {value}
      </div>
    </div>
  );
}
