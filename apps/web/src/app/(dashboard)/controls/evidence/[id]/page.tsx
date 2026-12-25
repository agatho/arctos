"use client";

// [OP-495] Evidence detail. The evidence list linked every row here and the
// page did not exist (404). It shows the metadata, the object the evidence is
// attached to (with a working link), a download for uploaded files and, for
// evidence that only points elsewhere — every row written before uploads
// were stored — the reference instead of a download that cannot work.

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  Download,
  ExternalLink,
  Loader2,
  Trash2,
} from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useDateFormat } from "@/lib/format-date";
import type { Evidence } from "@grc/shared";
import {
  evidenceDownloadUrl,
  formatFileSize,
  isWebUrl,
  useEvidenceLabels,
} from "@/components/control/evidence/evidence-labels";
import { invalidateEvidenceQueries } from "@/components/control/evidence/evidence-upload-dialog";

interface EvidenceDetail extends Evidence {
  uploaderEmail?: string | null;
  scanStatus?: string | null;
  permissions?: { canDownload: boolean; canDelete: boolean };
}

type Loaded =
  { status: "ok"; evidence: EvidenceDetail } | { status: "missing" };

const SCAN_STATUSES = ["clean", "skipped", "error"];

export default function EvidenceDetailPage() {
  return (
    <ModuleGate moduleKey="ics">
      <ModuleTabNav />
      <EvidenceDetailInner />
    </ModuleGate>
  );
}

function EvidenceDetailInner() {
  const t = useTranslations("controls.evidence");
  const { entityTypeLabel, categoryLabel } = useEvidenceLabels();
  const { formatDateTime } = useDateFormat();
  const params = useParams<{ id: string }>();
  const id = params.id;
  const router = useRouter();
  const queryClient = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(false);

  const { data, isPending, isError } = useQuery<Loaded>({
    queryKey: ["evidence", "detail", id],
    queryFn: async () => {
      const res = await fetch(`/api/v1/evidence/${id}`);
      if (res.status === 404 || res.status === 422)
        return { status: "missing" };
      if (!res.ok) throw new Error(`evidence ${res.status}`);
      const json = (await res.json()) as { data: EvidenceDetail };
      return { status: "ok", evidence: json.data };
    },
  });

  async function handleDelete() {
    setDeleting(true);
    setDeleteError(false);
    try {
      const res = await fetch(`/api/v1/evidence/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`delete ${res.status}`);
      await invalidateEvidenceQueries(queryClient);
      setConfirmOpen(false);
      router.push("/controls/evidence");
    } catch {
      setDeleteError(true);
    } finally {
      setDeleting(false);
    }
  }

  const backLink = (
    <Link
      href="/controls/evidence"
      className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900"
    >
      <ArrowLeft size={14} />
      {t("back")}
    </Link>
  );

  if (isPending) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  if (isError || !data || data.status === "missing") {
    return (
      <div className="space-y-4">
        {backLink}
        <p className="rounded-lg border border-gray-200 bg-white px-4 py-8 text-center text-sm text-gray-500">
          {isError ? t("loadError") : t("notFound")}
        </p>
      </div>
    );
  }

  const e = data.evidence;
  const isFile = e.kind === "file";
  const canDelete = e.permissions?.canDelete ?? false;
  const entity = e.entity ?? null;

  const rows: Array<{ label: string; value: React.ReactNode }> = [
    {
      label: t("fields.entity"),
      value: (
        <span>
          <span className="text-gray-500">
            {entityTypeLabel(e.entityType)}:{" "}
          </span>
          {entity?.href ? (
            <Link href={entity.href} className="text-blue-700 hover:underline">
              {entity.title ?? e.entityId}
            </Link>
          ) : (
            <span className="text-gray-500">{t("entityMissing")}</span>
          )}
        </span>
      ),
    },
    { label: t("fields.category"), value: categoryLabel(e.category) },
    {
      label: t("fields.kind"),
      value: isFile ? t("kind.file") : t("kind.reference"),
    },
  ];
  if (!isFile) {
    rows.push({
      label: t("fields.reference"),
      value: isWebUrl(e.filePath) ? (
        <a
          href={e.filePath}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 break-all text-blue-700 hover:underline"
        >
          <ExternalLink size={12} />
          {e.filePath}
        </a>
      ) : (
        <span className="break-all">{e.filePath ?? "—"}</span>
      ),
    });
  }
  if (isFile) {
    rows.push(
      { label: t("fields.fileSize"), value: formatFileSize(e.fileSize) || "—" },
      { label: t("fields.mimeType"), value: e.mimeType ?? "—" },
      {
        label: t("fields.sha256"),
        value: <code className="break-all text-xs">{e.sha256 ?? "—"}</code>,
      },
    );
    if (e.scanStatus && SCAN_STATUSES.includes(e.scanStatus)) {
      rows.push({
        label: t("fields.scanStatus"),
        value: t(`scanStatus.${e.scanStatus}`),
      });
    }
  }
  rows.push(
    {
      label: t("fields.description"),
      value: e.description ? (
        <span className="whitespace-pre-wrap">{e.description}</span>
      ) : (
        "—"
      ),
    },
    {
      label: t("fields.uploadedBy"),
      value: e.uploaderName ?? e.uploaderEmail ?? "—",
    },
    { label: t("fields.uploadedAt"), value: formatDateTime(e.createdAt) },
  );

  return (
    <div className="space-y-6">
      {backLink}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-bold text-gray-900">
            {e.fileName}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Badge variant="outline">{categoryLabel(e.category)}</Badge>
            {!isFile && (
              <Badge variant="outline" className="bg-gray-50 text-gray-600">
                {t("referenceOnly")}
              </Badge>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {isFile && (
            <Button asChild>
              <a href={evidenceDownloadUrl(e.id)} download>
                <Download size={16} />
                {t("download")}
              </a>
            </Button>
          )}
          {canDelete && (
            <Button
              variant="outline"
              className="text-red-700"
              onClick={() => {
                setDeleteError(false);
                setConfirmOpen(true);
              }}
            >
              <Trash2 size={16} />
              {t("delete")}
            </Button>
          )}
        </div>
      </div>

      {!isFile && (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {t("referenceOnlyHint")}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("details")}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-[12rem_1fr]">
            {rows.map((r) => (
              <div key={r.label} className="contents">
                <dt className="font-medium text-gray-500">{r.label}</dt>
                <dd className="text-gray-900">{r.value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("deleteDialog.description", { name: e.fileName })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError && (
            <p role="alert" className="text-sm text-red-600">
              {t("deleteDialog.error")}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>
              {t("deleteDialog.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(ev) => {
                ev.preventDefault();
                void handleDelete();
              }}
            >
              {t("deleteDialog.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
