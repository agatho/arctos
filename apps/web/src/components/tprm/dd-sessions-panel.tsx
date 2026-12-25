"use client";

// [OP-484] Supplier questionnaires on the vendor page: invite a supplier to
// a published template (POST /vendors/:id/dd/invite, which mails the portal
// link), follow each session, extend or revoke it, and open its results.
// [OP-507] An open session can get a new link (the old one stops working,
// the answers stay), for a link that was lost or never delivered.
// The page used to offer a button that created a legacy record with a link
// to an API, and no way to reach a session at all.

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Copy, Loader2, Send } from "lucide-react";
import { toast } from "sonner";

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
import { ErrorRetry } from "@/components/ui/error-retry";
import { fetchAllPages, apiErrorFromResponse } from "@/lib/api-client";
import { useDateFormat } from "@/lib/format-date";
import { useApiErrorMessage } from "@/lib/api-error-message";

interface DdSessionRow {
  id: string;
  dueDiligenceId: string | null;
  templateName: string;
  templateVersion: number;
  status: "invited" | "in_progress" | "submitted" | "expired" | "revoked";
  progressPercent: number;
  totalScore: number | null;
  maxPossibleScore: number | null;
  supplierEmail: string;
  supplierName: string | null;
  invitedAt: string;
  tokenExpiresAt: string;
  submittedAt: string | null;
  acceptedAt: string | null;
}

interface TemplateOption {
  id: string;
  name: string;
  status: string;
  version: number;
}

interface Contact {
  name?: unknown;
  email?: unknown;
  isPrimary?: unknown;
}

const STATUS_COLORS: Record<DdSessionRow["status"], string> = {
  invited: "bg-blue-100 text-blue-900 border-blue-200",
  in_progress: "bg-yellow-100 text-yellow-900 border-yellow-200",
  submitted: "bg-green-100 text-green-900 border-green-200",
  expired: "bg-gray-100 text-gray-700 border-gray-200",
  revoked: "bg-gray-200 text-gray-600 border-gray-300",
};

const OPEN_STATUSES: ReadonlyArray<DdSessionRow["status"]> = [
  "invited",
  "in_progress",
];

