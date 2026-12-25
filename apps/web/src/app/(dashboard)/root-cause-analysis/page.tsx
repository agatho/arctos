"use client";

// [OP-422] Texts were hard-coded (the default locale is English); they come from `auditAdvanced.rootCauseAnalysisPage` now.
// [OP-472] Analyses are created, worked on (root causes, actions) and moved
// through open -> in_progress -> completed -> closed via
// /api/v1/root-cause-analysis.

import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2, Plus, GitBranch, Calendar, X } from "lucide-react";
import { RCA_TRANSITIONS, type RcaStatus } from "@grc/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useDateFormat } from "@/lib/format-date";
import { sendJson } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { usePickerOptions } from "@/hooks/use-picker-options";

interface Cause {
  description: string;
  category?: string;
}

interface Action {
  description: string;
  status?: "planned" | "in_progress" | "done";
}

interface RCA {
  id: string;
  title: string;
  description: string | null;
  methodology: string;
  status: string;
  findingId: string | null;
  ownerName: string | null;
  dueDate: string | null;
  rootCausesCount: number;
  rootCauses: Cause[];
  contributingFactors: Cause[];
  correctiveActions: Action[];
  preventiveActions: Action[];
  createdAt: string;
}

const METHODOLOGIES = ["5_why", "fishbone", "fault_tree", "pareto", "fmea"];

const RCA_STATUSES = ["open", "in_progress", "completed", "closed"];

const statusColors: Record<string, string> = {
  open: "bg-red-100 text-red-900 border-red-300",
  in_progress: "bg-yellow-100 text-yellow-900 border-yellow-300",
  completed: "bg-green-100 text-green-900 border-green-300",
  closed: "bg-gray-100 text-gray-900 border-gray-300",
};

const LIST_KEY = ["audit", "root-cause-analyses"];
const SELECT_CLASS =
  "mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm";

