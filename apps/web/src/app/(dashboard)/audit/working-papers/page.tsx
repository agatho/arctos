"use client";

// [OP-376] The page listed the working papers of an audit given in the URL
// and nothing else: its "Create" button did nothing, a paper could not be
// opened, and no route moved a paper through review. It now selects the
// audit, creates folders and papers, and shows a paper with its content,
// the review workflow (submit, send back, review, approve; the server
// enforces that preparer, reviewer and approver differ) and its review
// notes with replies.

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2, FileText } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useDateFormat } from "@/lib/format-date";

interface WorkingPaper {
  id: string;
  reference: string;
  title: string;
  status: string;
  folderId: string;
}

interface Folder {
  id: string;
  code: string;
  title: string;
}

interface Reply {
  id: string;
  replyText: string;
  authorName: string | null;
  createdAt: string;
}

interface ReviewNote {
  id: string;
  section: string;
  noteText: string;
  severity: string;
  status: string;
  authorName: string | null;
  createdAt: string;
  replies: Reply[];
}

interface PaperDetail extends WorkingPaper {
  objective: string | null;
  scope: string | null;
  procedurePerformed: string | null;
  results: string | null;
  conclusion: string | null;
  folderCode: string;
  folderTitle: string;
  reviewNotes: ReviewNote[];
}

const CONTENT_FIELDS = [
  ["objective", "objective"],
  ["scope", "scope"],
  ["procedurePerformed", "procedure"],
  ["results", "results"],
  ["conclusion", "conclusion"],
] as const;

const STATUS_STYLE: Record<string, string> = {
  draft: "bg-gray-100 text-gray-700 border-gray-200",
  in_review: "bg-blue-100 text-blue-800 border-blue-200",
  needs_revision: "bg-red-100 text-red-800 border-red-200",
  reviewed: "bg-yellow-100 text-yellow-800 border-yellow-200",
  approved: "bg-green-100 text-green-800 border-green-200",
};

async function getData<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(String(res.status));
  const json = await res.json();
  return json.data as T;
}

export default function WorkingPapersPage() {
  return (
    <ModuleGate moduleKey="audit">
      <ModuleTabNav />
      <WorkingPapersInner />
    </ModuleGate>
  );
}