/** yyyy-mm-dd of today + days, for a date input. */
function dayInput(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

/** End of the chosen day, so a deadline "on the 15th" includes the 15th. */
function endOfDay(day: string): string {
  return new Date(`${day}T23:59:59`).toISOString();
}

export function DdSessionsPanel({
  vendorId,
  contacts,
  legacyRecords,
}: {
  vendorId: string;
  contacts: Contact[];
  legacyRecords: Array<Record<string, unknown>>;
}) {
  const t = useTranslations("tprm.dd");
  const apiErrorMessage = useApiErrorMessage();
  // [OP-506] A failed request in the reader's language; the server's text
  // is not appended to the page's sentence any more.
  const failure = async (res: Response, fallback: string) =>
    apiErrorMessage(await apiErrorFromResponse(res), fallback);
  const { formatDate } = useDateFormat();
  const queryClient = useQueryClient();
  const { data: auth } = useSession();
  const currentOrgId =
    auth?.user?.currentOrgId ?? auth?.user?.roles?.[0]?.orgId;
  // Same roles as the invite, extend and revoke routes.
  const canManage =
    auth?.user?.roles?.some(
      (r) =>
        r.orgId === currentOrgId &&
        (r.role === "admin" || r.role === "risk_manager"),
    ) ?? false;

  const sessionsKey = ["vendors", vendorId, "dd-sessions"];
  const {
    data: sessions = [],
    isPending,
    isError,
    refetch,
  } = useQuery<DdSessionRow[]>({
    queryKey: sessionsKey,
    queryFn: async () => {
      const res = await fetch(`/api/v1/vendors/${vendorId}/dd-sessions`);
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()) as { data: DdSessionRow[] }).data;
    },
  });

  const [inviteOpen, setInviteOpen] = useState(false);
  const { data: templates = [], isPending: templatesLoading } = useQuery<
    TemplateOption[]
  >({
    queryKey: ["questionnaire-templates", "list"],
    queryFn: () =>
      fetchAllPages<TemplateOption>("/api/v1/questionnaire-templates"),
    enabled: inviteOpen,
  });
  const published = templates.filter((tpl) => tpl.status === "published");

  const primary =
    contacts.find((c) => c.isPrimary === true && c.email) ??
    contacts.find((c) => c.email);
  const [templateId, setTemplateId] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [supplierEmail, setSupplierEmail] = useState("");
  const [language, setLanguage] = useState<"de" | "en">("de");
  const [deadline, setDeadline] = useState(dayInput(21));
  const [sending, setSending] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [sentLink, setSentLink] = useState<{
    url: string;
    mailStatus: string;
    to: string;
  } | null>(null);

  const [extendId, setExtendId] = useState<string | null>(null);
  const [extendDay, setExtendDay] = useState(dayInput(14));
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [newLinkId, setNewLinkId] = useState<string | null>(null);
  const [issuedLink, setIssuedLink] = useState<{
    url: string;
    mailStatus: string;
    to: string;
  } | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  const openInvite = () => {
    setTemplateId("");
    setSupplierName(primary?.name ? String(primary.name) : "");
    setSupplierEmail(primary?.email ? String(primary.email) : "");
    setLanguage("de");
    setDeadline(dayInput(21));
    setInviteError(null);
    setSentLink(null);
    setInviteOpen(true);
  };

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: sessionsKey });

  const sendInvite = async () => {
    setSending(true);
    setInviteError(null);
    try {
      const res = await fetch(`/api/v1/vendors/${vendorId}/dd/invite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          templateId: templateId || published[0]?.id,
          supplierName,
          supplierEmail,
          language,
          deadline: endOfDay(deadline),
        }),
      });
      if (!res.ok) {
        setInviteError(await failure(res, t("inviteFailed")));
        return;
      }
      const json = (await res.json()) as {
        portalUrl: string;
        mailStatus: string;
      };
      setSentLink({
        url: json.portalUrl,
        mailStatus: json.mailStatus,
        to: supplierEmail,
      });
      toast.success(t("sent"));
      void refresh();
    } catch {
      setInviteError(t("inviteFailed"));
    } finally {
      setSending(false);
    }
  };

  const extend = async (id: string) => {
    setRowError(null);
    const res = await fetch(`/api/v1/dd-sessions/${id}/extend`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ newDeadline: endOfDay(extendDay) }),
    });
    if (!res.ok) {
      setRowError(await failure(res, t("extendFailed")));
      return;
    }
    setExtendId(null);
    void refresh();
  };

  const revoke = async (id: string) => {
    setRowError(null);
    const res = await fetch(`/api/v1/dd-sessions/${id}/revoke`, {
      method: "DELETE",
    });
    if (!res.ok) {
      setRowError(await failure(res, t("revokeFailed")));
      return;
    }
    setRevokeId(null);
    void refresh();
  };

  const issueNewLink = async (s: DdSessionRow) => {
    setRowError(null);
    const res = await fetch(`/api/v1/dd-sessions/${s.id}/reissue-link`, {
      method: "POST",
    });
    if (!res.ok) {
      setRowError(await failure(res, t("newLinkFailed")));
      return;
    }
    const json = (await res.json()) as {
      portalUrl: string;
      mailStatus: string;
    };
    setNewLinkId(null);
    setIssuedLink({
      url: json.portalUrl,
      mailStatus: json.mailStatus,
      to: s.supplierEmail,
    });
    void refresh();
  };

  // Legacy records created together with a session are shown as the session.
  const sessionRecordIds = new Set(sessions.map((s) => s.dueDiligenceId));
  const legacyOnly = legacyRecords.filter(
    (r) => !sessionRecordIds.has(String(r.id)),
  );

  const canInvite =
    (templateId || published[0]?.id) &&
    supplierName.trim() &&
    supplierEmail.trim() &&
    deadline;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-gray-900">{t("history")}</h3>
        {canManage && (
          <Button size="sm" onClick={openInvite}>
            <Send size={14} /> {t("send")}
          </Button>
        )}
      </div>

      {rowError && (
        <p role="alert" className="text-sm text-red-600">
          {rowError}
        </p>
      )}

      {isError ? (
        <ErrorRetry onRetry={() => void refetch()} />
      ) : isPending ? (
        <Loader2 size={18} className="animate-spin text-gray-400" />
      ) : sessions.length === 0 && legacyOnly.length === 0 ? (
        <p className="text-sm text-gray-400">{t("noRecords")}</p>
      ) : (
        <div className="space-y-2">
          {sessions.map((s) => (
            <div
              key={s.id}
              className="rounded border border-gray-200 bg-white px-4 py-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-gray-900">
                  {s.templateName}{" "}
                  <span className="text-gray-400">v{s.templateVersion}</span>
                </span>
                <div className="flex items-center gap-2">
                  {s.acceptedAt && (
                    <Badge
                      variant="outline"
                      className="bg-green-50 text-green-800 border-green-200"
                    >
                      {t("accepted")}
                    </Badge>
                  )}
                  <Badge variant="outline" className={STATUS_COLORS[s.status]}>
                    {t(`sessionStatus.${s.status}`)}
                  </Badge>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-xs text-gray-500">
                <span>
                  {s.supplierName ?? ""} &lt;{s.supplierEmail}&gt;
                </span>
                <span>
                  {t("sentAt")}: {formatDate(s.invitedAt)}
                </span>
                <span>
                  {t("deadline")}: {formatDate(s.tokenExpiresAt)}
                </span>
                <span>{t("progress", { percent: s.progressPercent })}</span>
                {s.submittedAt && (
                  <span>
                    {t("submittedAt")}: {formatDate(s.submittedAt)}
                  </span>
                )}
                {s.totalScore !== null && s.maxPossibleScore !== null && (
                  <span>
                    {t("score", {
                      score: s.totalScore,
                      max: s.maxPossibleScore,
                    })}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-2">
                {(s.status === "submitted" || s.status === "in_progress") && (
                  <Link
                    href={`/tprm/vendors/${vendorId}/dd/${s.id}/results`}
                    className="text-xs font-medium text-blue-600 hover:underline"
                  >
                    {t("results")}
                  </Link>
                )}
                {canManage &&
                  (OPEN_STATUSES.includes(s.status) ||
                    s.status === "expired") &&
                  (extendId === s.id ? (
                    <span className="flex items-center gap-2">
                      <input
                        type="date"
                        aria-label={t("newDeadline")}
                        value={extendDay}
                        min={dayInput(1)}
                        onChange={(e) => setExtendDay(e.target.value)}
                        className="h-7 rounded border border-gray-300 px-2 text-xs"
                      />
                      <Button size="sm" onClick={() => void extend(s.id)}>
                        {t("save")}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setExtendId(null)}
                      >
                        {t("cancel")}
                      </Button>
                    </span>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setExtendDay(dayInput(14));
                        setExtendId(s.id);
                      }}
                    >
                      {t("extend")}
                    </Button>
                  ))}
                {canManage &&
                  OPEN_STATUSES.includes(s.status) &&
                  (newLinkId === s.id ? (
                    <span className="flex items-center gap-2 text-xs text-gray-700">
                      {t("confirmNewLink")}
                      <Button size="sm" onClick={() => void issueNewLink(s)}>
                        {t("newLink")}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setNewLinkId(null)}
                      >
                        {t("cancel")}
                      </Button>
                    </span>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setNewLinkId(s.id)}
                    >
                      {t("newLink")}
                    </Button>
                  ))}
                {canManage &&
                  OPEN_STATUSES.includes(s.status) &&
                  (revokeId === s.id ? (
                    <span className="flex items-center gap-2 text-xs text-red-700">
                      {t("confirmRevoke")}
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => void revoke(s.id)}
                      >
                        {t("revoke")}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setRevokeId(null)}
                      >
                        {t("cancel")}
                      </Button>
                    </span>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setRevokeId(s.id)}
                    >
                      {t("revoke")}
                    </Button>
                  ))}
              </div>
            </div>
          ))}

          {legacyOnly.length > 0 && (
            <div className="pt-2">
              <p className="text-xs font-medium text-gray-500 mb-1">
                {t("legacyRecords")}
              </p>
              {legacyOnly.map((dd) => (
                <div
                  key={String(dd.id)}
                  className="rounded border border-gray-100 bg-gray-50 px-4 py-2 text-xs text-gray-600"
                >
                  {t("questionnaire")} {String(dd.questionnaireVersion ?? "v1")}{" "}
                  · {t("sentAt")}:{" "}
                  {dd.sentAt ? formatDate(String(dd.sentAt)) : "—"}
                  {dd.riskScore != null && (
                    <>
                      {" "}
                      · {t("riskScore")}: {String(dd.riskScore)}
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <Dialog
        open={issuedLink !== null}
        onOpenChange={(open) => !open && setIssuedLink(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("newLinkTitle")}</DialogTitle>
            <DialogDescription>{t("newLinkDescription")}</DialogDescription>
          </DialogHeader>
          {issuedLink && (
            <PortalLinkHandOver
              link={issuedLink}
              queuedText={t("linkMailQueued", { to: issuedLink.to })}
              notSentText={t("linkMailNotSent", { to: issuedLink.to })}
              onClose={() => setIssuedLink(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("send")}</DialogTitle>
            <DialogDescription>{t("inviteDescription")}</DialogDescription>
          </DialogHeader>
          {sentLink ? (
            <PortalLinkHandOver
              link={sentLink}
              queuedText={t("mailQueued", { to: sentLink.to })}
              notSentText={t("mailNotSent", { to: sentLink.to })}
              onClose={() => setInviteOpen(false)}
            />
          ) : (
            <div className="space-y-3 py-2">
              {templatesLoading ? (
                <Loader2 size={18} className="animate-spin text-gray-400" />
              ) : published.length === 0 ? (
                <p className="text-sm text-gray-600">
                  {t("noPublishedTemplate")}{" "}
                  <Link
                    href="/tprm/questionnaires"
                    className="text-blue-600 hover:underline"
                  >
                    {t("toTemplates")}
                  </Link>
                </p>
              ) : (
                <>
                  <label className="block text-sm font-medium text-gray-700">
                    {t("template")}
                    <select
                      value={templateId || published[0]?.id}
                      onChange={(e) => setTemplateId(e.target.value)}
                      className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                    >
                      {published.map((tpl) => (
                        <option key={tpl.id} value={tpl.id}>
                          {tpl.name} (v{tpl.version})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-sm font-medium text-gray-700">
                    {t("supplierName")}
                    <input
                      value={supplierName}
                      onChange={(e) => setSupplierName(e.target.value)}
                      className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="block text-sm font-medium text-gray-700">
                    {t("supplierEmail")}
                    <input
                      type="email"
                      value={supplierEmail}
                      onChange={(e) => setSupplierEmail(e.target.value)}
                      className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block text-sm font-medium text-gray-700">
                      {t("language")}
                      <select
                        value={language}
                        onChange={(e) =>
                          setLanguage(e.target.value === "en" ? "en" : "de")
                        }
                        className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                      >
                        <option value="de">{t("languages.de")}</option>
                        <option value="en">{t("languages.en")}</option>
                      </select>
                    </label>
                    <label className="block text-sm font-medium text-gray-700">
                      {t("deadline")}
                      <input
                        type="date"
                        value={deadline}
                        min={dayInput(1)}
                        onChange={(e) => setDeadline(e.target.value)}
                        className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                      />
                    </label>
                  </div>
                </>
              )}
              {inviteError && (
                <p role="alert" className="text-sm text-red-600">
                  {inviteError}
                </p>
              )}
              <DialogFooter>
                <Button variant="outline" onClick={() => setInviteOpen(false)}>
                  {t("cancel")}
                </Button>
                <Button
                  onClick={() => void sendInvite()}
                  disabled={!canInvite || sending || published.length === 0}
                >
                  {sending && <Loader2 size={14} className="animate-spin" />}
                  {t("sendInvite")}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The portal link, shown once, with what happened to its mail. */
function PortalLinkHandOver({
  link,
  queuedText,
  notSentText,
  onClose,
}: {
  link: { url: string; mailStatus: string };
  queuedText: string;
  notSentText: string;
  onClose: () => void;
}) {
  const t = useTranslations("tprm.dd");
  return (
    <div className="space-y-3 py-2">
      <p className="text-sm text-gray-700">
        {link.mailStatus === "queued" ? queuedText : notSentText}
      </p>
      <div className="flex items-center gap-2">
        <input
          readOnly
          aria-label={t("portalLink")}
          value={link.url}
          className="flex-1 rounded border border-gray-300 bg-gray-50 px-2 py-1 text-xs"
        />
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            void navigator.clipboard
              .writeText(link.url)
              .then(() => toast.success(t("linkCopied")));
          }}
        >
          <Copy size={14} /> {t("copyLink")}
        </Button>
      </div>
      <p className="text-xs text-gray-500">{t("linkOnce")}</p>
      <DialogFooter>
        <Button onClick={onClose}>{t("close")}</Button>
      </DialogFooter>
    </div>
  );
}
