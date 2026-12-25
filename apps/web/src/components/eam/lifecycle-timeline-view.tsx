"use client";

// [OP-531] Timeline view of the application portfolio. "Timeline view" on
// the application list switched a state nothing read. The data come from
// GET /api/v1/eam/applications/lifecycle-timeline: per application the
// planned introduction, the go-live, the planned end of life and the
// lifecycle status. The view groups the applications by lifecycle status;
// each row states its dates as text and draws two bars on a common time
// axis: introduction (planned introduction to go-live) and operation
// (go-live to planned end of life, or to the end of the axis when no end of
// life is planned). The bars are decorative; the dates in the row carry the
// information.

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { Loader2 } from "lucide-react";

import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel } from "@/lib/enum-label";
import { useDateFormat } from "@/lib/format-date";

interface TimelineRow {
  id: string;
  name: string;
  plannedIntroduction: string | null;
  goLiveDate: string | null;
  plannedEol: string | null;
  lifecycleStatus: string;
}

const PHASES = [
  "planned",
  "active",
  "phase_out",
  "end_of_life",
  "retired",
] as const;

const day = (d: string) => Date.parse(`${d}T00:00:00Z`);

export function LifecycleTimelineView() {
  const tTimeline = useTranslations("eam");
  const apiErrorMessage = useApiErrorMessage();
  const { formatDay } = useDateFormat();

  const rowsQuery = useQuery<TimelineRow[]>({
    queryKey: ["eam", "applications", "lifecycle-timeline"],
    queryFn: async () => {
      const res = await fetch("/api/v1/eam/applications/lifecycle-timeline");
      if (!res.ok) throw await apiErrorFromResponse(res);
      return ((await res.json()).data ?? []) as TimelineRow[];
    },
  });

  if (rowsQuery.isPending) {
    return <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />;
  }
  if (rowsQuery.isError) {
    return (
      <p role="alert" className="text-sm text-red-700">
        {apiErrorMessage(
          rowsQuery.error,
          tTimeline("portfolio.timeline.loadFailed"),
        )}
      </p>
    );
  }

  const rows = rowsQuery.data;
  if (rows.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {tTimeline("portfolio.timeline.empty")}
      </p>
    );
  }

  const dates = rows
    .flatMap((r) => [r.plannedIntroduction, r.goLiveDate, r.plannedEol])
    .filter((d): d is string => !!d)
    .map(day);
  const min = dates.length ? Math.min(...dates) : 0;
  const max = dates.length ? Math.max(...dates) : 0;
  const span = Math.max(max - min, 1);
  const pos = (d: string) => ((day(d) - min) / span) * 100;

  const bar = (from: string | null, to: string | null, className: string) => {
    if (!from && !to) return null;
    const left = from ? pos(from) : 0;
    const right = to ? pos(to) : 100;
    return (
      <span
        className={`absolute top-1 h-3 rounded ${className}`}
        style={{
          left: `${left}%`,
          width: `${Math.max(right - left, 1)}%`,
        }}
      />
    );
  };

  const groups = [
    ...PHASES,
    ...new Set(
      rows
        .map((r) => r.lifecycleStatus)
        .filter((s) => !(PHASES as readonly string[]).includes(s)),
    ),
  ]
    .map((phase) => ({
      phase,
      items: rows.filter((r) => r.lifecycleStatus === phase),
    }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="space-y-4">
      {dates.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {tTimeline("portfolio.timeline.range", {
            from: formatDay(new Date(min).toISOString().slice(0, 10)),
            to: formatDay(new Date(max).toISOString().slice(0, 10)),
          })}
        </p>
      )}
      <ul className="flex flex-wrap gap-3 text-xs">
        <li className="flex items-center gap-1">
          <span className="inline-block h-3 w-3 rounded bg-blue-300" />
          {tTimeline("portfolio.timeline.introduction")}
        </li>
        <li className="flex items-center gap-1">
          <span className="inline-block h-3 w-3 rounded bg-green-400" />
          {tTimeline("portfolio.timeline.operation")}
        </li>
      </ul>
      {groups.map(({ phase, items }) => (
        <section key={phase} className="space-y-1">
          <h2 className="text-sm font-semibold">
            {enumLabel(tTimeline, "values.lifecycleStatus", phase)} (
            {items.length})
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th scope="col" className="py-1 pr-3 font-medium">
                    {tTimeline("portfolio.timeline.application")}
                  </th>
                  <th scope="col" className="py-1 pr-3 font-medium">
                    {tTimeline("applicationDetail.plannedIntroduction")}
                  </th>
                  <th scope="col" className="py-1 pr-3 font-medium">
                    {tTimeline("applicationDetail.goLiveDate")}
                  </th>
                  <th scope="col" className="py-1 pr-3 font-medium">
                    {tTimeline("portfolio.plannedEol")}
                  </th>
                  <th scope="col" className="w-1/3 py-1 font-medium">
                    {tTimeline("portfolio.timeline.bars")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id} className="border-b last:border-0">
                    <td className="py-1 pr-3">
                      <Link
                        href={`/eam/applications/${r.id}`}
                        className="text-primary hover:underline"
                      >
                        {r.name}
                      </Link>
                    </td>
                    <td className="py-1 pr-3">
                      {formatDay(r.plannedIntroduction)}
                    </td>
                    <td className="py-1 pr-3">{formatDay(r.goLiveDate)}</td>
                    <td className="py-1 pr-3">{formatDay(r.plannedEol)}</td>
                    <td className="py-1">
                      <div
                        className="relative h-5 rounded bg-gray-100"
                        aria-hidden="true"
                      >
                        {r.plannedIntroduction &&
                          bar(
                            r.plannedIntroduction,
                            r.goLiveDate ?? r.plannedEol,
                            "bg-blue-300",
                          )}
                        {r.goLiveDate &&
                          bar(r.goLiveDate, r.plannedEol, "bg-green-400")}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
