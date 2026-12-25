"use client";

import { cn } from "../../utils";

interface DamageIndexBadgeProps {
  value: number | null | undefined;
  showTooltip?: boolean;
  tooltipText?: string;
  className?: string;
}

function getColor(value: number): string {
  // [ARCTOS-FULL-2026-08-31 · OP-049] The ladder carried white on red-500
  // (3.82:1), orange-400 (2.38:1) and green-500 (2.22:1) — and already
  // `gray-900` on the two middle steps. The fill colours here are the
  // MESSAGE (damage index as a traffic light); shifting them would mean
  // changing the scale. So all five fills stay unchanged and the text
  // becomes uniformly dark — which at the same time makes the ladder more
  // consistent than before: 4.69 / 7.53 / 11.43 / 11.67 / 8.06:1.
  if (value >= 81) return "bg-red-500 text-gray-900";
  if (value >= 61) return "bg-orange-400 text-gray-900";
  if (value >= 41) return "bg-yellow-400 text-gray-900";
  if (value >= 21) return "bg-lime-400 text-gray-900";
  return "bg-green-500 text-gray-900";
}

export function DamageIndexBadge({
  value,
  showTooltip = false,
  tooltipText,
  className,
}: DamageIndexBadgeProps) {
  if (value == null) return null;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold",
        getColor(value),
        className,
      )}
      title={showTooltip ? tooltipText : undefined}
    >
      DI: {value}
    </span>
  );
}
