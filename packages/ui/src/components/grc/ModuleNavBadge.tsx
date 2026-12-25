"use client";

import { cn } from "../../utils";

interface ModuleNavBadgeProps {
  count: number;
  hasOverdue: boolean;
  className?: string;
}

export function ModuleNavBadge({
  count,
  hasOverdue,
  className,
}: ModuleNavBadgeProps) {
  if (count === 0) return null;

  return (
    <span
      className={cn(
        "inline-flex items-center justify-center min-w-[1.25rem] h-4 px-1 rounded-full text-[10px] font-bold",
        // [ARCTOS-FULL-2026-08-31 · OP-049] This is the same building
        // block as the counter on the bell, which E2E-TRIAGE-4 §6.2.2
        // already corrected: 10 px bold, white, on `bg-red-500` = 3.82:1.
        // The same remedy, so that the two counters also look the same:
        // `bg-red-700` = 6.42:1. Blue stays — `--color-blue-500` is
        // overridden in the design system and carries white at 4.73:1.
        hasOverdue ? "bg-red-700 text-white" : "bg-blue-500 text-white",
        className,
      )}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
