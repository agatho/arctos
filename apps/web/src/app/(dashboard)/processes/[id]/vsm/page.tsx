"use client";

// [OP-422] Texts were hard-coded (the default locale is English); they come from `processGrc.vsmPage` now.

// BPM Overhaul Phase 8: Value Stream Map view.

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { enumLabel } from "@/lib/enum-label";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  Loader2,
  ArrowLeft,
  GitMerge,
  Hourglass,
  TrendingUp,
} from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useDateFormat } from "@/lib/format-date";

interface Vsm {
  id: string;
  mapType: "current" | "future" | string;
  title: string;
  totalLeadTimeMinutes: string | null;
  totalValueAddMinutes: string | null;
  valueAddRatio: string | null;
  wasteAnalysis: Array<{ type: string; description: string; impact?: string }>;
  status: string;
  createdAt: string;
}

export default function VsmPage() {
  const t = useTranslations("processGrc.vsmPage");
  const params = useParams<{ id: string }>();
  const processId = params?.id ?? "";
  const { formatDate } = useDateFormat();
  const [maps, setMaps] = useState<Vsm[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!processId) return;
    let cancel = false;
    (async () => {
      const resp = await fetch(`/api/v1/processes/${processId}/vsm`);
      if (resp.ok && !cancel) {
        const j = await resp.json();
        setMaps(j.data ?? []);
      }
      if (!cancel) setLoading(false);
    })();
    return () => {
      cancel = true;
    };
  }, [processId]);

  return (
    <ModuleGate moduleKey="bpm">
      <div className="space-y-4 p-4">
        <Link
          href={`/processes/${processId}`}
          className="inline-flex items-center text-sm text-muted-foreground hover:underline"
        >
          <ArrowLeft className="mr-1 h-4 w-4" /> {t("back")}
        </Link>

        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <GitMerge className="h-6 w-6" /> {t("title")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("description")}</p>
        </div>

        {loading && <Loader2 className="mx-auto h-6 w-6 animate-spin" />}

        {!loading && maps.length === 0 && (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              {t("empty")}
            </CardContent>
          </Card>
        )}

        {!loading &&
          maps.map((m) => {
            const lead = m.totalLeadTimeMinutes
              ? parseFloat(m.totalLeadTimeMinutes)
              : 0;
            const va = m.totalValueAddMinutes
              ? parseFloat(m.totalValueAddMinutes)
              : 0;
            const ratio = m.valueAddRatio ? parseFloat(m.valueAddRatio) : 0;
            return (
              <Card key={m.id}>
                <CardHeader>
                  <CardTitle className="flex items-center justify-between">
                    <span>{m.title}</span>
                    <Badge variant="outline">
                      {m.mapType === "current" || m.mapType === "future"
                        ? t(`mapType.${m.mapType}`)
                        : m.mapType}
                    </Badge>
                  </CardTitle>
                  <CardDescription>
                    {t("meta", {
                      status: m.status,
                      date: formatDate(m.createdAt),
                    })}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="mb-4 grid grid-cols-3 gap-3">
                    <Metric
                      icon={<Hourglass className="h-4 w-4" />}
                      label={t("metrics.leadTime")}
                      value={t("hours", { value: (lead / 60).toFixed(1) })}
                    />
                    <Metric
                      icon={<TrendingUp className="h-4 w-4" />}
                      label={t("metrics.valueAdd")}
                      value={t("hours", { value: (va / 60).toFixed(1) })}
                    />
                    <Metric
                      icon={<GitMerge className="h-4 w-4" />}
                      label={t("metrics.valueAddRatio")}
                      value={t("percent", { value: ratio.toFixed(1) })}
                      tone={ratio >= 60 ? "ok" : ratio >= 30 ? "warn" : "bad"}
                    />
                  </div>
                  {(m.wasteAnalysis ?? []).length > 0 && (
                    <div>
                      <h4 className="mb-1 text-sm font-semibold">
                        {t("wasteAnalysis")}
                      </h4>
                      <ul className="space-y-1">
                        {m.wasteAnalysis.map((w, i) => (
                          <li key={i} className="text-sm">
                            <Badge variant="outline" className="mr-2">
                              {enumLabel(t, "wasteType", w.type)}
                            </Badge>
                            {w.description}
                            {w.impact && (
                              <span className="ml-2 text-xs text-muted-foreground">
                                {t("impact", { impact: w.impact })}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
      </div>
    </ModuleGate>
  );
}

function Metric({
  icon,
  label,
  value,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  tone?: "ok" | "warn" | "bad";
}) {
  const c =
    tone === "ok"
      ? "text-emerald-700"
      : tone === "warn"
        ? "text-amber-700"
        : tone === "bad"
          ? "text-red-700"
          : "text-foreground";
  return (
    <div className="rounded border p-2">
      <div className="flex items-center gap-1 text-xs text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className={`text-2xl font-semibold ${c}`}>{value}</div>
    </div>
  );
}