function WorkingPapersInner() {
  const t = useTranslations("auditAdvanced");
  const router = useRouter();
  const searchParams = useSearchParams();
  const auditId = searchParams.get("auditId") ?? "";
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [folderCode, setFolderCode] = useState("");
  const [folderTitle, setFolderTitle] = useState("");
  const [paperFolder, setPaperFolder] = useState("");
  const [paperTitle, setPaperTitle] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const audits = useQuery<Array<{ id: string; title: string }>>({
    queryKey: ["audit", "audits-for-wp"],
    queryFn: () => getData("/api/v1/audit-mgmt/audits?limit=100"),
  });
  const folders = useQuery<Folder[]>({
    queryKey: ["audit", "wp-folders", auditId],
    queryFn: () =>
      getData(`/api/v1/audit-mgmt/working-papers/folders?auditId=${auditId}`),
    enabled: auditId !== "",
  });
  const papers = useQuery<WorkingPaper[]>({
    queryKey: ["audit", "working-papers", auditId],
    queryFn: () =>
      getData(`/api/v1/audit-mgmt/working-papers?auditId=${auditId}&limit=100`),
    enabled: auditId !== "",
  });

  async function post(url: string, body: unknown): Promise<boolean> {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setMessage(t("workingPapers.actionFailed"));
        return false;
      }
      await queryClient.invalidateQueries({ queryKey: ["audit"] });
      return true;
    } finally {
      setBusy(false);
    }
  }

  const folderList = folders.data ?? [];
  const paperList = papers.data ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{t("workingPapers.title")}</h1>
          <p className="mt-1 text-sm text-gray-500">
            {t("workingPapers.subtitle")}
          </p>
        </div>
        <label className="flex flex-col gap-1 text-sm">
          {t("workingPapers.audit")}
          <select
            className="rounded border px-2 py-1.5"
            value={auditId}
            onChange={(e) => {
              setSelected(null);
              router.replace(
                e.target.value
                  ? `/audit/working-papers?auditId=${e.target.value}`
                  : "/audit/working-papers",
              );
            }}
          >
            <option value="">{t("workingPapers.chooseAudit")}</option>
            {(audits.data ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.title}
              </option>
            ))}
          </select>
        </label>
      </div>

      {message && (
        <p role="status" className="text-sm text-red-700">
          {message}
        </p>
      )}

      {auditId === "" ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <FileText className="mx-auto mb-4 h-12 w-12" />
            <p>{t("workingPapers.chooseAuditHint")}</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{t("workingPapers.createWp")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <form
                className="grid gap-3 sm:grid-cols-[8rem_1fr_auto] sm:items-end"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (
                    await post(
                      `/api/v1/audit-mgmt/working-papers/folders?auditId=${auditId}`,
                      { code: folderCode, title: folderTitle },
                    )
                  ) {
                    setFolderCode("");
                    setFolderTitle("");
                  }
                }}
              >
                <label className="flex flex-col gap-1 text-sm">
                  {t("workingPapers.folderCode")}
                  <input
                    className="rounded border px-2 py-1.5"
                    maxLength={20}
                    value={folderCode}
                    onChange={(e) => setFolderCode(e.target.value)}
                    required
                  />
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  {t("workingPapers.folderTitle")}
                  <input
                    className="rounded border px-2 py-1.5"
                    maxLength={500}
                    value={folderTitle}
                    onChange={(e) => setFolderTitle(e.target.value)}
                    required
                  />
                </label>
                <Button
                  type="submit"
                  size="sm"
                  variant="outline"
                  disabled={busy || folderCode === "" || folderTitle === ""}
                >
                  {t("workingPapers.addFolder")}
                </Button>
              </form>
              {folderList.length > 0 && (
                <form
                  className="grid gap-3 sm:grid-cols-[14rem_1fr_auto] sm:items-end"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (
                      await post(
                        `/api/v1/audit-mgmt/working-papers?auditId=${auditId}`,
                        { folderId: paperFolder, title: paperTitle },
                      )
                    ) {
                      setPaperTitle("");
                    }
                  }}
                >
                  <label className="flex flex-col gap-1 text-sm">
                    {t("workingPapers.folder")}
                    <select
                      className="rounded border px-2 py-1.5"
                      value={paperFolder}
                      onChange={(e) => setPaperFolder(e.target.value)}
                      required
                    >
                      <option value="">
                        {t("workingPapers.chooseFolder")}
                      </option>
                      {folderList.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.code} {f.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-sm">
                    {t("workingPapers.paperTitle")}
                    <input
                      className="rounded border px-2 py-1.5"
                      maxLength={500}
                      value={paperTitle}
                      onChange={(e) => setPaperTitle(e.target.value)}
                      required
                    />
                  </label>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={busy || paperFolder === "" || paperTitle === ""}
                  >
                    {t("workingPapers.createWp")}
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>

          {papers.isPending ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          ) : paperList.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("workingPapers.empty")}
            </p>
          ) : (
            <div className="space-y-2">
              {folderList.map((f) => {
                const inFolder = paperList.filter((p) => p.folderId === f.id);
                if (inFolder.length === 0) return null;
                return (
                  <div key={f.id} className="space-y-2">
                    <h2 className="text-sm font-semibold">
                      {f.code} {f.title}
                    </h2>
                    {inFolder
                      .sort((a, b) =>
                        a.reference.localeCompare(b.reference, undefined, {
                          numeric: true,
                        }),
                      )
                      .map((wp) => (
                        <button
                          type="button"
                          key={wp.id}
                          onClick={() => setSelected(wp.id)}
                          className={`flex w-full items-center justify-between rounded border p-3 text-left hover:bg-muted/50 ${selected === wp.id ? "bg-muted/50" : ""}`}
                        >
                          <span className="flex items-center gap-4">
                            <span className="font-mono text-sm font-bold text-muted-foreground">
                              {wp.reference}
                            </span>
                            <span className="font-medium">{wp.title}</span>
                          </span>
                          <Badge
                            variant="outline"
                            className={STATUS_STYLE[wp.status] ?? ""}
                          >
                            {t(`workingPapers.status.${wp.status}`)}
                          </Badge>
                        </button>
                      ))}
                  </div>
                );
              })}
            </div>
          )}

          {selected && (
            <PaperPanel
              key={selected}
              id={selected}
              onChanged={() =>
                queryClient.invalidateQueries({ queryKey: ["audit"] })
              }
            />
          )}
        </>
      )}
    </div>
  );
}

