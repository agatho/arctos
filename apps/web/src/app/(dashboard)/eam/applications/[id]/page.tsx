"use client";

// [OP-531] The application list linked every row to /eam/applications/:id,
// which had no page (the link scanner missed it, see
// scripts/audit-ui-page-links.mjs). The detail shows the element
// (GET /api/v1/eam/elements/:id, with its relationships), its portfolio
// data (GET /api/v1/eam/applications/:id/portfolio) and the names of the
// related elements (GET /api/v1/eam/elements). Editing goes through
// PUT /api/v1/eam/elements/:id and PUT .../portfolio, both admin only.

import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ApplicationElementForm,
  ApplicationPortfolioForm,
  type ApplicationElement,
  type ApplicationPortfolio,
} from "@/components/eam/application-edit-forms";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import { apiErrorFromResponse, ApiRequestError } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel } from "@/lib/enum-label";
import { useDateFormat } from "@/lib/format-date";

// Mirrors withAuth(...) of PUT /api/v1/eam/elements/:id and
// PUT /api/v1/eam/applications/:id/portfolio.
const EDIT_ROLES = ["admin"] as const;

interface Relationship {
  id: string;
  sourceId: string;
  targetId: string;
  relationshipType: string;
}

interface ElementDetail extends ApplicationElement {
  layer: string;
  type: string;
  relationships: Relationship[];
}

interface NamedElement {
  id: string;
  name: string;
  type: string;
}

export default function ApplicationDetailPage() {
  return (
    <ModuleGate moduleKey="eam">
      <ModuleTabNav />
      <ApplicationDetailInner />
    </ModuleGate>
  );
}

