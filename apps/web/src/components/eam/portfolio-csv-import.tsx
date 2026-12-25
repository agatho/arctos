"use client";

// [OP-413] CSV import of the application portfolio: choose a file, check it
// (dry run: rows to create and update, every error with its row), then
// import. A template with the expected columns can be downloaded.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { FileSpreadsheet } from "lucide-react";
import { PORTFOLIO_CSV_HEADERS } from "@grc/shared";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";

const ROW_PROBLEM_CODES = new Set([
  "no_name_column",
  "unknown_value",
  "not_an_amount",
  "integer_range",
  "not_a_date",
  "too_long",
  "name_empty",
  "duplicate_name",
]);

interface Summary {
  rows: number;
  create: number;
  update: number;
  errors: Array<{
    row: number;
    code?: string;
    params?: Record<string, string | number>;
  }>;
  unknownColumns: string[];
}

export function PortfolioCsvImport() {
  const t = useTranslations("eam.import.csv");
  const apiErrorMessage = useApiErrorMessage();
  const [csv, setCsv] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** [OP-506] A row problem in the reader's language, from its code. */
  const rowProblem = (e: Summary["errors"][number]) =>
    e.code && ROW_PROBLEM_CODES.has(e.code)
      ? t(`rowProblems.${e.code}`, e.params ?? {})
      : t("rowProblems.other");

  async function send(dryRun: boolean) {
    if (!csv) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/eam/applications/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv, dryRun }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDone(false);
        setSummary((json.details as Summary | undefined) ?? null);
        setError(
          apiErrorMessage(apiErrorFromBody(res.status, json), t("failed")),
        );
        return;
      }
      setSummary(json.data as Summary);
      setDone(!dryRun);
    } finally {
      setBusy(false);
    }
  }

  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(
    `${PORTFOLIO_CSV_HEADERS.join(";")}\n`,
  )}`;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileSpreadsheet className="h-5 w-5" />
          {t("title")}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">{t("hint")}</p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="cursor-pointer rounded border px-3 py-1.5 text-sm">
            {fileName || t("choose")}
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setFileName(file.name);
                setCsv(await file.text());
                setSummary(null);
                setDone(false);
                setError(null);
              }}
            />
          </label>
          <Button
            size="sm"
            variant="outline"
            disabled={!csv || busy}
            onClick={() => send(true)}
          >
            {t("check")}
          </Button>
          <Button size="sm" disabled={!csv || busy} onClick={() => send(false)}>
            {t("import")}
          </Button>
          <a
            className="text-sm underline"
            href={template}
            download="application-portfolio.csv"
          >
            {t("template")}
          </a>
        </div>
        {error && <p className="text-sm text-red-700">{error}</p>}
        {summary && (
          <div className="space-y-1 text-sm" role="status">
            <p>
              {t(done ? "imported" : "preview", {
                create: summary.create,
                update: summary.update,
              })}
            </p>
            {summary.unknownColumns.length > 0 && (
              <p className="text-muted-foreground">
                {t("ignored", { columns: summary.unknownColumns.join(", ") })}
              </p>
            )}
            {summary.errors.length > 0 && (
              <ul className="list-disc pl-5 text-red-700">
                {summary.errors.slice(0, 20).map((e, i) => (
                  <li key={i}>
                    {t("rowError", { row: e.row, message: rowProblem(e) })}
                  </li>
                ))}
                {summary.errors.length > 20 && (
                  <li>
                    {t("moreErrors", { count: summary.errors.length - 20 })}
                  </li>
                )}
              </ul>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
