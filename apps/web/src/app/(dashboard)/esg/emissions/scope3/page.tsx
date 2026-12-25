"use client";

// [OP-422] Texts were hard-coded (the default locale is English); they come from `esgAdvanced.scope3Page` now.

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  Truck,
  ShoppingBag,
  Plane,
  Users,
  Building2,
  Recycle,
  Factory,
  Zap,
  Fuel,
  Globe,
  DollarSign,
  ArrowLeft,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { ModuleGate } from "@/components/module/module-gate";

const SCOPE3_CATEGORIES = [
  {
    num: 1,
    key: "purchased_goods",
    icon: ShoppingBag,
    upstream: true,
  },
  {
    num: 2,
    key: "capital_goods",
    icon: Building2,
    upstream: true,
  },
  {
    num: 3,
    key: "fuel_energy",
    icon: Fuel,
    upstream: true,
  },
  {
    num: 4,
    key: "upstream_transport",
    icon: Truck,
    upstream: true,
  },
  {
    num: 5,
    key: "waste",
    icon: Recycle,
    upstream: true,
  },
  {
    num: 6,
    key: "business_travel",
    icon: Plane,
    upstream: true,
  },
  {
    num: 7,
    key: "commuting",
    icon: Users,
    upstream: true,
  },
  {
    num: 8,
    key: "upstream_leased",
    icon: Building2,
    upstream: true,
  },
  {
    num: 9,
    key: "downstream_transport",
    icon: Truck,
    upstream: false,
  },
  {
    num: 10,
    key: "processing",
    icon: Factory,
    upstream: false,
  },
  {
    num: 11,
    key: "use_of_products",
    icon: Zap,
    upstream: false,
  },
  {
    num: 12,
    key: "end_of_life",
    icon: Recycle,
    upstream: false,
  },
  {
    num: 13,
    key: "downstream_leased",
    icon: Building2,
    upstream: false,
  },
  {
    num: 14,
    key: "franchises",
    icon: Globe,
    upstream: false,
  },
  {
    num: 15,
    key: "investments",
    icon: DollarSign,
    upstream: false,
  },
];

function Scope3CategoriesPageContent() {
  const t = useTranslations("esgAdvanced.scope3Page");
  const [filter, setFilter] = useState<"all" | "upstream" | "downstream">(
    "all",
  );

  const filtered = SCOPE3_CATEGORIES.filter((c) =>
    filter === "all" ? true : filter === "upstream" ? c.upstream : !c.upstream,
  );

  const upstreamCount = SCOPE3_CATEGORIES.filter((c) => c.upstream).length;
  const downstreamCount = SCOPE3_CATEGORIES.filter((c) => !c.upstream).length;

  return (
    <div className="space-y-6">
      <ModuleTabNav />
      <div className="flex items-center gap-4">
        <Link href="/esg/emissions" aria-label={t("back")}>
          <ArrowLeft size={18} className="text-gray-500 hover:text-gray-700" />
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            {t("title", { count: SCOPE3_CATEGORIES.length })}
          </h1>
          <p className="text-sm text-gray-500 mt-1">{t("subtitle")}</p>
        </div>
      </div>

      {/* Filter */}
      <div className="flex items-center gap-2">
        {[
          {
            key: "all" as const,
            label: t("filter.all", { count: SCOPE3_CATEGORIES.length }),
          },
          {
            key: "upstream" as const,
            label: t("filter.upstream", { count: upstreamCount }),
          },
          {
            key: "downstream" as const,
            label: t("filter.downstream", { count: downstreamCount }),
          },
        ].map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
              filter === f.key
                ? "bg-blue-600 text-white"
                : "bg-gray-100 text-gray-600 hover:bg-gray-200"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Category Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((cat) => {
          const Icon = cat.icon;
          return (
            <Card
              key={cat.num}
              className="hover:border-blue-300 transition-colors cursor-pointer"
            >
              <CardContent className="p-4">
                <div className="flex items-start gap-3">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-lg shrink-0 ${
                      cat.upstream
                        ? "bg-blue-100 text-blue-700"
                        : "bg-orange-100 text-orange-700"
                    }`}
                  >
                    <Icon size={20} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <Badge
                        variant="outline"
                        className="text-[10px] font-mono"
                      >
                        {t("categoryNumber", { num: cat.num })}
                      </Badge>
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${
                          cat.upstream
                            ? "bg-blue-50 text-blue-900 border-blue-200"
                            : "bg-orange-50 text-orange-900 border-orange-200"
                        }`}
                      >
                        {cat.upstream
                          ? t("direction.upstream")
                          : t("direction.downstream")}
                      </Badge>
                    </div>
                    <p className="text-sm font-medium text-gray-900 mt-1">
                      {t.has(`categories.${cat.key}.name`)
                        ? t(`categories.${cat.key}.name`)
                        : cat.key}
                    </p>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {t.has(`categories.${cat.key}.ghgName`)
                        ? t(`categories.${cat.key}.ghgName`)
                        : cat.key}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

// [OP-529] Nothing below the gate fetches while the module is off.
export default function Scope3CategoriesPage() {
  return (
    <ModuleGate moduleKey="esg">
      <Scope3CategoriesPageContent />
    </ModuleGate>
  );
}