function PaperPanel({
  id,
  onChanged,
}: {
  id: string;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations("auditAdvanced");
  const { formatDateTime } = useDateFormat();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [noteSection, setNoteSection] = useState("general");
  const [noteSeverity, setNoteSeverity] = useState("requires_action");
  const [noteText, setNoteText] = useState("");
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const detail = useQuery<PaperDetail>({
    queryKey: ["audit", "working-paper", id],
    queryFn: () => getData(`/api/v1/audit-mgmt/working-papers/${id}`),
  });

  async function send(url: string, method: string, body: unknown) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setMessage(
          json.code === "segregation_of_duties"
            ? t("workingPapers.threeRoleError")
            : json.code === "open_review_notes"
              ? t("workingPapers.openNotesWarning")
              : t("workingPapers.actionFailed"),
        );
        return false;
      }
      await detail.refetch();
      await onChanged();
      return true;
    } finally {
      setBusy(false);
    }
  }

  if (detail.isPending) {
    return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />;
  }
  if (!detail.data) {
    return (
      <p role="alert" className="text-sm text-red-700">
        {t("workingPapers.loadFailed")}
      </p>
    );
  }

  const wp = detail.data;
  const editable = wp.status === "draft" || wp.status === "needs_revision";
  const changed = Object.keys(draft).length > 0;
  const transition = (newStatus: string) =>
    send(`/api/v1/audit-mgmt/working-papers/${id}/transition`, "POST", {
      newStatus,
    });

  return (
    <Card>
      <CardHeader className="space-y-1">
        <CardTitle>
          <span className="font-mono">{wp.reference}</span> {wp.title}
        </CardTitle>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>
            {wp.folderCode} {wp.folderTitle}
          </span>
          <Badge variant="outline" className={STATUS_STYLE[wp.status] ?? ""}>
            {t(`workingPapers.status.${wp.status}`)}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-3">
          {CONTENT_FIELDS.map(([field, label]) => (
            <label key={field} className="flex flex-col gap-1 text-sm">
              <span className="font-medium">{t(`workingPapers.${label}`)}</span>
              {editable ? (
                <Textarea
                  rows={3}
                  value={draft[field] ?? wp[field] ?? ""}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, [field]: e.target.value }))
                  }
                />
              ) : (
                <span className="whitespace-pre-wrap">{wp[field] || "—"}</span>
              )}
            </label>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          {editable && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !changed}
              onClick={async () => {
                if (
                  await send(
                    `/api/v1/audit-mgmt/working-papers/${id}`,
                    "PATCH",
                    draft,
                  )
                ) {
                  setDraft({});
                }
              }}
            >
              {t("workingPapers.save")}
            </Button>
          )}
          {editable && (
            <Button
              size="sm"
              disabled={busy || changed}
              onClick={() => transition("in_review")}
            >
              {t("workingPapers.submit")}
            </Button>
          )}
          {wp.status === "in_review" && (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => transition("needs_revision")}
              >
                {t("workingPapers.sendBack")}
              </Button>
              <Button
                size="sm"
                disabled={busy}
                onClick={() => transition("reviewed")}
              >
                {t("workingPapers.markReviewed")}
              </Button>
            </>
          )}
          {wp.status === "reviewed" && (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => transition("approved")}
            >
              {t("workingPapers.approve")}
            </Button>
          )}
        </div>
        {message && (
          <p role="status" className="text-sm text-red-700">
            {message}
          </p>
        )}

        <div className="space-y-3">
          <h3 className="text-sm font-semibold">
            {t("workingPapers.reviewNotes")}
          </h3>
          {wp.reviewNotes.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("workingPapers.noNotes")}
            </p>
          ) : (
            <ul className="space-y-3">
              {wp.reviewNotes.map((n) => (
                <li key={n.id} className="space-y-2 rounded border p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">
                      {t(`workingPapers.severity.${n.severity}`)}
                    </Badge>
                    <Badge variant="outline">
                      {t(`workingPapers.noteStatus.${n.status}`)}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {t(`workingPapers.section.${n.section}`)} ·{" "}
                      {n.authorName ?? "—"} · {formatDateTime(n.createdAt)}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap">{n.noteText}</p>
                  {n.replies.map((r) => (
                    <div key={r.id} className="ml-4 border-l pl-3">
                      <p className="whitespace-pre-wrap">{r.replyText}</p>
                      <span className="text-xs text-muted-foreground">
                        {r.authorName ?? "—"} · {formatDateTime(r.createdAt)}
                      </span>
                    </div>
                  ))}
                  {n.status !== "closed" && (
                    <div className="flex flex-wrap items-end gap-2">
                      <Textarea
                        rows={1}
                        className="min-w-[16rem] flex-1"
                        aria-label={t("workingPapers.reply")}
                        placeholder={t("workingPapers.reply")}
                        value={replies[n.id] ?? ""}
                        onChange={(e) =>
                          setReplies((s) => ({ ...s, [n.id]: e.target.value }))
                        }
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy || !(replies[n.id] ?? "").trim()}
                        onClick={async () => {
                          if (
                            await send(
                              `/api/v1/audit-mgmt/wp-review-notes/${n.id}/replies`,
                              "POST",
                              { replyText: replies[n.id]!.trim() },
                            )
                          ) {
                            setReplies((s) => ({ ...s, [n.id]: "" }));
                          }
                        }}
                      >
                        {t("workingPapers.sendReply")}
                      </Button>
                      {n.status === "open" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            send(
                              `/api/v1/audit-mgmt/wp-review-notes/${n.id}`,
                              "PATCH",
                              { status: "addressed" },
                            )
                          }
                        >
                          {t("workingPapers.markAddressed")}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          send(
                            `/api/v1/audit-mgmt/wp-review-notes/${n.id}`,
                            "PATCH",
                            { status: "closed" },
                          )
                        }
                      >
                        {t("workingPapers.closeNote")}
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}

          {wp.status === "in_review" && (
            <form
              className="space-y-2 rounded border p-3"
              onSubmit={async (e) => {
                e.preventDefault();
                if (
                  await send(
                    `/api/v1/audit-mgmt/working-papers/${id}/review-notes`,
                    "POST",
                    {
                      section: noteSection,
                      severity: noteSeverity,
                      noteText: noteText.trim(),
                    },
                  )
                ) {
                  setNoteText("");
                }
              }}
            >
              <div className="flex flex-wrap gap-3">
                <label className="flex flex-col gap-1 text-sm">
                  {t("workingPapers.sectionLabel")}
                  <select
                    className="rounded border px-2 py-1.5"
                    value={noteSection}
                    onChange={(e) => setNoteSection(e.target.value)}
                  >
                    {[
                      "objective",
                      "scope",
                      "procedure",
                      "results",
                      "conclusion",
                      "general",
                    ].map((s) => (
                      <option key={s} value={s}>
                        {t(`workingPapers.section.${s}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  {t("workingPapers.severityLabel")}
                  <select
                    className="rounded border px-2 py-1.5"
                    value={noteSeverity}
                    onChange={(e) => setNoteSeverity(e.target.value)}
                  >
                    {["informational", "requires_action", "blocking"].map(
                      (s) => (
                        <option key={s} value={s}>
                          {t(`workingPapers.severity.${s}`)}
                        </option>
                      ),
                    )}
                  </select>
                </label>
              </div>
              <Textarea
                rows={2}
                aria-label={t("workingPapers.addNote")}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
              />
              <Button
                type="submit"
                size="sm"
                disabled={busy || noteText.trim() === ""}
              >
                {t("workingPapers.addNote")}
              </Button>
            </form>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
