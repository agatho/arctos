"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
// [OP-515] `/findings/:id` has no page; findings live under /controls
import { findingRoute } from "@/lib/calendar-entity-route";
import { Loader2, AlertOctagon } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useDateFormat } from "@/lib/format-date";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";

interface Finding {
  id: string;
  title: string;
  severity: "critical" | "high" | "medium" | "low" | string;
  status: string;
  source: string;
  link_via: string;
  process_step_id: string | null;
  control_id: string | null;
  remediation_due_date: string | null;
  created_at: string;
}

const sevColor: Record<string, string> = {
  critical: "bg-red-600 text-white",
  high: "bg-red-100 text-red-800",
  medium: "bg-amber-100 text-amber-800",
  low: "bg-blue-100 text-blue-800",
};

export function ProcessFindingsTab({ processId }: { processId: string }) {
  const t = useTranslations("bpmAdvanced.processFindingsTab");
  const [findings, setFindings] = useState<Finding[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancel = false;
    (async () => {
      setLoading(true);
      const resp = await fetch(`/api/v1/processes/${processId}/findings`);
      if (resp.ok) {
        const j = await resp.json();
        if (!cancel) setFindings(j.data ?? []);
      }
      if (!cancel) setLoading(false);
    })();
    return () => {
      cancel = true;
    };
  }, [processId]);

  if (loading)
    return (
      <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
    );

  if (findings.length === 0) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          {t("empty")}
        </CardContent>
      </Card>
    );
  }

  const open = findings.filter(
    (f) => !["closed", "verified", "remediated"].includes(f.status),
  );
  const closed = findings.filter((f) =>
    ["closed", "verified", "remediated"].includes(f.status),
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <AlertOctagon className="h-5 w-5" />
            {t("open", { count: open.length })}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {open.length === 0 ? (
            <p className="text-center text-sm text-muted-foreground">
              {t("allClear")}
            </p>
          ) : (
            <FindingList findings={open} />
          )}
        </CardContent>
      </Card>
      {closed.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t("closed", { count: closed.length })}</CardTitle>
          </CardHeader>
          <CardContent>
            <FindingList findings={closed} dim />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function FindingList({
  findings,
  dim,
}: {
  findings: Finding[];
  dim?: boolean;
}) {
  const { formatDate } = useDateFormat();
  const t = useTranslations("bpmAdvanced.processFindingsTab");
  const tFindings = useTranslations("findings");
  const label = useEnumLabel();
  // [OP-496] Finding severities are the ISO 19011 grades in `findings`;
  // risk-style grades (critical..low) fall through to the shared vocabulary.
  const severity = (v: string) => {
    const own = enumLabel(tFindings, "severity", v);
    return own === v ? label("severity", v) : own;
  };
  return (
    <ul className="divide-y">
      {findings.map((f) => (
        <li key={f.id} className={`py-2 ${dim ? "opacity-70" : ""}`}>
          <div className="flex items-center justify-between">
            <Link
              href={findingRoute(f.id)}
              className="font-medium hover:underline"
            >
              {f.title}
            </Link>
            <Badge className={sevColor[f.severity] ?? "bg-gray-100"}>
              {severity(f.severity)}
            </Badge>
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            {t("via")} <em>{enumLabel(t, "linkVia", f.link_via)}</em> ·{" "}
            {enumLabel(tFindings, "status", f.status)} ·{" "}
            {enumLabel(tFindings, "source", f.source)}
            {f.remediation_due_date &&
              ` · ${t("due", { date: formatDate(f.remediation_due_date) })}`}
          </div>
        </li>
      ))}
    </ul>
  );
}
