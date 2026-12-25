"use client";

// [OP-517] "New import" on the audit data analytics page rendered a button
// without any handler, so no dataset could ever reach the analyses. It now
// reads a CSV file in the browser, derives the column schema the route
// expects and posts to POST /api/v1/audit-mgmt/analytics/imports
// (createAnalyticsImportSchema). Shown only to the roles the route admits.

import { useState } from "react";
import { useTranslations } from "next-intl";
import Papa from "papaparse";
import { Loader2, Upload } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { useHasOrgRole } from "@/hooks/use-has-org-role";

// The route calls `withAuth()` without roles; for a write the registry
// entry "/audit-mgmt" in lib/module-guard.ts applies.
const IMPORT_ROLES = [
  "admin",
  "auditor",
  "external_auditor",
  "risk_manager",
  "compliance_officer",
] as const;

// Limits of createAnalyticsImportSchema.
const MAX_ROWS = 50000;
const MAX_COLUMN_NAME = 200;
const MAX_SAMPLE = 500;

type ColumnType = "text" | "number" | "date" | "boolean";
type Cell = string | number | boolean | null;

interface ParsedDataset {
  schemaJson: Array<{
    columnName: string;
    dataType: ColumnType;
    sampleValues: string[];
  }>;
  dataJson: Array<Record<string, Cell>>;
}

const GERMAN_NUMBER = /^-?\d{1,3}(\.\d{3})*(,\d+)?$|^-?\d+,\d+$/;
const DATE = /^\d{4}-\d{2}-\d{2}([T ].*)?$|^\d{1,2}\.\d{1,2}\.\d{4}$/;

function toNumber(raw: string): number | null {
  const v = raw.trim();
  if (v === "") return null;
  if (Number.isFinite(Number(v))) return Number(v);
  if (GERMAN_NUMBER.test(v))
    return Number(v.replace(/\./g, "").replace(",", "."));
  return null;
}

function columnType(values: string[]): ColumnType {
  const filled = values.map((v) => v.trim()).filter((v) => v !== "");
  if (filled.length === 0) return "text";
  if (filled.every((v) => toNumber(v) !== null)) return "number";
  if (filled.every((v) => /^(true|false)$/i.test(v))) return "boolean";
  if (filled.every((v) => DATE.test(v))) return "date";
  return "text";
}

function convert(raw: string, type: ColumnType): Cell {
  if (raw.trim() === "") return null;
  if (type === "number") return toNumber(raw);
  if (type === "boolean") return raw.trim().toLowerCase() === "true";
  return raw;
}

/** CSV text with a header row → the schema and rows the route stores. */
function parseDataset(text: string): ParsedDataset {
  const parsed = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (h) => h.trim().slice(0, MAX_COLUMN_NAME),
  });
  const columns = (parsed.meta.fields ?? []).filter((c) => c !== "");
  const rows = parsed.data;
  const types = new Map(
    columns.map((c) => [c, columnType(rows.map((r) => r[c] ?? ""))]),
  );
  return {
    schemaJson: columns.map((c) => ({
      columnName: c,
      dataType: types.get(c) ?? "text",
      sampleValues: rows
        .map((r) => (r[c] ?? "").trim())
        .filter((v) => v !== "")
        .slice(0, 5)
        .map((v) => v.slice(0, MAX_SAMPLE)),
    })),
    dataJson: rows.map((r) =>
      Object.fromEntries(
        columns.map((c) => [c, convert(r[c] ?? "", types.get(c) ?? "text")]),
      ),
    ),
  };
}

function readText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    // The browser error carries no text for the user; the caller shows its
    // own translated message.
    reader.onerror = () => reject(new Error("file_read_failed"));
    reader.readAsText(file);
  });
}

const FIELD = "mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm";

export function NewAnalyticsImportButton({
  onCreated,
}: {
  onCreated: () => void;
}) {
  const t = useTranslations("analytics");
  const apiErrorMessage = useApiErrorMessage();
  const failure = async (res: Response, fallback: string) =>
    apiErrorMessage(await apiErrorFromResponse(res), fallback);
  const canImport = useHasOrgRole(IMPORT_ROLES);

  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [fileName, setFileName] = useState("");
  const [dataset, setDataset] = useState<ParsedDataset | null>(null);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!canImport) return null;

  const openDialog = () => {
    setName("");
    setFileName("");
    setDataset(null);
    setError(null);
    setOpen(true);
  };

  const pick = async (file: File | undefined) => {
    setDataset(null);
    setError(null);
    if (!file) return;
    setParsing(true);
    try {
      const parsed = parseDataset(await readText(file));
      if (parsed.schemaJson.length === 0 || parsed.dataJson.length === 0) {
        setError(t("importForm.noRows"));
        return;
      }
      if (parsed.dataJson.length > MAX_ROWS) {
        setError(t("importForm.tooManyRows", { max: MAX_ROWS }));
        return;
      }
      setFileName(file.name.slice(0, 500));
      setName((prev) =>
        prev.trim() ? prev : file.name.replace(/\.[^.]+$/, "").slice(0, 500),
      );
      setDataset(parsed);
    } catch {
      setError(t("importForm.parseFailed"));
    } finally {
      setParsing(false);
    }
  };

  const submit = async () => {
    if (!dataset) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/audit-mgmt/analytics/imports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          fileName,
          schemaJson: dataset.schemaJson,
          rowCount: dataset.dataJson.length,
          dataJson: dataset.dataJson,
        }),
      });
      if (!res.ok) {
        setError(await failure(res, t("importForm.failed")));
        return;
      }
      toast.success(t("importForm.created"));
      setOpen(false);
      onCreated();
    } catch {
      setError(t("importForm.failed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button size="sm" variant="outline" onClick={openDialog}>
        <Upload className="mr-1 h-3 w-3" />
        {t("newImport")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("newImport")}</DialogTitle>
            <DialogDescription>{t("importForm.description")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <label className="block text-sm font-medium text-gray-700">
              {t("importForm.file")}
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => void pick(e.target.files?.[0])}
                className={FIELD}
              />
            </label>
            {parsing && (
              <Loader2 size={18} className="animate-spin text-gray-400" />
            )}
            {dataset && (
              <p className="text-xs text-gray-600">
                {t("importForm.summary", {
                  rows: dataset.dataJson.length,
                  columns: dataset.schemaJson.length,
                })}
              </p>
            )}
            <label className="block text-sm font-medium text-gray-700">
              {t("importForm.name")}
              <input
                required
                value={name}
                maxLength={500}
                onChange={(e) => setName(e.target.value)}
                className={FIELD}
              />
            </label>
            <p className="text-xs text-gray-500">{t("importForm.retention")}</p>
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t("importForm.cancel")}
            </Button>
            <Button
              onClick={() => void submit()}
              disabled={!dataset || name.trim() === "" || saving || parsing}
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              {t("importForm.submit")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
