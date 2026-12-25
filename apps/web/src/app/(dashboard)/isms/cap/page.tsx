"use client";

// [OP-419] Texts were hard-coded German (the default locale is English);
// they come from `isms.capPage` now. A failed creation is shown instead of
// being dropped.

import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import {
  Loader2,
  Plus,
  RefreshCcw,
  AlertTriangle,
  CheckCircle,
  Clock,
} from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useDateFormat } from "@/lib/format-date";
// [ARCTOS-FULL-2026-08-31 / WP12 · S14-09] Keyboard equivalent for the
// click-only rows below — see lib/keyboard-activation.ts.
import { activateOnKey } from "@/lib/keyboard-activation";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";

interface Nonconformity {
  id: string;
  nc_code: string;
  title: string;
  description: string;
  source_type: string;
  severity: string;
  iso_clause: string;
  status: string;
  due_date: string | null;
  identified_at: string;
  root_cause: string | null;
  action_count: number;
  completed_actions: number;
}

const STATUS_COLORS: Record<string, string> = {
  open: "bg-red-100 text-red-900",
  analysis: "bg-orange-100 text-orange-900",
  action_planned: "bg-yellow-100 text-yellow-900",
  in_progress: "bg-blue-100 text-blue-900",
  verification: "bg-purple-100 text-purple-900",
  closed: "bg-green-100 text-green-900",
  reopened: "bg-red-100 text-red-900",
};

const STATUSES = [
  "open",
  "analysis",
  "action_planned",
  "in_progress",
  "verification",
  "closed",
  "reopened",
];

const SEVERITY_COLORS: Record<string, string> = {
  major: "bg-red-100 text-red-900",
  minor: "bg-yellow-100 text-yellow-900",
  observation: "bg-blue-100 text-blue-900",
};

const SOURCES = [
  "internal_audit",
  "management_review",
  "incident",
  "assessment",
  "external_audit",
  "complaint",
];
const SEVERITIES = ["major", "minor", "observation"];

