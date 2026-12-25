"use client";

// [OP-423] Texts were hard-coded (the default locale is English); they come from `auditAdvanced.auditQuickStatsBar` now.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  AlertTriangle,
  ClipboardCheck,
  Clock,
  FileWarning,
  ListChecks,
} from "lucide-react";

// ─────────────────────────────────────────────────────────────
// AuditQuickStatsBar
// Shows the key audit metrics the third-line team needs every day.
// Source: /api/v1/dashboard/audit-quick-stats.
//
// Placement: top of /audit/executions (and optionally a dashboard widget).
// ─────────────────────────────────────────────────────────────

interface QuickStats {
  openAudits: number;
  openNonconformities: number;
  overdueRemediations: number;
  openFindings: number;
  dueSoonFindings: number;
  today: string;
}

export function AuditQuickStatsBar({
  className = "",
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  const t = useTranslations("auditAdvanced.auditQuickStatsBar");
  const [stats, setStats] = useState<QuickStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/v1/dashboard/audit-quick-stats");
        if (res.ok) {
          const json = await res.json();
          if (!cancelled) setStats(json.data);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <div
        className={`rounded-lg border border-gray-200 bg-white p-3 text-xs text-gray-400 ${className}`}
      >
        {t("loading")}
      </div>
    );
  }
  if (!stats) return null;

  const total =
    stats.openAudits +
    stats.openFindings +
    stats.overdueRemediations +
    stats.openNonconformities +
    stats.dueSoonFindings;
  if (total === 0) {
    return (
      <div
        className={`rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 ${className}`}
      >
        {t("allClear")}
      </div>
    );
  }

  const pill = (
    href: string,
    icon: React.ReactNode,
    count: number,
    label: string,
    color: string,
    urgent = false,
  ) => (
    <Link
      href={href}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-sm transition-all hover:shadow-sm ${color} ${
        urgent ? "ring-2 ring-offset-1 ring-red-300" : ""
      }`}
    >
      {icon}
      <span className="font-semibold">{count}</span>
      <span className="text-[11px]">{label}</span>
    </Link>
  );

  return (
    <div
      className={`flex flex-wrap items-center gap-2 ${className}`}
      role="region"
      aria-label={t("regionLabel")}
    >
      {!compact && (
        <span className="text-[11px] font-semibold text-gray-500 mr-1">
          {t("heading")}
        </span>
      )}
      {stats.openAudits > 0 &&
        pill(
          "/audit/executions",
          <ClipboardCheck size={14} />,
          stats.openAudits,
          t("openAudits"),
          "bg-blue-50 text-blue-900 border-blue-200",
        )}
      {stats.openNonconformities > 0 &&
        pill(
          "/audit/executions",
          <FileWarning size={14} />,
          stats.openNonconformities,
          t("nonconformities"),
          "bg-orange-50 text-orange-900 border-orange-200",
        )}
      {stats.openFindings > 0 &&
        pill(
          "/audit/findings",
          <ListChecks size={14} />,
          stats.openFindings,
          t("openFindings"),
          "bg-amber-50 text-amber-900 border-amber-200",
        )}
      {stats.overdueRemediations > 0 &&
        pill(
          "/audit/executions",
          <AlertTriangle size={14} />,
          stats.overdueRemediations,
          t("overdueRemediations"),
          "bg-red-50 text-red-900 border-red-300",
          true,
        )}
      {stats.dueSoonFindings > 0 &&
        pill(
          "/audit/findings",
          <Clock size={14} />,
          stats.dueSoonFindings,
          t("dueSoon"),
          "bg-yellow-50 text-yellow-900 border-yellow-200",
        )}
    </div>
  );
}
