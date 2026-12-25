"use client";

// [OP-520] Shared pieces of the four risk-quantification list pages
// (VaR calculations, appetite thresholds, sensitivity analyses, executive
// summaries). The overview linked to all four, and none existed.

import Link from "next/link";
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { rqMethodologyValues } from "@grc/shared";

import { Button } from "@/components/ui/button";
import { fetchJson } from "@/lib/api-client";

/** Response shape of the paginated risk-quantification list routes. */
export interface RqListResponse<T> {
  data: T[];
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

interface RqConfigRow {
  methodology?: string;
  defaultIterations?: number;
  currencyCode?: string;
}

/**
 * The organisation's quantification settings. Amounts are shown in its
 * currency; without a stored configuration the route defaults apply.
 */
export function useRqConfig(): {
  currency: string;
  methodology: string;
  defaultIterations: number;
} {
  const { data } = useQuery({
    queryKey: ["risk-quantification", "config"],
    queryFn: () =>
      fetchJson<{ data: RqConfigRow | null }>(
        "/api/v1/risk-quantification/config",
      ),
  });
  const config = data?.data ?? null;
  // [OP-521] Only the methods the engine computes; "hybrid" was the old
  // default and was never computed.
  const methodology = rqMethodologyValues.find(
    (m) => m === config?.methodology,
  );
  return {
    currency: config?.currencyCode ?? "EUR",
    methodology: methodology ?? "monte_carlo",
    defaultIterations: config?.defaultIterations ?? 10000,
  };
}

/**
 * [OP-521] The risks a calculation or a sensitivity parameter can select:
 * live risks of the organisation with FAIR parameters.
 */
export function useQuantifiedRisks() {
  return useQuery({
    queryKey: ["risk-quantification", "fair-risks"],
    queryFn: () =>
      fetchJson<{ data: Array<{ id: string; title: string }> }>(
        "/api/v1/risk-quantification/fair-risks",
      ),
  });
}

/** Postgres `numeric` columns arrive as strings; `null` stays `null`. */
export function toAmount(
  value: string | number | null | undefined,
): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function RqPageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  const tHeader = useTranslations("riskQuantification");
  return (
    <div className="space-y-2">
      <Link
        href="/risk-quantification/overview"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {tHeader("backToOverview")}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="text-muted-foreground">{description}</p>
        </div>
        {actions && <div className="flex gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function RqPager({
  page,
  totalPages,
  onPage,
}: {
  page: number;
  totalPages: number;
  onPage: (page: number) => void;
}) {
  const tPager = useTranslations("riskQuantification");
  if (totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-end gap-2 text-sm">
      <Button
        variant="outline"
        size="sm"
        disabled={page <= 1}
        aria-label={tPager("pager.previous")}
        onClick={() => onPage(page - 1)}
      >
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <span>{tPager("pager.page", { page, total: totalPages })}</span>
      <Button
        variant="outline"
        size="sm"
        disabled={page >= totalPages}
        aria-label={tPager("pager.next")}
        onClick={() => onPage(page + 1)}
      >
        <ChevronRight className="h-4 w-4" />
      </Button>
    </div>
  );
}

/** Class of the native selects in the risk-quantification forms. */
export const RQ_SELECT_CLASS =
  "rounded-md border border-input bg-background px-2 py-1.5 text-sm";