export default function RootCauseAnalysisPage() {
  const { formatDate } = useDateFormat();
  const t = useTranslations("auditAdvanced.rootCauseAnalysisPage");
  const methodologyLabel = (v: string) =>
    METHODOLOGIES.includes(v) ? t(`methodologies.${v}`) : v;
  const statusLabel = (v: string) =>
    RCA_STATUSES.includes(v) ? t(`status.${v}`) : v;
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const { data: analyses = [], isPending: loading } = useQuery<RCA[]>({
    queryKey: LIST_KEY,
    queryFn: async () => {
      const res = await fetch("/api/v1/root-cause-analysis?limit=50");
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as RCA[];
    },
  });
  const selected = analyses.find((a) => a.id === selectedId) ?? null;

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t("title")}</h1>
          <p className="text-sm text-gray-500 mt-1">{t("subtitle")}</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus size={14} className="mr-1.5" />
          {t("createAnalysis")}
        </Button>
      </div>

      {/* Methodology Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {METHODOLOGIES.map((key) => (
          <Card key={key} className="text-center">
            <CardContent className="p-4">
              <GitBranch size={20} className="mx-auto text-blue-600 mb-2" />
              <p className="text-xs font-medium text-gray-700">
                {methodologyLabel(key)}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* RCA List */}
      {analyses.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-200 bg-gray-50 py-12">
          <GitBranch size={32} className="text-gray-400 mb-3" />
          <p className="text-sm font-medium text-gray-500">
            {t("empty.title")}
          </p>
          <p className="text-xs text-gray-400 mt-1">{t("empty.description")}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {analyses.map((rca) => (
            <button
              type="button"
              key={rca.id}
              onClick={() => setSelectedId(rca.id)}
              className="flex w-full items-center gap-4 rounded-lg border border-gray-200 bg-white px-4 py-3 text-left hover:border-blue-300 transition-colors"
            >
              <GitBranch size={16} className="text-blue-600 shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-900 truncate">
                  {rca.title}
                </p>
                <div className="flex items-center gap-2 mt-0.5">
                  <Badge variant="outline" className="text-[10px]">
                    {methodologyLabel(rca.methodology)}
                  </Badge>
                  {rca.rootCausesCount > 0 && (
                    <span className="text-[10px] text-gray-400">
                      {t("rootCausesIdentified", {
                        count: rca.rootCausesCount,
                      })}
                    </span>
                  )}
                </div>
              </div>
              <Badge
                variant="outline"
                className={`text-xs ${statusColors[rca.status] ?? ""}`}
              >
                {statusLabel(rca.status)}
              </Badge>
              {rca.dueDate && (
                <span className="text-xs text-gray-400 shrink-0">
                  <Calendar size={12} className="inline mr-1" />
                  {formatDate(rca.dueDate)}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      <CreateAnalysisDialog open={createOpen} onOpenChange={setCreateOpen} />
      <AnalysisDialog analysis={selected} onClose={() => setSelectedId(null)} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// [OP-472] Create an analysis
// ---------------------------------------------------------------------------

function CreateAnalysisDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("auditAdvanced.rootCauseAnalysisPage");
  const apiErrorMessage = useApiErrorMessage();
  const id = useId();
  const queryClient = useQueryClient();
  const findings = usePickerOptions("findings", open);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(form: FormData) {
    setBusy(true);
    setError(null);
    const text = (k: string) => {
      const v = String(form.get(k) ?? "").trim();
      return v === "" ? undefined : v;
    };
    try {
      await sendJson("/api/v1/root-cause-analysis", "POST", {
        title: text("title"),
        description: text("description"),
        methodology: text("methodology"),
        findingId: text("findingId"),
        dueDate: text("dueDate"),
      });
      await queryClient.invalidateQueries({ queryKey: LIST_KEY });
      onOpenChange(false);
    } catch (err) {
      setError(apiErrorMessage(err, t("form.error")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("createAnalysis")}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(new FormData(e.currentTarget));
          }}
        >
          <div>
            <label htmlFor={`${id}-title`} className="text-sm font-medium">
              {t("form.title")}
            </label>
            <Input id={`${id}-title`} name="title" required maxLength={500} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${id}-method`} className="text-sm font-medium">
                {t("form.methodology")}
              </label>
              <select
                id={`${id}-method`}
                name="methodology"
                className={SELECT_CLASS}
              >
                {METHODOLOGIES.map((m) => (
                  <option key={m} value={m}>
                    {t(`methodologies.${m}`)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`${id}-due`} className="text-sm font-medium">
                {t("form.dueDate")}
              </label>
              <Input id={`${id}-due`} name="dueDate" type="date" />
            </div>
          </div>
          <div>
            <label htmlFor={`${id}-finding`} className="text-sm font-medium">
              {t("form.finding")}
            </label>
            <select
              id={`${id}-finding`}
              name="findingId"
              className={SELECT_CLASS}
            >
              <option value="">{t("form.none")}</option>
              {(findings.data ?? []).map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor={`${id}-description`}
              className="text-sm font-medium"
            >
              {t("form.description")}
            </label>
            <Textarea id={`${id}-description`} name="description" rows={3} />
          </div>
          {findings.isError && (
            <p className="text-sm text-red-600">{t("form.optionsError")}</p>
          )}
          {error && <p className="text-sm text-red-600">{error}</p>}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t("form.save")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// [OP-472] Work on an analysis
// ---------------------------------------------------------------------------

type ListKey =
  | "rootCauses"
  | "contributingFactors"
  | "correctiveActions"
  | "preventiveActions";

const LISTS: ListKey[] = [
  "rootCauses",
  "contributingFactors",
  "correctiveActions",
  "preventiveActions",
];

function AnalysisDialog({
  analysis,
  onClose,
}: {
  analysis: RCA | null;
  onClose: () => void;
}) {
  const t = useTranslations("auditAdvanced.rootCauseAnalysisPage");
  const apiErrorMessage = useApiErrorMessage();
  const id = useId();
  const queryClient = useQueryClient();
  const [drafts, setDrafts] = useState<Record<ListKey, string>>({
    rootCauses: "",
    contributingFactors: "",
    correctiveActions: "",
    preventiveActions: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function act(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: LIST_KEY });
    } catch (err) {
      setError(apiErrorMessage(err, t("form.error")));
    } finally {
      setBusy(false);
    }
  }

  function updateList(list: ListKey, next: Array<Cause | Action>) {
    if (!analysis) return;
    void act(() =>
      sendJson(`/api/v1/root-cause-analysis/${analysis.id}`, "PATCH", {
        [list]: next,
      }),
    );
  }

  const readOnly = analysis?.status === "closed";
  const nextStatuses = analysis
    ? (RCA_TRANSITIONS[analysis.status as RcaStatus] ?? [])
    : [];

  return (
    <Dialog
      open={analysis !== null}
      onOpenChange={(open) => {
        if (!open) {
          setError(null);
          onClose();
        }
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        {analysis && (
          <>
            <DialogHeader>
              <DialogTitle>{analysis.title}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 text-sm">
              <div className="flex flex-wrap gap-2">
                <Badge
                  variant="outline"
                  className={statusColors[analysis.status] ?? ""}
                >
                  {RCA_STATUSES.includes(analysis.status)
                    ? t(`status.${analysis.status}`)
                    : analysis.status}
                </Badge>
                <Badge variant="outline">
                  {METHODOLOGIES.includes(analysis.methodology)
                    ? t(`methodologies.${analysis.methodology}`)
                    : analysis.methodology}
                </Badge>
                {analysis.ownerName && (
                  <span className="text-gray-500">
                    {t("detail.owner")}: {analysis.ownerName}
                  </span>
                )}
              </div>
              {analysis.description && (
                <p className="whitespace-pre-wrap text-gray-700">
                  {analysis.description}
                </p>
              )}

              {LISTS.map((list) => {
                const items = (analysis[list] ?? []) as Array<Cause | Action>;
                const isAction =
                  list === "correctiveActions" || list === "preventiveActions";
                return (
                  <div key={list} className="space-y-1">
                    <p className="font-medium">{t(`detail.lists.${list}`)}</p>
                    {items.length === 0 ? (
                      <p className="text-xs text-gray-400">
                        {t("detail.emptyList")}
                      </p>
                    ) : (
                      <ul className="space-y-1">
                        {items.map((item, idx) => (
                          <li
                            key={`${list}-${idx}`}
                            className="flex items-start gap-2 rounded bg-gray-50 px-2 py-1"
                          >
                            <span className="flex-1">{item.description}</span>
                            {!readOnly && (
                              <button
                                type="button"
                                aria-label={t("detail.remove")}
                                title={t("detail.remove")}
                                disabled={busy}
                                className="text-gray-400 hover:text-red-600"
                                onClick={() =>
                                  updateList(
                                    list,
                                    items.filter((_, i) => i !== idx),
                                  )
                                }
                              >
                                <X size={14} />
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {!readOnly && (
                      <div className="flex gap-2">
                        <label htmlFor={`${id}-${list}`} className="sr-only">
                          {t(`detail.lists.${list}`)}
                        </label>
                        <Input
                          id={`${id}-${list}`}
                          value={drafts[list]}
                          placeholder={t("detail.addPlaceholder")}
                          onChange={(e) =>
                            setDrafts((d) => ({ ...d, [list]: e.target.value }))
                          }
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy || drafts[list].trim() === ""}
                          onClick={() => {
                            const description = drafts[list].trim();
                            updateList(list, [
                              ...items,
                              isAction
                                ? { description, status: "planned" }
                                : { description },
                            ]);
                            setDrafts((d) => ({ ...d, [list]: "" }));
                          }}
                        >
                          {t("detail.add")}
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}

              {error && <p className="text-red-600">{error}</p>}
              {nextStatuses.length > 0 && (
                <div className="flex flex-wrap gap-2 border-t pt-3">
                  {nextStatuses.map((status) => (
                    <Button
                      key={status}
                      size="sm"
                      variant={
                        status === "open" ||
                        (status === "in_progress" &&
                          analysis.status === "completed")
                          ? "outline"
                          : "default"
                      }
                      disabled={busy}
                      onClick={() =>
                        void act(() =>
                          sendJson(
                            `/api/v1/root-cause-analysis/${analysis.id}/transition`,
                            "POST",
                            { status },
                          ),
                        )
                      }
                    >
                      {t(`detail.moveTo.${status}`)}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
