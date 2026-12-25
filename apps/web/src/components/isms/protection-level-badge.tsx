import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { enumLabel } from "@/lib/enum-label";
import type { ProtectionLevel } from "@grc/shared";

const levelStyles: Record<ProtectionLevel, string> = {
  normal: "bg-green-100 text-green-800 border-green-200",
  high: "bg-orange-100 text-orange-800 border-orange-200",
  very_high: "bg-red-100 text-red-800 border-red-200",
};

interface ProtectionLevelBadgeProps {
  level: ProtectionLevel | null | undefined;
  className?: string;
}

// [OP-496] The label comes from `isms.protectionLevels`. The component used to
// carry its own map and defaulted to German, so the English interface showed
// "Hoch" and "Sehr Hoch".
export function ProtectionLevelBadge({
  level,
  className = "",
}: ProtectionLevelBadgeProps) {
  const t = useTranslations("isms");
  if (!level) {
    return (
      <Badge
        variant="outline"
        className={`bg-gray-50 text-gray-400 border-gray-200 ${className}`}
      >
        --
      </Badge>
    );
  }

  return (
    <Badge
      variant="outline"
      className={`${levelStyles[level] ?? ""} ${className}`}
    >
      {enumLabel(t, "protectionLevels", level)}
    </Badge>
  );
}