function ApplicationDetailInner() {
  const t = useTranslations("eam");
  const apiErrorMessage = useApiErrorMessage();
  const { formatDay, formatNumber, formatCurrency } = useDateFormat();
  const { id } = useParams<{ id: string }>();
  const canEdit = useHasOrgRole(EDIT_ROLES);
  const [editing, setEditing] = useState<"element" | "portfolio" | null>(null);

  const elementQuery = useQuery<ElementDetail>({
    queryKey: ["eam", "application", id, "element"],
    queryFn: async () => {
      const res = await fetch(`/api/v1/eam/elements/${id}`);
      if (!res.ok) throw await apiErrorFromResponse(res);
      return (await res.json()).data as ElementDetail;
    },
  });

  const portfolioQuery = useQuery<ApplicationPortfolio | null>({
    queryKey: ["eam", "application", id, "portfolio"],
    queryFn: async () => {
      const res = await fetch(`/api/v1/eam/applications/${id}/portfolio`);
      if (!res.ok) throw await apiErrorFromResponse(res);
      return ((await res.json()).data ?? null) as ApplicationPortfolio | null;
    },
  });

  const namesQuery = useQuery<NamedElement[]>({
    queryKey: ["eam", "application", "element-names"],
    queryFn: async () => {
      // Page through: the route returns at most 100 per call.
      const all: NamedElement[] = [];
      for (let offset = 0; offset < 5000; offset += 100) {
        const res = await fetch(
          `/api/v1/eam/elements?limit=100&offset=${offset}`,
        );
        if (!res.ok) throw await apiErrorFromResponse(res);
        const page = ((await res.json()).data ?? []) as NamedElement[];
        all.push(...page);
        if (page.length < 100) break;
      }
      return all;
    },
  });

  const back = (
    <Link
      href="/eam/applications"
      className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
    >
      <ArrowLeft className="h-4 w-4" />
      {t("applicationDetail.back")}
    </Link>
  );

  if (elementQuery.isPending) {
    return (
      <div className="space-y-4">
        {back}
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (elementQuery.isError) {
    const notFound =
      elementQuery.error instanceof ApiRequestError &&
      elementQuery.error.status === 404;
    return (
      <div className="space-y-4">
        {back}
        <p role="alert" className="text-sm text-red-700">
          {notFound
            ? t("applicationDetail.notFound")
            : apiErrorMessage(
                elementQuery.error,
                t("applicationDetail.loadFailed"),
              )}
        </p>
      </div>
    );
  }

  const el = elementQuery.data;
  const p = portfolioQuery.data ?? null;
  const nameOf = (other: string) =>
    namesQuery.data?.find((n) => n.id === other) ?? null;
  const none = t("applicationDetail.none");

  const field = (labelText: string, value: ReactNode) => (
    <div>
      <dt className="text-xs text-muted-foreground">{labelText}</dt>
      <dd className="text-sm">{value ?? none}</dd>
    </div>
  );

  return (
    <div className="space-y-6">
      {back}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{el.name}</h1>
          <p className="text-sm text-muted-foreground">
            {enumLabel(t, "layers", el.layer)} ·{" "}
            {enumLabel(t, "types", el.type)}
          </p>
        </div>
        {el.criticality && (
          <Badge variant="outline">
            {enumLabel(
              t,
              "applicationDetail.criticalityValues",
              el.criticality,
            )}
          </Badge>
        )}
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>{t("applicationDetail.general")}</CardTitle>
          {canEdit && editing !== "element" && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setEditing("element")}
            >
              {t("applicationDetail.edit")}
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {editing === "element" ? (
            <ApplicationElementForm
              element={el}
              onDone={async (saved) => {
                setEditing(null);
                if (saved) await elementQuery.refetch();
              }}
            />
          ) : (
            <dl className="grid gap-3 sm:grid-cols-2">
              {field(t("applicationDetail.description"), el.description)}
              {field(t("applicationDetail.department"), el.department)}
            </dl>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>{t("applicationDetail.portfolio")}</CardTitle>
          {canEdit && editing !== "portfolio" && !portfolioQuery.isError && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setEditing("portfolio")}
            >
              {t("applicationDetail.edit")}
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {portfolioQuery.isError ? (
            <p role="alert" className="text-sm text-red-700">
              {apiErrorMessage(
                portfolioQuery.error,
                t("applicationDetail.portfolioLoadFailed"),
              )}
            </p>
          ) : portfolioQuery.isPending ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : editing === "portfolio" ? (
            <ApplicationPortfolioForm
              elementId={el.id}
              portfolio={p}
              onDone={async (saved) => {
                setEditing(null);
                if (saved) await portfolioQuery.refetch();
              }}
            />
          ) : !p ? (
            <p className="text-sm text-muted-foreground">
              {t("applicationDetail.noPortfolio")}
            </p>
          ) : (
            <dl className="grid gap-3 sm:grid-cols-3">
              {field(t("applicationDetail.vendorName"), p.vendorName)}
              {field(t("applicationDetail.version"), p.version)}
              {field(
                t("applicationDetail.licenseType"),
                p.licenseType
                  ? enumLabel(t, "values.licenseType", p.licenseType)
                  : null,
              )}
              {field(
                t("applicationDetail.lifecycleStatus"),
                p.lifecycleStatus
                  ? enumLabel(t, "values.lifecycleStatus", p.lifecycleStatus)
                  : null,
              )}
              {field(
                t("portfolio.timeClassification"),
                p.timeClassification
                  ? enumLabel(t, "portfolio", p.timeClassification)
                  : null,
              )}
              {field(
                t("applicationDetail.dataClassification"),
                p.dataClassification
                  ? enumLabel(
                      t,
                      "applicationDetail.classificationValues",
                      p.dataClassification,
                    )
                  : null,
              )}
              {field(
                t("applicationDetail.plannedIntroduction"),
                p.plannedIntroduction ? formatDay(p.plannedIntroduction) : null,
              )}
              {field(
                t("applicationDetail.goLiveDate"),
                p.goLiveDate ? formatDay(p.goLiveDate) : null,
              )}
              {field(
                t("portfolio.plannedEol"),
                p.plannedEol ? formatDay(p.plannedEol) : null,
              )}
              {field(
                t("portfolio.businessValue"),
                p.businessValue != null ? formatNumber(p.businessValue) : null,
              )}
              {field(
                t("portfolio.technicalCondition"),
                p.technicalCondition != null
                  ? formatNumber(p.technicalCondition)
                  : null,
              )}
              {field(
                t("portfolio.annualCost"),
                p.annualCost != null && p.annualCost !== ""
                  ? formatCurrency(Number(p.annualCost), "EUR")
                  : null,
              )}
              {field(
                t("portfolio.userCount"),
                p.userCount != null ? formatNumber(p.userCount) : null,
              )}
              {field(t("applicationDetail.costCenter"), p.costCenter)}
            </dl>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("applicationDetail.relationships")}</CardTitle>
        </CardHeader>
        <CardContent>
          {namesQuery.isError && (
            <p role="alert" className="mb-2 text-sm text-red-700">
              {apiErrorMessage(
                namesQuery.error,
                t("applicationDetail.namesLoadFailed"),
              )}
            </p>
          )}
          {el.relationships.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("applicationDetail.noRelationships")}
            </p>
          ) : (
            <ul className="space-y-1 text-sm">
              {el.relationships.map((r) => {
                const outgoing = r.sourceId === el.id;
                const otherId = outgoing ? r.targetId : r.sourceId;
                const other = nameOf(otherId);
                const otherName =
                  other?.name ?? t("applicationDetail.unknownElement");
                return (
                  <li key={r.id} className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">
                      {outgoing
                        ? t("applicationDetail.outgoing")
                        : t("applicationDetail.incoming")}
                    </Badge>
                    <span>
                      {enumLabel(t, "relationshipTypes", r.relationshipType)}
                    </span>
                    {other?.type === "application" ? (
                      <Link
                        href={`/eam/applications/${otherId}`}
                        className="text-primary hover:underline"
                      >
                        {otherName}
                      </Link>
                    ) : (
                      <span>{otherName}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
