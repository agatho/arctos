"use client";

// [OP-393] Showed "Loading..." forever next to an "Add object" button that
// did nothing; GET /api/v1/eam/catalog searches and pages the inventory.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

interface CatalogPage {
  items: Array<{
    id: string;
    name: string | null;
    objectType: string;
    status?: string | null;
    keywords?: string[] | null;
  }>;
  total: number;
  page: number;
  pageSize: number;
  facets: Array<{
    field: string;
    values: Array<{ value: string; count: number }>;
  }>;
}

const PAGE_SIZE = 50;

export default function EamCatalogPage() {
  const t = useTranslations("eamCatalog");
  const [search, setSearch] = useState("");
  const [applied, setApplied] = useState("");
  const [objectType, setObjectType] = useState("");
  const [page, setPage] = useState(1);

  const q = useQuery<CatalogPage>({
    queryKey: ["eam", "catalog", applied, objectType, page],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (applied) params.set("search", applied);
      if (objectType) params.set("objectType", objectType);
      const res = await fetch(`/api/v1/eam/catalog?${params}`);
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()).data as CatalogPage;
    },
  });

  const typeLabel = (v: string) =>
    t.has(`objectTypes.${v}`) ? t(`objectTypes.${v}`) : v;
  const d = q.data;
  const types = d?.facets.find((f) => f.field === "objectType")?.values ?? [];
  const pages = d ? Math.max(1, Math.ceil(d.total / PAGE_SIZE)) : 1;

  return (
    <ModuleGate moduleKey="eam">
      <div className="space-y-6">
        <ModuleTabNav />
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("list.subtitle")}
          </p>
        </div>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setApplied(search.trim());
          }}
        >
          <input
            type="search"
            className="w-64 rounded border px-2 py-1.5 text-sm"
            placeholder={t("filters.search")}
            aria-label={t("filters.search")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="rounded border px-2 py-1.5 text-sm"
            aria-label={t("filters.objectType")}
            value={objectType}
            onChange={(e) => {
              setPage(1);
              setObjectType(e.target.value);
            }}
          >
            <option value="">{t("list.allTypes")}</option>
            {types.map((v) => (
              <option key={v.value} value={v.value}>
                {typeLabel(v.value)} ({v.count})
              </option>
            ))}
            {objectType && !types.some((v) => v.value === objectType) && (
              <option value={objectType}>{typeLabel(objectType)}</option>
            )}
          </select>
          <Button type="submit" size="sm">
            {t("list.searchAction")}
          </Button>
        </form>

        <Card>
          <CardContent className="pt-6">
            {q.isError ? (
              <p role="alert" className="text-sm text-red-700">
                {t("list.loadFailed")}
              </p>
            ) : q.isPending || !d ? (
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            ) : d.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("list.empty")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-2 pr-4 font-medium">
                        {t("list.name")}
                      </th>
                      <th className="py-2 pr-4 font-medium">
                        {t("filters.objectType")}
                      </th>
                      <th className="py-2 pr-4 font-medium">
                        {t("filters.keywords")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.items.map((item) => (
                      <tr
                        key={`${item.objectType}-${item.id}`}
                        className="border-b last:border-0"
                      >
                        <td className="py-2 pr-4">
                          {item.name ?? t("list.none")}
                        </td>
                        <td className="py-2 pr-4">
                          {typeLabel(item.objectType)}
                        </td>
                        <td className="py-2 pr-4">
                          {item.keywords?.length
                            ? item.keywords.join(", ")
                            : t("list.none")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {d && d.total > PAGE_SIZE && (
          <div className="flex items-center gap-3 text-sm">
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              {t("list.previous")}
            </Button>
            <span>{t("list.pageOf", { page, pages, total: d.total })}</span>
            <Button
              size="sm"
              variant="outline"
              disabled={page >= pages}
              onClick={() => setPage((p) => p + 1)}
            >
              {t("list.next")}
            </Button>
          </div>
        )}
      </div>
    </ModuleGate>
  );
}
