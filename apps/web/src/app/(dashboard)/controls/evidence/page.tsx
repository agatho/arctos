"use client";

// [ARCTOS-FULL-2026-08-31 / WP12 · S14-12] lucide-react exports an icon
// literally called `Image`; jsx-a11y's alt-text rule treats every <Image> as
// an <img> and demanded an alt prop on a decorative SVG icon. Aliased so the
// rule stays on for real images.
//
// [OP-495] Rows link to the evidence detail page (which did not exist), show
// the translated object type and the object's title with a link, offer the
// download of uploaded files, and mark references as such. "Add evidence"
// opens the upload dialog; the upload icon used to be decoration only.
import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  Loader2,
  RefreshCcw,
  Upload,
  List,
  LayoutGrid,
  FileText,
  Image as ImageIcon,
  File,
  Download,
} from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { Evidence, EvidenceCategory } from "@grc/shared";
import { useDateFormat } from "@/lib/format-date";
import {
  evidenceDownloadUrl,
  formatFileSize,
  useEvidenceLabels,
} from "@/components/control/evidence/evidence-labels";
import { EvidenceUploadDialog } from "@/components/control/evidence/evidence-upload-dialog";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function categoryIcon(category: EvidenceCategory) {
  const imageTypes: EvidenceCategory[] = ["screenshot", "photo"];
  if (imageTypes.includes(category))
    return <ImageIcon size={16} className="text-blue-500" />;
  const docTypes: EvidenceCategory[] = ["document", "report", "certificate"];
  if (docTypes.includes(category))
    return <FileText size={16} className="text-emerald-500" />;
  return <File size={16} className="text-gray-500" />;
}

function categoryBadgeClass(category: EvidenceCategory): string {
  const map: Record<string, string> = {
    screenshot: "bg-blue-100 text-blue-800 border-blue-200",
    document: "bg-emerald-100 text-emerald-800 border-emerald-200",
    log_export: "bg-amber-100 text-amber-800 border-amber-200",
    email: "bg-violet-100 text-violet-800 border-violet-200",
    certificate: "bg-teal-100 text-teal-800 border-teal-200",
    report: "bg-indigo-100 text-indigo-800 border-indigo-200",
    photo: "bg-cyan-100 text-cyan-800 border-cyan-200",
    config_export: "bg-orange-100 text-orange-800 border-orange-200",
    other: "bg-gray-100 text-gray-700 border-gray-200",
  };
  return map[category] ?? "bg-gray-100 text-gray-600 border-gray-200";
}

// ---------------------------------------------------------------------------
// Main Page
// ---------------------------------------------------------------------------

export default function EvidencePage() {
  return (
    <ModuleGate moduleKey="ics">
      <ModuleTabNav />
      <EvidencePageInner />
    </ModuleGate>
  );
}

function EvidencePageInner() {
  const t = useTranslations("controls.evidence");
  const { entityTypeLabel, categoryLabel } = useEvidenceLabels();
  const { formatDate } = useDateFormat();
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const [uploadOpen, setUploadOpen] = useState(false);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields an empty list as
  // before.
  const {
    data: evidence = [],
    isPending: loading,
    isFetching,
    refetch,
  } = useQuery<Evidence[]>({
    queryKey: ["controls", "evidence"],
    queryFn: async () => {
      const res = await fetch("/api/v1/evidence?limit=100");
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as Evidence[];
    },
  });

  const fetchEvidence = useCallback(async () => {
    await refetch();
  }, [refetch]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  /** "Control: Quarterly access review" — the object type and its title. */
  function entityLine(e: Evidence): string {
    const title = e.entity?.title;
    return title
      ? `${entityTypeLabel(e.entityType)}: ${title}`
      : entityTypeLabel(e.entityType);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t("title")}</h1>
          <p className="text-sm text-gray-500 mt-1">
            {t("subtitle")} &mdash; {evidence.length} {t("items")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-md border border-gray-200 overflow-hidden">
            <button
              type="button"
              aria-pressed={viewMode === "list"}
              onClick={() => setViewMode("list")}
              className={`px-2 py-1 ${viewMode === "list" ? "bg-slate-900 text-white" : "bg-white text-gray-500 hover:bg-gray-50"}`}
            >
              <List size={14} />
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "grid"}
              onClick={() => setViewMode("grid")}
              className={`px-2 py-1 ${viewMode === "grid" ? "bg-slate-900 text-white" : "bg-white text-gray-500 hover:bg-gray-50"}`}
            >
              <LayoutGrid size={14} />
            </button>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchEvidence()}
            disabled={isFetching}
          >
            <RefreshCcw size={14} />
          </Button>
          <Button size="sm" onClick={() => setUploadOpen(true)}>
            <Upload size={14} />
            {t("upload")}
          </Button>
        </div>
      </div>

      {evidence.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-200 bg-gray-50 py-12">
          <Upload size={28} className="text-gray-400 mb-3" />
          <p className="text-sm font-medium text-gray-500">{t("empty")}</p>
        </div>
      ) : viewMode === "list" ? (
        <div className="space-y-2">
          {evidence.map((e) => (
            <div
              key={e.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3 hover:border-blue-300 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                {categoryIcon(e.category)}
                <div className="min-w-0">
                  <Link
                    href={`/controls/evidence/${e.id}`}
                    className="block text-sm font-medium text-blue-700 hover:text-blue-900 truncate"
                  >
                    {e.fileName}
                  </Link>
                  <p className="text-xs text-gray-500 truncate">
                    {entityLine(e)} | {formatDate(e.createdAt)}
                    {e.fileSize ? ` | ${formatFileSize(e.fileSize)}` : ""}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {e.kind === "file" ? (
                  <Button asChild size="sm" variant="ghost">
                    <a href={evidenceDownloadUrl(e.id)} download>
                      <Download size={14} />
                      {t("download")}
                    </a>
                  </Button>
                ) : (
                  <Badge variant="outline" className="bg-gray-50 text-gray-600">
                    {t("kind.reference")}
                  </Badge>
                )}
                <Badge
                  variant="outline"
                  className={categoryBadgeClass(e.category)}
                >
                  {categoryLabel(e.category)}
                </Badge>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          {evidence.map((e) => (
            <Link
              key={e.id}
              href={`/controls/evidence/${e.id}`}
              className="block"
            >
              <Card className="hover:border-blue-300 transition-colors cursor-pointer">
                <CardContent className="py-4 text-center">
                  <div className="flex justify-center mb-2">
                    {categoryIcon(e.category)}
                  </div>
                  <p className="text-sm font-medium text-blue-700 hover:text-blue-900 truncate">
                    {e.fileName}
                  </p>
                  <p className="text-[11px] text-gray-500 truncate">
                    {entityLine(e)}
                  </p>
                  <Badge
                    variant="outline"
                    className={`mt-2 ${categoryBadgeClass(e.category)}`}
                  >
                    {categoryLabel(e.category)}
                  </Badge>
                  {e.kind !== "file" && (
                    <p className="text-[10px] text-gray-500 mt-1">
                      {t("kind.reference")}
                    </p>
                  )}
                  <p className="text-[10px] text-gray-400 mt-1">
                    {formatDate(e.createdAt)}
                  </p>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <EvidenceUploadDialog open={uploadOpen} onOpenChange={setUploadOpen} />
    </div>
  );
}
