"use client";

// [OP-395] The three cards (ArchiMate import, CSV import, ArchiMate export)
// had no route behind them and their buttons did nothing; the texts were
// hard-coded English. ArchiMate import and export go through
// /api/v1/eam/archimate now. [OP-413] The CSV import of the application
// portfolio is back, with /api/v1/eam/applications/import behind it.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Download, Upload } from "lucide-react";

import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PortfolioCsvImport } from "@/components/eam/portfolio-csv-import";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";
import { useHasOrgRole } from "@/hooks/use-has-org-role";

// [OP-531] Mirrors withAuth(...) of POST /api/v1/eam/archimate and
// POST /api/v1/eam/applications/import. Readers (viewer, auditor) get the
// export only.
const IMPORT_ROLES = ["admin"] as const;

interface ImportSummary {
  dryRun: boolean;
  elementsCreated: number;
  elementsReused: number;
  relationshipsCreated: number;
  relationshipsExisting: number;
  skippedElementTypes: Record<string, number>;
  skippedRelationships: number;
}

export default function ImportExportPage() {
  return (
    <ModuleGate moduleKey="eam">
      <ImportExportInner />
    </ModuleGate>
  );
}

function ImportExportInner() {
  const t = useTranslations("eam");
  const apiErrorMessage = useApiErrorMessage();
  const canImport = useHasOrgRole(IMPORT_ROLES);
  const [xml, setXml] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(dryRun: boolean) {
    if (!xml) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/eam/archimate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ xml, dryRun }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSummary(null);
        setError(
          apiErrorMessage(
            apiErrorFromBody(res.status, json),
            t("import.failed"),
          ),
        );
        return;
      }
      setSummary(json.data as ImportSummary);
    } finally {
      setBusy(false);
    }
  }

  const skippedTypes = summary
    ? Object.entries(summary.skippedElementTypes)
        .map(([type, n]) => `${type} (${n})`)
        .join(", ")
    : "";

  return (
    <div className="space-y-6">
      <ModuleTabNav />
      <h1 className="text-2xl font-bold">{t("import.title")}</h1>
      <div className="grid gap-6 lg:grid-cols-2">
        {canImport && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Upload className="h-5 w-5" />
                {t("import.archimateImport")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">
                {t("import.archimateHint")}
              </p>
              <input
                type="file"
                accept=".xml,.archimate,application/xml,text/xml"
                aria-label={t("import.archimateImport")}
                className="block w-full text-sm"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  setSummary(null);
                  setError(null);
                  setFileName(file?.name ?? "");
                  setXml(file ? await file.text() : null);
                }}
              />
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  disabled={!xml || busy}
                  onClick={() => send(true)}
                >
                  {t("import.preview")}
                </Button>
                <Button disabled={!xml || busy} onClick={() => send(false)}>
                  {t("import.run")}
                </Button>
              </div>
              {error && (
                <p role="alert" className="text-sm text-red-700">
                  {error}
                </p>
              )}
              {summary && (
                <div role="status" className="space-y-1 text-sm">
                  <p className="font-medium">
                    {summary.dryRun
                      ? t("import.previewOf", { file: fileName })
                      : t("import.doneOf", { file: fileName })}
                  </p>
                  <p>
                    {t("import.elements", {
                      created: summary.elementsCreated,
                      reused: summary.elementsReused,
                    })}
                  </p>
                  <p>
                    {summary.dryRun
                      ? t("import.relationshipsRead", {
                          count: summary.relationshipsCreated,
                        })
                      : t("import.relationships", {
                          created: summary.relationshipsCreated,
                          existing: summary.relationshipsExisting,
                        })}
                  </p>
                  {(skippedTypes || summary.skippedRelationships > 0) && (
                    <p className="text-muted-foreground">
                      {t("import.skipped", {
                        types: skippedTypes || "–",
                        relationships: summary.skippedRelationships,
                      })}
                    </p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Download className="h-5 w-5" />
              {t("import.archimateExport")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {t("import.exportHint")}
            </p>
            <Button asChild variant="outline">
              <a href="/api/v1/eam/archimate" download>
                {t("import.download")}
              </a>
            </Button>
          </CardContent>
        </Card>

        {canImport && <PortfolioCsvImport />}
      </div>
    </div>
  );
}
