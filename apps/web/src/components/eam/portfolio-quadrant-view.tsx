"use client";

// [OP-531] Quadrant view of the application portfolio. "Quadrant view" on
// the application list switched a state nothing read. The data come from
// GET /api/v1/eam/applications/portfolio-quadrant, which returns the
// applications that have both a business value and a technical condition
// score (1 to 5). The view is a table: rows are business value 5..1, columns
// technical condition 1..5, so the axes are real headers a screen reader
// announces. The four TIME quadrants are shaded (3 and above counts as high):
// high value and condition invest, high value and low condition migrate, low
// value and high condition tolerate, both low eliminate.

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { Loader2 } from "lucide-react";

import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";

interface QuadrantPoint {
  id: string;
  name: string;
  businessValue: number;
  technicalCondition: number;
}

const SCORES = [1, 2, 3, 4, 5] as const;

type Quadrant = "invest" | "migrate" | "tolerate" | "eliminate";

function quadrantOf(businessValue: number, condition: number): Quadrant {
  const highValue = businessValue >= 3;
  const highCondition = condition >= 3;
  if (highValue) return highCondition ? "invest" : "migrate";
  return highCondition ? "tolerate" : "eliminate";
}

const SHADE: Record<Quadrant, string> = {
  invest: "bg-green-50",
  migrate: "bg-yellow-50",
  tolerate: "bg-blue-50",
  eliminate: "bg-red-50",
};

export function PortfolioQuadrantView({
  totalApplications,
}: {
  totalApplications: number;
}) {
  const t = useTranslations("eam");
  const apiErrorMessage = useApiErrorMessage();

  const pointsQuery = useQuery<QuadrantPoint[]>({
    queryKey: ["eam", "applications", "portfolio-quadrant"],
    queryFn: async () => {
      const res = await fetch("/api/v1/eam/applications/portfolio-quadrant");
      if (!res.ok) throw await apiErrorFromResponse(res);
      return ((await res.json()).data ?? []) as QuadrantPoint[];
    },
  });

  if (pointsQuery.isPending) {
    return <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />;
  }
  if (pointsQuery.isError) {
    return (
      <p role="alert" className="text-sm text-red-700">
        {apiErrorMessage(pointsQuery.error, t("portfolio.quadrant.loadFailed"))}
      </p>
    );
  }

  const points = pointsQuery.data;
  const unscored = Math.max(0, totalApplications - points.length);

  if (points.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("portfolio.quadrant.empty")}
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {t("portfolio.quadrant.hint")}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full table-fixed border-collapse text-sm">
          <caption className="sr-only">
            {t("portfolio.quadrant.caption")}
          </caption>
          <thead>
            <tr>
              <th scope="col" className="w-28 p-1 text-left text-xs">
                {t("portfolio.quadrant.corner")}
              </th>
              {SCORES.map((c) => (
                <th
                  key={c}
                  scope="col"
                  className="p-1 text-center text-xs font-medium"
                >
                  {t("portfolio.quadrant.conditionScore", { score: c })}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...SCORES].reverse().map((bv) => (
              <tr key={bv}>
                <th scope="row" className="p-1 text-left text-xs font-medium">
                  {t("portfolio.quadrant.valueScore", { score: bv })}
                </th>
                {SCORES.map((c) => {
                  const quadrant = quadrantOf(bv, c);
                  const here = points.filter(
                    (p) => p.businessValue === bv && p.technicalCondition === c,
                  );
                  return (
                    <td
                      key={c}
                      className={`h-16 border p-1 align-top ${SHADE[quadrant]}`}
                    >
                      <span className="sr-only">
                        {t(`portfolio.${quadrant}`)}
                      </span>
                      <ul className="space-y-0.5">
                        {here.map((p) => (
                          <li key={p.id}>
                            <Link
                              href={`/eam/applications/${p.id}`}
                              className="text-primary hover:underline"
                            >
                              {p.name}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul
        className="flex flex-wrap gap-3 text-xs"
        aria-label={t("portfolio.quadrant.legend")}
      >
        {(["invest", "migrate", "tolerate", "eliminate"] as const).map((q) => (
          <li key={q} className="flex items-center gap-1">
            <span className={`inline-block h-3 w-3 border ${SHADE[q]}`} />
            {t(`portfolio.${q}`)} — {t(`portfolio.quadrant.meaning.${q}`)}
          </li>
        ))}
      </ul>
      {unscored > 0 && (
        <p className="text-xs text-muted-foreground">
          {t("portfolio.quadrant.unscored", { count: unscored })}
        </p>
      )}
    </div>
  );
}
