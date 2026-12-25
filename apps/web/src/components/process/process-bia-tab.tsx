"use client";
// [OP-423] Texts were hard-coded (the default locale is English); they come from `bpmAdvanced.processBiaTab` now.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { enumLabel } from "@/lib/enum-label";
import { Loader2, Clock, Activity, AlertTriangle } from "lucide-react";

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useDateFormat } from "@/lib/format-date";

interface BiaImpact {
  id: string;
  biaAssessmentId: string;
  biaName: string;
  biaStatus: string;
  mtpdHours: number | null;
  rtoHours: number | null;
  rpoHours: number | null;
  impact24h: string | null;
  impact72h: string | null;
  impactReputation: number | null;
  impactOperational: number | null;
  impactFinancial: number | null;
  impactSafety: number | null;
  priorityRanking: number | null;
  isEssential: boolean;
  assessedAt: string | null;
}

type Translate = ReturnType<typeof useTranslations>;

function fmtHours(h: number | null, t: Translate) {
  if (h == null) return "—";
  if (h >= 24) return t("days", { value: (h / 24).toFixed(1) });
  return t("hours", { value: h });
}

export function ProcessBiaTab({ processId }: { processId: string }) {
  const t = useTranslations("bpmAdvanced.processBiaTab");
  const tBcms = useTranslations("bcms");
  const { formatDate, formatCurrency } = useDateFormat();
  const [impacts, setImpacts] = useState<BiaImpact[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancel = false;
    (async () => {
      setLoading(true);
      const resp = await fetch(`/api/v1/processes/${processId}/bia-impacts`);
      if (resp.ok) {
        const j = await resp.json();
        if (!cancel) setImpacts(j.data ?? []);
      }
      if (!cancel) setLoading(false);
    })();
    return () => {
      cancel = true;
    };
  }, [processId]);

  if (loading) {
    return (
      <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
    );
  }

  if (impacts.length === 0) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          {t("empty")}
          <br />
          <Link
            href="/bcms/bia/new"
            className="mt-2 inline-block text-primary underline"
          >
            {t("startBia")}
          </Link>
        </CardContent>
      </Card>
    );
  }

  const isCritical = impacts.some(
    (i) =>
      i.isEssential ||
      (i.priorityRanking !== null && i.priorityRanking <= 2) ||
      (i.rtoHours !== null && i.rtoHours <= 4),
  );

  return (
    <div className="space-y-4">
      {isCritical && (
        <div className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="h-4 w-4" />
          {t.rich("criticalBanner", {
            strong: (chunks) => <strong>{chunks}</strong>,
          })}
        </div>
      )}
      {impacts.map((i) => (
        <Card key={i.id}>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              <Link
                href={`/bcms/bia/${i.biaAssessmentId}`}
                className="hover:underline"
              >
                {i.biaName}
              </Link>
              <Badge variant="outline">
                {enumLabel(tBcms, "bia.status", i.biaStatus)}
              </Badge>
            </CardTitle>
            {i.assessedAt && (
              <CardDescription>
                {t("assessed", { date: formatDate(i.assessedAt) })}
              </CardDescription>
            )}
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <Metric
                icon={<Clock className="h-4 w-4" />}
                label={t("mtpd")}
                value={fmtHours(i.mtpdHours, t)}
              />
              <Metric
                icon={<Activity className="h-4 w-4" />}
                label={t("rto")}
                value={fmtHours(i.rtoHours, t)}
              />
              <Metric
                icon={<Activity className="h-4 w-4" />}
                label={t("rpo")}
                value={fmtHours(i.rpoHours, t)}
              />
              <Metric
                icon={<AlertTriangle className="h-4 w-4" />}
                label={t("priority")}
                value={i.priorityRanking?.toString() ?? "—"}
              />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
              <ImpactScore label={t("reputation")} value={i.impactReputation} />
              <ImpactScore
                label={t("operational")}
                value={i.impactOperational}
              />
              <ImpactScore label={t("financial")} value={i.impactFinancial} />
              <ImpactScore label={t("safety")} value={i.impactSafety} />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
              {i.impact24h && (
                <div>
                  <span className="text-muted-foreground">
                    {t("impact24h")}
                  </span>{" "}
                  <strong>
                    {formatCurrency(parseFloat(i.impact24h), "EUR")}
                  </strong>
                </div>
              )}
              {i.impact72h && (
                <div>
                  <span className="text-muted-foreground">
                    {t("impact72h")}
                  </span>{" "}
                  <strong>
                    {formatCurrency(parseFloat(i.impact72h), "EUR")}
                  </strong>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function Metric({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded border p-2">
      <div className="flex items-center gap-1 text-xs text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className="text-xl font-semibold">{value}</div>
    </div>
  );
}

function ImpactScore({
  label,
  value,
}: {
  label: string;
  value: number | null;
}) {
  const t = useTranslations("bpmAdvanced.processBiaTab");
  const color =
    value == null
      ? "text-muted-foreground"
      : value >= 4
        ? "text-red-600"
        : value === 3
          ? "text-amber-600"
          : "text-emerald-600";
  return (
    <div>
      <span className="text-muted-foreground">
        {t("scoreLabel", { label })}{" "}
      </span>
      <span className={`font-semibold ${color}`}>
        {t("score", { value: value ?? "—" })}
      </span>
    </div>
  );
}