function CapInner() {
  const t = useTranslations("isms.capPage");
  const apiErrorMessage = useApiErrorMessage();
  const label = (group: string, key: string, known: string[]) =>
    known.includes(key) ? t(`${group}.${key}`) : key;
  const [createError, setCreateError] = useState<string | null>(null);
  const { formatDate } = useDateFormat();
  const router = useRouter();
  const [statusFilter, setStatusFilter] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState({
    title: "",
    description: "",
    sourceType: "internal_audit",
    severity: "minor",
    isoClause: "",
    dueDate: "",
  });
  const [creating, setCreating] = useState(false);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`); the status filter is part of the key.
  const {
    data: items = [],
    isPending: loading,
    isFetching,
    refetch,
  } = useQuery<Nonconformity[]>({
    queryKey: ["isms", "nonconformities", statusFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      params.set("limit", "50");
      const res = await fetch(`/api/v1/isms/nonconformities?${params}`);
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as Nonconformity[];
    },
  });

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const handleCreate = async () => {
    setCreating(true);
    setCreateError(null);
    try {
      const res = await fetch("/api/v1/isms/nonconformities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (res.ok) {
        setDialogOpen(false);
        setForm({
          title: "",
          description: "",
          sourceType: "internal_audit",
          severity: "minor",
          isoClause: "",
          dueDate: "",
        });
        await fetchData();
      } else {
        const json = await res.json().catch(() => ({}));
        setCreateError(
          apiErrorMessage(
            apiErrorFromBody(res.status, json),
            t("createFailed"),
          ),
        );
      }
    } finally {
      setCreating(false);
    }
  };

  const openCount = items.filter((i) => i.status !== "closed").length;
  const overdueCount = items.filter(
    (i) =>
      i.due_date && new Date(i.due_date) < new Date() && i.status !== "closed",
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="text-muted-foreground">{t("subtitle")}</p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchData}
            aria-label={t("refresh")}
          >
            <RefreshCcw
              size={14}
              className={isFetching ? "animate-spin" : ""}
            />
          </Button>
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button size="sm">
                <Plus size={14} className="mr-1" /> {t("report")}
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle>{t("dialogTitle")}</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 mt-2">
                <div>
                  <Label>{t("fieldTitle")}</Label>
                  <Input
                    value={form.title}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, title: e.target.value }))
                    }
                    placeholder={t("titlePlaceholder")}
                  />
                </div>
                <div>
                  <Label>{t("description")}</Label>
                  <Textarea
                    value={form.description}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, description: e.target.value }))
                    }
                    rows={3}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>{t("source")}</Label>
                    <Select
                      value={form.sourceType}
                      onValueChange={(v) =>
                        setForm((f) => ({ ...f, sourceType: v }))
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SOURCES.map((k) => (
                          <SelectItem key={k} value={k}>
                            {t(`sources.${k}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>{t("severity")}</Label>
                    <Select
                      value={form.severity}
                      onValueChange={(v) =>
                        setForm((f) => ({ ...f, severity: v }))
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SEVERITIES.map((k) => (
                          <SelectItem key={k} value={k}>
                            {t(`severities.${k}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>{t("isoClause")}</Label>
                    <Input
                      value={form.isoClause}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, isoClause: e.target.value }))
                      }
                      placeholder={t("isoClausePlaceholder")}
                    />
                  </div>
                  <div>
                    <Label>{t("dueDate")}</Label>
                    <Input
                      type="date"
                      value={form.dueDate}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, dueDate: e.target.value }))
                      }
                    />
                  </div>
                </div>
                <Button
                  onClick={handleCreate}
                  disabled={!form.title || creating}
                  className="w-full"
                >
                  {creating && (
                    <Loader2 size={14} className="mr-2 animate-spin" />
                  )}
                  {t("create")}
                </Button>
                {createError && (
                  <p className="text-sm text-red-700">{createError}</p>
                )}
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-3 gap-4">
        <div className="rounded-lg border p-4">
          <div className="text-sm text-muted-foreground">{t("open")}</div>
          <div className="text-2xl font-bold text-red-600">{openCount}</div>
        </div>
        <div className="rounded-lg border p-4">
          <div className="text-sm text-muted-foreground flex items-center gap-1">
            <Clock size={12} /> {t("overdue")}
          </div>
          <div className="text-2xl font-bold text-orange-600">
            {overdueCount}
          </div>
        </div>
        <div className="rounded-lg border p-4">
          <div className="text-sm text-muted-foreground flex items-center gap-1">
            <CheckCircle size={12} /> {t("closed")}
          </div>
          <div className="text-2xl font-bold text-green-600">
            {items.filter((i) => i.status === "closed").length}
          </div>
        </div>
      </div>

      {/* Filter */}
      <div className="flex gap-2">
        {["", "open", "in_progress", "verification", "closed"].map((s) => (
          <Button
            key={s}
            variant={statusFilter === s ? "default" : "outline"}
            size="sm"
            onClick={() => setStatusFilter(s)}
          >
            {s === "" ? t("all") : label("statuses", s, STATUSES)}
          </Button>
        ))}
      </div>

      {/* List */}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : items.length === 0 ? (
        <div className="text-center py-12">
          <CheckCircle className="h-12 w-12 mx-auto text-green-400 mb-4" />
          <h3 className="text-lg font-medium">{t("emptyTitle")}</h3>
          <p className="text-muted-foreground mt-1">{t("emptyHint")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((nc) => (
            <div
              key={nc.id}
              className="rounded-lg border p-4 hover:bg-accent/50 transition-colors cursor-pointer"
              onClick={() => router.push(`/isms/cap/${nc.id}`)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) =>
                activateOnKey(e, () => router.push(`/isms/cap/${nc.id}`))
              }
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <AlertTriangle
                    size={18}
                    className={
                      nc.severity === "major"
                        ? "text-red-500"
                        : "text-yellow-500"
                    }
                  />
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-muted-foreground">
                        {nc.nc_code}
                      </span>
                      <span className="font-medium">{nc.title}</span>
                    </div>
                    <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground">
                      <span>{label("sources", nc.source_type, SOURCES)}</span>
                      {nc.iso_clause && (
                        <span className="font-mono">{nc.iso_clause}</span>
                      )}
                      <span>
                        {t("actions", {
                          count: nc.action_count,
                          completed: nc.completed_actions,
                        })}
                      </span>
                      {nc.due_date && (
                        <span
                          className={
                            new Date(nc.due_date) < new Date() &&
                            nc.status !== "closed"
                              ? "text-red-500 font-medium"
                              : ""
                          }
                        >
                          {t("dueLine", { date: formatDate(nc.due_date) })}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge
                    className={SEVERITY_COLORS[nc.severity] || "bg-gray-100"}
                  >
                    {label("severities", nc.severity, SEVERITIES)}
                  </Badge>
                  <Badge className={STATUS_COLORS[nc.status] || "bg-gray-100"}>
                    {label("statuses", nc.status, STATUSES)}
                  </Badge>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function IsmsCapPage() {
  return (
    <ModuleGate moduleKey="isms">
      <ModuleTabNav />
      <CapInner />
    </ModuleGate>
  );
}
