"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { cn } from "@grc/ui";
import { riskScoreLevel, type RiskScoreLevel } from "@grc/shared";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface RiskScoreBadgeProps {
  score: number | null;
  size?: "sm" | "md" | "lg";
}

// ---------------------------------------------------------------------------
// Score -> color & label mapping (matches heat map ranges)
// ---------------------------------------------------------------------------

// [OP-447] The bands live in @grc/shared, shared with the IS risk pages.
const LEVEL_STYLES: Record<RiskScoreLevel, { bg: string; text: string }> = {
  low: { bg: "bg-emerald-100", text: "text-emerald-800" },
  medium: { bg: "bg-yellow-100", text: "text-yellow-800" },
  high: { bg: "bg-orange-100", text: "text-orange-800" },
  veryHigh: { bg: "bg-red-100", text: "text-red-800" },
  critical: { bg: "bg-purple-100", text: "text-purple-800" },
};

function getScoreConfig(score: number): {
  bg: string;
  text: string;
  labelKey: string;
} {
  const level = riskScoreLevel(score);
  return { ...LEVEL_STYLES[level], labelKey: level };
}

const SIZE_CLASSES = {
  sm: "text-[10px] px-1.5 py-0",
  md: "text-xs px-2 py-0.5",
  lg: "text-sm px-2.5 py-1",
} as const;

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function RiskScoreBadge({ score, size = "md" }: RiskScoreBadgeProps) {
  const t = useTranslations("risk");

  if (score === null || score === undefined) {
    return (
      <Badge
        variant="outline"
        className={cn(
          "border-gray-200 bg-gray-50 text-gray-400 font-normal",
          SIZE_CLASSES[size],
        )}
      >
        --
      </Badge>
    );
  }

  const config = getScoreConfig(score);

  return (
    <Badge
      variant="outline"
      className={cn(
        "font-semibold border-transparent",
        config.bg,
        config.text,
        SIZE_CLASSES[size],
      )}
    >
      <span className="font-bold mr-1">{score}</span>
      <span className="font-normal">{t(`score.${config.labelKey}`)}</span>
    </Badge>
  );
}
