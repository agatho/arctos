import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { enumLabel } from "@/lib/enum-label";
import type { IncidentSeverity } from "@grc/shared";

const severityStyles: Record<IncidentSeverity, string> = {
  low: "bg-gray-100 text-gray-700 border-gray-200",
  medium: "bg-yellow-100 text-yellow-800 border-yellow-200",
  high: "bg-orange-100 text-orange-800 border-orange-200",
  critical: "bg-red-100 text-red-800 border-red-200",
};

interface IncidentSeverityBadgeProps {
  severity: IncidentSeverity;
  className?: string;
}

// [OP-496] The label comes from `isms.incidentSeverity` in the catalogue; the
// component used to carry its own two-language map (OP-443).
export function IncidentSeverityBadge({
  severity,
  className = "",
}: IncidentSeverityBadgeProps) {
  const t = useTranslations("isms");
  return (
    <Badge
      variant="outline"
      className={`${severityStyles[severity] ?? ""} ${className}`}
    >
      {enumLabel(t, "incidentSeverity", severity)}
    </Badge>
  );
}
