"use client";

// [OP-357] The page a BI report share link opens.
//
// POST /api/v1/bi-reports/shares hands out `/portal/bi-share/<token>`. The
// visitor has no account; the token is the credential. The page asks
// /api/v1/portal/bi-share/:token for the report — with the password once
// the link asks for one — and shows its widgets as text and tables. The
// answer's `code` decides what is shown when the link is unknown, expired,
// password-protected or the report cannot be rendered; the server's text is
// never put on the screen.

import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Download, FileBarChart2, Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatDateTime } from "@/lib/format-date";

type Cell = string | number | boolean | null;

interface SharedWidget {
  id: string;
  widgetType: string;
  title: string | null;
  text: string | null;
  columns: string[];
  rows: Cell[][] | null;
}

interface SharedReport {
  name: string;
  description: string | null;
  generatedAt: string;
  widgets: SharedWidget[];
}

type Outcome =
  { kind: "report"; report: SharedReport } | { kind: "refused"; code: string };

const REFUSAL_CODES = new Set([
  "share_not_found",
  "share_expired",
  "password_required",
  "password_invalid",
  "report_unavailable",
]);

async function openShare(
  token: string,
  body: { password?: string; format?: "json" | "pdf" },
): Promise<Response> {
  return fetch(`/api/v1/portal/bi-share/${encodeURIComponent(token)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function refusalCode(res: Response): Promise<string> {
  const json = (await res.json().catch(() => ({}))) as { code?: unknown };
  return typeof json.code === "string" && REFUSAL_CODES.has(json.code)
    ? json.code
    : "unknown";
}

function cellText(cell: Cell): string {
  if (cell === null) return "";
  return String(cell);
}

export default function BiSharePage() {
  const { token } = useParams<{ token: string }>();
  const t = useTranslations("biReporting.sharePortal");
  const locale = useLocale();
  const [password, setPassword] = useState("");
  const [submitted, setSubmitted] = useState<string | undefined>(undefined);
  const [downloading, setDownloading] = useState(false);
  const [downloadFailed, setDownloadFailed] = useState(false);

  const { data: outcome, isPending } = useQuery<Outcome>({
    queryKey: ["bi-share", token, submitted],
    retry: false,
    queryFn: async () => {
      const res = await openShare(token, { password: submitted });
      if (!res.ok) return { kind: "refused", code: await refusalCode(res) };
      const json = (await res.json()) as { data: SharedReport };
      return { kind: "report", report: json.data };
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(password);
  }

  async function downloadPdf(name: string) {
    setDownloading(true);
    setDownloadFailed(false);
    try {
      const res = await openShare(token, {
        password: submitted,
        format: "pdf",
      });
      if (!res.ok) {
        setDownloadFailed(true);
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `${name.replace(/[^\w.-]+/g, "_") || "report"}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setDownloadFailed(true);
    } finally {
      setDownloading(false);
    }
  }

  if (isPending) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
      </div>
    );
  }

  if (!outcome || outcome.kind === "refused") {
    const code = outcome?.code ?? "unknown";
    if (code === "password_required" || code === "password_invalid") {
      return (
        <Card className="mx-auto max-w-md">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Lock className="h-5 w-5" />
              {t("passwordTitle")}
            </CardTitle>
            <CardDescription>{t("passwordDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={submit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="bi-share-password">{t("passwordLabel")}</Label>
                <Input
                  id="bi-share-password"
                  type="password"
                  autoComplete="off"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              {code === "password_invalid" && (
                <p className="text-sm text-red-600" role="alert">
                  {t("passwordInvalid")}
                </p>
              )}
              <Button type="submit" disabled={!password}>
                {t("open")}
              </Button>
            </form>
          </CardContent>
        </Card>
      );
    }
    const [title, description] =
      code === "share_not_found"
        ? [t("notFoundTitle"), t("notFoundDescription")]
        : code === "share_expired"
          ? [t("expiredTitle"), t("expiredDescription")]
          : code === "report_unavailable"
            ? [t("unavailableTitle"), t("unavailableDescription")]
            : [t("failedTitle"), t("failedDescription")];
    return (
      <Card className="mx-auto max-w-md">
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const { report } = outcome;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-gray-900">
            <FileBarChart2 className="h-6 w-6" />
            {report.name}
          </h1>
          {report.description && (
            <p className="mt-1 text-gray-600">{report.description}</p>
          )}
          <p className="mt-1 text-xs text-gray-400">
            {t("generatedAt", {
              date: formatDateTime(locale, report.generatedAt),
            })}
          </p>
        </div>
        <Button
          variant="outline"
          disabled={downloading}
          onClick={() => downloadPdf(report.name)}
        >
          {downloading ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Download className="mr-2 h-4 w-4" />
          )}
          {t("downloadPdf")}
        </Button>
      </div>
      {downloadFailed && (
        <p className="text-sm text-red-600" role="alert">
          {t("downloadFailed")}
        </p>
      )}

      {report.widgets.map((widget) => (
        <Card key={widget.id}>
          {widget.title && (
            <CardHeader>
              <CardTitle className="text-base">{widget.title}</CardTitle>
            </CardHeader>
          )}
          <CardContent>
            {widget.rows === null ? (
              widget.text && <p className="text-gray-700">{widget.text}</p>
            ) : widget.rows.length === 0 ? (
              <p className="text-sm text-gray-500">{t("noRows")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-gray-500">
                      {widget.columns.map((c) => (
                        <th key={c} className="py-2 pr-4 font-medium">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {widget.rows.map((row, i) => (
                      <tr key={i} className="border-b last:border-0">
                        {row.map((cell, j) => (
                          <td key={j} className="py-1.5 pr-4">
                            {cellText(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
