"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import {
  FileText,
  Trash2,
  Download,
  Loader2,
  Plus,
  ExternalLink,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { UnvalidatedJson } from "@/lib/unvalidated-json";
import { enumLabel } from "@/lib/enum-label";
import {
  DOCUMENT_LINK_WRITE_ROLES,
  isAuditorDocumentLinkType,
} from "@grc/shared";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";

const AUDITOR_ROLE = ["auditor"] as const;

interface LinkedDocument {
  link_id: string;
  link_description: string | null;
  linked_at: string;
  document_id: string;
  title: string;
  category: string;
  status: string;
  current_version: number;
  file_name: string | null;
  file_size: number | null;
  mime_type: string | null;
  published_at: string | null;
  updated_at: string;
}

interface EntityDocumentsPanelProps {
  entityType: string;
  entityId: string;
}

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-gray-100 text-gray-700",
  in_review: "bg-yellow-100 text-yellow-700",
  approved: "bg-blue-100 text-blue-700",
  // [ARCTOS-FULL-2026-08-31 · OP-049] 4.497:1 — the only pair of the
  // -100/-700 family below 4.5.
  published: "bg-green-100 text-green-800",
  archived: "bg-gray-100 text-gray-500",
};

function formatFileSize(bytes: number | null): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function EntityDocumentsPanel({
  entityType,
  entityId,
}: EntityDocumentsPanelProps) {
  const t = useTranslations("documents");
  const tLinks = useTranslations("documentSignature.entityLinks");
  const apiErrorMessage = useApiErrorMessage();
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  // [OP-523] POST/DELETE /api/v1/entity-documents admit the linking roles
  // and the auditor; an auditor-only user may touch links to audit records
  // only, so the buttons are offered on audit records alone.
  const canLinkAll = useHasOrgRole(DOCUMENT_LINK_WRITE_ROLES);
  const isAuditor = useHasOrgRole(AUDITOR_ROLE);
  const canLink =
    canLinkAll || (isAuditor && isAuditorDocumentLinkType(entityType));
  const [searchDoc, setSearchDoc] = useState("");

  // [Wave 7b · OP-080, Shape A] Both fetches of this panel lived in effects
  // that wrote result and loading state back synchronously
  // (`react-hooks/set-state-in-effect`, two occurrences). They are the
  // textbook case of Shape A and move to `@tanstack/react-query`.
  //
  // The second fetch — the selectable documents — is only needed while the
  // link dialog is open. `enabled` says exactly that; previously an
  // `if (linkDialogOpen)` in the effect body did it, which was the same
  // condition but left the result of the last call standing in state.
  const {
    data: docs = [],
    isPending: loading,
    refetch: refetchLinkedDocs,
  } = useQuery<LinkedDocument[]>({
    queryKey: ["entity-documents", entityType, entityId],
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/entity-documents?entityType=${entityType}&entityId=${entityId}`,
      );
      if (!res.ok) return [];
      return ((await res.json()).data ?? []) as LinkedDocument[];
    },
  });

  const fetchLinkedDocs = useCallback(async () => {
    await refetchLinkedDocs();
  }, [refetchLinkedDocs]);

  const { data: availableDocs = [], isFetching: loadingAvailable } = useQuery<
    Array<{ id: string; title: string; category: string; status: string }>
  >({
    queryKey: ["documents", "available", searchDoc],
    enabled: linkDialogOpen,
    queryFn: async () => {
      const params = new URLSearchParams({ limit: "50" });
      if (searchDoc) params.set("search", searchDoc);
      const res = await fetch(`/api/v1/documents?${params}`);
      if (!res.ok) return [];
      const json = await res.json();
      return ((json.data ?? []) as UnvalidatedJson[]).map((d) => ({
        id: d.id as string,
        title: d.title as string,
        category: d.category as string,
        status: d.status as string,
      }));
    },
  });

  const linkDocument = async (documentId: string) => {
    setActionError(null);
    const res = await fetch("/api/v1/entity-documents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ documentId, entityType, entityId }),
    });
    if (!res.ok) {
      setActionError(
        apiErrorMessage(await apiErrorFromResponse(res), tLinks("failed")),
      );
    }
    await fetchLinkedDocs();
  };

  const unlinkDocument = async (linkId: string) => {
    setActionError(null);
    const res = await fetch(`/api/v1/entity-documents?id=${linkId}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      setActionError(
        apiErrorMessage(
          await apiErrorFromResponse(res),
          tLinks("removeFailed"),
        ),
      );
    }
    await fetchLinkedDocs();
  };

  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <FileText className="h-4 w-4" />
          {t("title")} ({docs.length})
        </h3>
        {canLink && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => setLinkDialogOpen(true)}
          >
            <Plus className="h-3 w-3 mr-1" />
            {t("attachDocument")}
          </Button>
        )}
      </div>
      {actionError && (
        <p role="alert" className="text-sm text-red-700">
          {actionError}
        </p>
      )}

      {docs.length === 0 ? (
        <p className="text-sm text-muted-foreground py-4 text-center">
          {t("noLinkedDocuments")}
        </p>
      ) : (
        <div className="space-y-2">
          {docs.map((doc) => (
            <div
              key={doc.link_id}
              className="flex items-center justify-between rounded-lg border p-3"
            >
              <div className="flex items-center gap-3 flex-1 min-w-0">
                <FileText className="h-4 w-4 text-muted-foreground shrink-0" />
                <div className="min-w-0">
                  <Link
                    href={`/documents/${doc.document_id}`}
                    className="text-sm font-medium hover:underline truncate block"
                  >
                    {doc.title}
                  </Link>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Badge
                      className={`${STATUS_COLORS[doc.status] ?? ""} text-[10px]`}
                    >
                      {enumLabel(t, "status", doc.status)}
                    </Badge>
                    <span>{enumLabel(t, "category", doc.category)}</span>
                    <span>v{doc.current_version}</span>
                    {doc.file_name && (
                      <span>{formatFileSize(doc.file_size)}</span>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {doc.file_name && (
                  <a
                    href={`/api/v1/documents/${doc.document_id}/download`}
                    className="rounded p-1.5 hover:bg-gray-100"
                    title={t("download")}
                  >
                    <Download className="h-3.5 w-3.5 text-muted-foreground" />
                  </a>
                )}
                <Link
                  href={`/documents/${doc.document_id}`}
                  className="rounded p-1.5 hover:bg-gray-100"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
                </Link>
                {canLink && (
                  <button
                    onClick={() => unlinkDocument(doc.link_id)}
                    className="rounded p-1.5 hover:bg-red-50 text-muted-foreground hover:text-red-500"
                    aria-label={tLinks("remove")}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={linkDialogOpen} onOpenChange={setLinkDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("attachDocument")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <input
              type="text"
              placeholder={t("searchDocuments")}
              value={searchDoc}
              onChange={(e) => setSearchDoc(e.target.value)}
              className="w-full rounded-md border px-3 py-2 text-sm"
            />
            <div className="max-h-72 overflow-y-auto rounded border">
              {loadingAvailable ? (
                <div className="flex justify-center py-6">
                  <Loader2 className="h-4 w-4 animate-spin" />
                </div>
              ) : availableDocs.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  {t("noDocumentsFound")}
                </p>
              ) : (
                availableDocs.map((d) => {
                  const isLinked = docs.some((ld) => ld.document_id === d.id);
                  return (
                    <div
                      key={d.id}
                      className="flex items-center justify-between border-b px-3 py-2.5 last:border-0 hover:bg-gray-50"
                    >
                      <div className="min-w-0 flex-1 mr-2">
                        <span className="text-sm font-medium truncate block">
                          {d.title}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {enumLabel(t, "category", d.category)} &middot;{" "}
                          {enumLabel(t, "status", d.status)}
                        </span>
                      </div>
                      {isLinked ? (
                        <Badge
                          variant="secondary"
                          className="text-[10px] shrink-0"
                        >
                          {t("alreadyLinked")}
                        </Badge>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => linkDocument(d.id)}
                          className="shrink-0"
                        >
                          <Plus className="h-3 w-3 mr-1" />
                          {t("attach")}
                        </Button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
