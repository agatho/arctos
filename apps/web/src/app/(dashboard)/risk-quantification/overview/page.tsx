"use client";

import React, { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { useDateFormat } from "@/lib/format-date";
import { enumLabel } from "@/lib/enum-label";
import { useRouter } from "next/navigation";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import {
  Calculator,
  TrendingDown,
  Shield,
  FileText,
  Loader2,
  Download,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ModuleGate } from "@/components/module/module-gate";

// [OP-520] Mirrors withAuth("admin", "risk_manager") on POST /export; the
// button was shown to every role and ended in a 403 for the others.
const EXPORT_ROLES = ["admin", "risk_manager"] as const;

function RiskQuantificationOverviewPageContent() {
  const t = useTranslations("riskQuantification");
  const { formatCurrency } = useDateFormat();
  const router = useRouter();
  const [config, setConfig] = useState<Record<string, unknown> | null>(null);
  const [latestVar, setLatestVar] = useState<Record<string, unknown> | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  // [OP-506] The board export had no caller; the latest summary can be
  // downloaded here, in the language of the UI.
  const locale = useLocale();
  const apiErrorMessage = useApiErrorMessage();
  const [latestSummary, setLatestSummary] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const [exporting, setExporting] = useState(false);
  const canExport = useHasOrgRole(EXPORT_ROLES);

  async function exportSummary(summaryId: string) {
    setExporting(true);
    try {
      const res = await fetch("/api/v1/risk-quantification/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ summaryId, format: "pdf", language: locale }),
      });
      if (!res.ok) throw await apiErrorFromResponse(res);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `board-summary-${summaryId.slice(0, 8)}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(apiErrorMessage(e, t("summaries.exportFailed")));
    } finally {
      setExporting(false);
    }
  }

  useEffect(() => {
    Promise.all([
      fetch("/api/v1/risk-quantification/config").then((r) => r.json()),
      // [OP-521] The latest computed calculation: a queued one has no
      // figures, and the card showed 0 for it.
      fetch(
        "/api/v1/risk-quantification/var-calculations?limit=1&status=completed",
      ).then((r) => r.json()),
      fetch("/api/v1/risk-quantification/executive-summaries?limit=1").then(
        (r) => (r.ok ? r.json() : { data: [] }),
      ),
    ])
      .then(([configJson, varJson, summaryJson]) => {
        setConfig(configJson.data);
        setLatestVar(varJson.data?.[0] ?? null);
        setLatestSummary(summaryJson.data?.[0] ?? null);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">{t("title")}</h1>
          <p className="text-muted-foreground">{t("description")}</p>
        </div>
        <Button
          onClick={() => router.push("/risk-quantification/var-calculations")}
        >
          <Calculator className="mr-2 h-4 w-4" />
          {t("runCalculation")}
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card
          className="cursor-pointer hover:border-primary"
          onClick={() => router.push("/risk-quantification/var-calculations")}
        >
          <CardHeader className="pb-2">
            <CardDescription>{t("valueAtRisk")}</CardDescription>
            <CardTitle className="text-2xl">
              {latestVar
                ? formatCurrency(
                    Number(latestVar.varP95 ?? 0),
                    String(config?.currencyCode ?? "EUR"),
                  )
                : "--"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              {t("p95Confidence")}
            </p>
          </CardContent>
        </Card>

        <Card
          className="cursor-pointer hover:border-primary"
          onClick={() => router.push("/risk-quantification/appetite")}
        >
          <CardHeader className="pb-2">
            <CardDescription>{t("riskAppetite")}</CardDescription>
            <CardTitle className="text-2xl flex items-center gap-2">
              <Shield className="h-5 w-5" />
              {t("viewThresholds")}
            </CardTitle>
          </CardHeader>
        </Card>

        <Card
          className="cursor-pointer hover:border-primary"
          onClick={() => router.push("/risk-quantification/sensitivity")}
        >
          <CardHeader className="pb-2">
            <CardDescription>{t("sensitivityAnalysis")}</CardDescription>
            <CardTitle className="text-2xl flex items-center gap-2">
              <TrendingDown className="h-5 w-5" />
              {t("tornadoDiagram")}
            </CardTitle>
          </CardHeader>
        </Card>

        <Card
          className="cursor-pointer hover:border-primary"
          onClick={() =>
            router.push("/risk-quantification/executive-summaries")
          }
        >
          <CardHeader className="pb-2">
            <CardDescription>{t("executiveSummary")}</CardDescription>
            <CardTitle className="text-2xl flex items-center gap-2">
              <FileText className="h-5 w-5" />
              {t("boardReport")}
            </CardTitle>
          </CardHeader>
          {latestSummary && canExport && (
            <CardContent>
              <Button
                variant="outline"
                size="sm"
                disabled={exporting}
                title={latestSummary.title}
                onClick={(e) => {
                  e.stopPropagation();
                  void exportSummary(latestSummary.id);
                }}
              >
                {exporting ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Download className="mr-2 h-4 w-4" />
                )}
                {t("summaries.exportPdf")}
              </Button>
            </CardContent>
          )}
        </Card>
      </div>

      {config && (
        <Card>
          <CardHeader>
            <CardTitle>{t("configuration")}</CardTitle>
          </CardHeader>
          <CardContent className="flex gap-4 flex-wrap">
            <Badge variant="outline">
              {t("methodology")}:{" "}
              {enumLabel(
                t,
                "methodologyValue",
                String(config.methodology ?? "monte_carlo"),
              )}
            </Badge>
            <Badge variant="outline">
              {t("iterations")}: {String(config.defaultIterations ?? 10000)}
            </Badge>
            <Badge variant="outline">
              {t("confidence")}:{" "}
              {String(Number(config.confidenceLevel ?? 0.95) * 100)}%
            </Badge>
            <Badge variant="outline">
              {t("currency")}: {String(config.currencyCode ?? "EUR")}
            </Badge>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// [OP-529] Nothing below the gate fetches while the module is off.
export default function RiskQuantificationOverviewPage() {
  return (
    <ModuleGate moduleKey="erm">
      <RiskQuantificationOverviewPageContent />
    </ModuleGate>
  );
}
