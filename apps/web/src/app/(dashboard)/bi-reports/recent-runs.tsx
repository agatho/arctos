"use client";

// [OP-357] The runs of BI reports and their files.
//
// bi-report-executor renders queued runs and stores the file; the mail to a
// schedule's recipients links to /bi-reports?execution=<id>. This list is
// where that link lands: the run is highlighted and its file can be
// downloaded (GET /api/v1/bi-reports/executions/:id/download). The reason a
// run failed goes to its owner as a notification; it is not repeated here.

import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Download, History, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { enumLabel } from "@/lib/enum-label";
import { formatDateTime } from "@/lib/format-date";

interface BiRunRecord {
  id: string;
  reportName: string | null;
  status: string;
  outputFormat: string;
  createdAt: string;
  completedAt: string | null;
}

function badgeVariant(
  status: string,
): "default" | "secondary" | "destructive" | "outline" {
  if (status === "completed") return "default";
  if (status === "failed") return "destructive";
  return "secondary";
}

export function RecentRuns() {
  const t = useTranslations("biReporting");
  const locale = useLocale();
  const highlighted = useSearchParams().get("execution");

  const { data: runs = [], isPending } = useQuery<BiRunRecord[]>({
    queryKey: ["bi-reports", "executions"],
    queryFn: async () => {
      const res = await fetch("/api/v1/bi-reports/executions?limit=20");
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as BiRunRecord[];
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <History className="h-4 w-4" />
          {t("executions.title")}
        </CardTitle>
        <CardDescription>{t("executions.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        {isPending ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : runs.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("executions.empty")}
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="py-2 font-medium">{t("executions.report")}</th>
                <th className="py-2 font-medium">
                  {t("executions.formatColumn")}
                </th>
                <th className="py-2 font-medium">
                  {t("executions.statusColumn")}
                </th>
                <th className="py-2 font-medium">{t("executions.created")}</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => (
                <tr
                  key={run.id}
                  className={
                    run.id === highlighted
                      ? "border-b bg-muted/60"
                      : "border-b last:border-0"
                  }
                >
                  <td className="py-2">{run.reportName ?? "—"}</td>
                  <td className="py-2">
                    {enumLabel(t, "executions.format", run.outputFormat)}
                  </td>
                  <td className="py-2">
                    <Badge variant={badgeVariant(run.status)}>
                      {enumLabel(t, "executions.status", run.status)}
                    </Badge>
                  </td>
                  <td className="py-2">
                    {formatDateTime(locale, run.createdAt)}
                  </td>
                  <td className="py-2 text-right">
                    {run.status === "completed" && (
                      <Button asChild size="sm" variant="outline">
                        <a
                          href={`/api/v1/bi-reports/executions/${run.id}/download`}
                        >
                          <Download className="mr-1 h-3 w-3" />
                          {t("executions.download")}
                        </a>
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}
