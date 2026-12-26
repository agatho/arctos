"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEnumLabel } from "@/lib/enum-label";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { parseEvidenceGapTexts } from "@grc/shared";
import type {
  EvidenceReviewJob,
  EvidenceReviewResult,
  EvidenceReviewGap,
} from "@grc/shared";

// Every classification but "compliant" used to be shown in the red of
// "non-compliant", so a partial or an undecided result looked like a failure.
const CLASSIFICATION_BADGE: Record<string, string> = {
  compliant: "bg-green-100 text-green-800 border-green-200",
  partially_compliant: "bg-yellow-100 text-yellow-800 border-yellow-200",
  non_compliant: "bg-red-100 text-red-800 border-red-200",
  inconclusive: "bg-gray-100 text-gray-700 border-gray-200",
};

export default function EvidenceReviewDetailPage() {
  const t = useTranslations("evidenceReview");
  const label = useEnumLabel();
  const { id } = useParams<{ id: string }>();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). The three fetches were always triggered
  // together and used together — one query, one object.
  const { data: pageData, isPending: loading } = useQuery<{
    job: EvidenceReviewJob | null;
    results: EvidenceReviewResult[];
    gaps: EvidenceReviewGap[];
  }>({
    queryKey: ["evidence-review", "jobs", id],
    queryFn: async () => {
      const [jobRes, resultsRes, gapsRes] = await Promise.all([
        fetch(`/api/v1/evidence-review/jobs/${id}`),
        fetch(`/api/v1/evidence-review/jobs/${id}/results?limit=50`),
        fetch(`/api/v1/evidence-review/jobs/${id}/gaps?limit=50`),
      ]);
      let job: EvidenceReviewJob | null = null;
      let results: EvidenceReviewResult[] = [];
      let gaps: EvidenceReviewGap[] = [];
      if (jobRes.ok) job = (await jobRes.json()).data;
      if (resultsRes.ok) results = (await resultsRes.json()).data;
      if (gapsRes.ok) gaps = (await gapsRes.json()).data;
      return { job, results, gaps };
    },
  });
  const job = pageData?.job ?? null;
  const results = pageData?.results ?? [];
  const gaps = pageData?.gaps ?? [];

  if (loading || !job) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Link href="/evidence-review">
          <Button variant="ghost" size="sm">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div>
          <h1 className="text-2xl font-bold">{job.name}</h1>
          <p className="text-muted-foreground">
            {job.description ?? t("jobDetail")}
          </p>
        </div>
      </div>

      {/* Results Table */}
      <Card>
        <CardHeader>
          <CardTitle>
            {t("results")} ({results.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {results.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between p-3 border rounded"
              >
                <div>
                  {/* [OP-495] the reviewed evidence, with its download or reference */}
                  <Link
                    href={`/controls/evidence/${r.evidenceId}`}
                    className="font-medium text-sm text-blue-700 hover:underline"
                    title={t("openEvidence")}
                  >
                    {r.artifactName}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {t("confidence")}: {Number(r.confidenceScore).toFixed(0)}%
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className={
                    CLASSIFICATION_BADGE[r.classification] ??
                    CLASSIFICATION_BADGE.inconclusive
                  }
                >
                  {t(`classification.${r.classification}`)}
                </Badge>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Gaps */}
      {gaps.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>
              {t("gaps")} ({gaps.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {gaps.map((g) => {
                // The review stores its gap texts in English. A gap the
                // rules wrote is shown from the catalogue, in the reader's
                // language; any other text is shown as it was entered.
                const rule = parseEvidenceGapTexts(g.title, g.description);
                return (
                  <div key={g.id} className="p-3 border rounded">
                    <div className="flex items-center justify-between">
                      <p className="font-medium text-sm">
                        {rule
                          ? t(`ruleGap.${rule.type}.title`, {
                              control: rule.controlTitle,
                            })
                          : g.title}
                      </p>
                      <Badge>{label("severity", g.severity)}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {rule
                        ? t(`ruleGap.${rule.type}.description`, {
                            period: rule.periodDays,
                            count:
                              rule.type === "outdated" ? rule.evidenceCount : 0,
                          })
                        : g.description}
                    </p>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
