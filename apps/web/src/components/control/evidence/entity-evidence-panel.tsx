"use client";

// [OP-495] The evidence of one object (control, control test, finding): each
// row links to the evidence detail page, uploaded files can be downloaded,
// references show where the evidence is kept. "Add evidence" opens the upload
// dialog fixed to this object.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  Download,
  ExternalLink,
  Link2,
  Loader2,
  Paperclip,
  Upload,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useDateFormat } from "@/lib/format-date";
import type { Evidence, EvidenceEntityType } from "@grc/shared";
import {
  evidenceDownloadUrl,
  formatFileSize,
  isWebUrl,
  useEvidenceLabels,
} from "./evidence-labels";
import { EvidenceUploadDialog } from "./evidence-upload-dialog";

function evidenceEntityQueryKey(type: string, id: string) {
  return ["evidence", "entity", type, id] as const;
}

export function EntityEvidencePanel({
  entityType,
  entityId,
  compact = false,
}: {
  entityType: EvidenceEntityType;
  entityId: string;
  /** Smaller heading, for use inside a card. */
  compact?: boolean;
}) {
  const t = useTranslations("controls.evidence");
  const { categoryLabel } = useEvidenceLabels();
  const { formatDate } = useDateFormat();
  const [uploadOpen, setUploadOpen] = useState(false);

  const { data: rows = [], isPending } = useQuery<Evidence[]>({
    queryKey: evidenceEntityQueryKey(entityType, entityId),
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/evidence?entityType=${encodeURIComponent(entityType)}&entityId=${encodeURIComponent(entityId)}&limit=100`,
      );
      if (!res.ok) return [];
      const json = (await res.json()) as { data?: Evidence[] };
      return json.data ?? [];
    },
  });

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p
          className={
            compact
              ? "text-xs font-medium text-gray-600"
              : "text-sm font-semibold text-gray-900"
          }
        >
          {t("panel.title")} ({rows.length})
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setUploadOpen(true)}
        >
          <Upload size={14} />
          {t("upload")}
        </Button>
      </div>

      {isPending ? (
        <div className="flex justify-center py-4">
          <Loader2 size={18} className="animate-spin text-gray-400" />
        </div>
      ) : rows.length === 0 ? (
        <p className="rounded-md border border-dashed border-gray-200 bg-gray-50 px-3 py-4 text-center text-sm text-gray-500">
          {t("panel.empty")}
        </p>
      ) : (
        <ul className="space-y-2">
          {rows.map((e) => (
            <li
              key={e.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2"
            >
              <div className="flex min-w-0 items-center gap-3">
                {e.kind === "file" ? (
                  <Paperclip size={14} className="shrink-0 text-gray-400" />
                ) : (
                  <Link2 size={14} className="shrink-0 text-gray-400" />
                )}
                <div className="min-w-0">
                  <Link
                    href={`/controls/evidence/${e.id}`}
                    className="block truncate text-sm font-medium text-blue-700 hover:text-blue-900"
                  >
                    {e.fileName}
                  </Link>
                  <p className="truncate text-xs text-gray-500">
                    {categoryLabel(e.category)} · {formatDate(e.createdAt)}
                    {e.fileSize ? ` · ${formatFileSize(e.fileSize)}` : ""}
                    {e.description ? ` · ${e.description}` : ""}
                  </p>
                  {e.kind !== "file" && e.filePath && (
                    <p className="truncate text-xs text-gray-500">
                      {isWebUrl(e.filePath) ? (
                        <a
                          href={e.filePath}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                        >
                          <ExternalLink size={10} />
                          {e.filePath}
                        </a>
                      ) : (
                        e.filePath
                      )}
                    </p>
                  )}
                </div>
              </div>
              {e.kind === "file" ? (
                <Button asChild size="sm" variant="ghost">
                  <a href={evidenceDownloadUrl(e.id)} download>
                    <Download size={14} />
                    {t("download")}
                  </a>
                </Button>
              ) : (
                <Badge
                  variant="outline"
                  className="shrink-0 bg-gray-50 text-gray-600"
                >
                  {t("kind.reference")}
                </Badge>
              )}
            </li>
          ))}
        </ul>
      )}

      <EvidenceUploadDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        entity={{ type: entityType, id: entityId }}
      />
    </div>
  );
}
