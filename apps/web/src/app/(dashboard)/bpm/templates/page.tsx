"use client";

// [OP-387] Was a placeholder: one card showing "--" after a fake 100 ms
// spinner, while the library table was empty and the adopt route did not
// exist. The page lists the published templates with their typical KPIs,
// risks and controls and adopts one: the server creates a draft process
// with the template's BPMN model, and the page links to it.

import { useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface Template {
  id: string;
  domain: string;
  name: Record<string, string>;
  description: Record<string, string> | null;
  typicalKpis: string[] | null;
  typicalRisks: string[] | null;
  typicalControls: string[] | null;
  complexity: string;
}

export default function Page() {
  return (
    <ModuleGate moduleKey="bpm">
      <ModuleTabNav />
      <PageInner />
    </ModuleGate>
  );
}

function PageInner() {
  const t = useTranslations("bpmAdvanced");
  const locale = useLocale() === "en" ? "en" : "de";
  const [busy, setBusy] = useState<string | null>(null);
  const [adopted, setAdopted] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);

  const list = useQuery<Template[]>({
    queryKey: ["bpm", "templates"],
    queryFn: async () => {
      const res = await fetch("/api/v1/bpm/templates");
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()).data ?? []) as Template[];
    },
  });

  const text = (v: Record<string, string> | null) =>
    v ? (v[locale] ?? v.de ?? v.en ?? "") : "";

  async function adopt(tpl: Template) {
    setBusy(tpl.id);
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/bpm/templates/${tpl.id}/adopt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale }),
      });
      if (!res.ok) {
        setMessage(t("templates.adoptFailed"));
        return;
      }
      const { data } = await res.json();
      setAdopted((a) => ({ ...a, [tpl.id]: data.id }));
    } finally {
      setBusy(null);
    }
  }

  if (list.isPending) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const rows = list.data ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("templates.title")}</h1>
        <p className="mt-1 text-sm text-gray-500">{t("templates.subtitle")}</p>
      </div>
      {list.isError && (
        <p role="alert" className="text-sm text-red-700">
          {t("templates.loadFailed")}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm text-red-700">
          {message}
        </p>
      )}
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("templates.empty")}</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {rows.map((tpl) => (
            <Card key={tpl.id}>
              <CardHeader className="space-y-1">
                <CardTitle className="text-base">{text(tpl.name)}</CardTitle>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="outline">
                    {t(`templates.domain.${tpl.domain}`)}
                  </Badge>
                  <Badge variant="outline">
                    {t(`templates.complexity.${tpl.complexity}`)}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="text-muted-foreground">{text(tpl.description)}</p>
                {(
                  [
                    ["typicalKpis", tpl.typicalKpis],
                    ["suggestedRisks", tpl.typicalRisks],
                    ["suggestedControls", tpl.typicalControls],
                  ] as const
                ).map(([label, items]) =>
                  items && items.length > 0 ? (
                    <div key={label}>
                      <div className="text-xs font-semibold">
                        {t(`templates.${label}`)}
                      </div>
                      <ul className="list-disc pl-5 text-xs">
                        {items.map((i) => (
                          <li key={i}>{i}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null,
                )}
                {adopted[tpl.id] ? (
                  <Link
                    href={`/processes/${adopted[tpl.id]}`}
                    className="text-sm underline underline-offset-2"
                  >
                    {t("templates.openProcess")}
                  </Link>
                ) : (
                  <Button
                    size="sm"
                    disabled={busy !== null}
                    onClick={() => adopt(tpl)}
                  >
                    {t("templates.adopt")}
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
