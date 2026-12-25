"use client";

// [OP-399] Was a placeholder ("--" after a fake spinner). The whistleblowing
// officer hands each case to a handler of the organisation (officer or
// ombudsperson), with the number of open cases each handler already has.
// The ombudsperson additionally needs an assignment to reach the case
// (see /whistleblowing/ombudsperson).

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useWbRole } from "@/components/whistleblowing/use-wb-role";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";

interface CaseRow {
  id: string;
  caseNumber: string;
  status: string;
  priority: string;
  assignedToName: string | null;
}

interface Handler {
  userId: string;
  name: string;
  role: string;
  openCases: number;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()).data as T;
}

export default function Page() {
  return (
    <ModuleGate moduleKey="whistleblowing">
      <PageInner />
    </ModuleGate>
  );
}

function PageInner() {
  const t = useTranslations("whistleblowingAdvanced.routing");
  const apiErrorMessage = useApiErrorMessage();
  const { officer } = useWbRole();
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);

  const cases = useQuery<CaseRow[]>({
    queryKey: ["wb", "routing-cases"],
    enabled: officer,
    queryFn: () => getJson("/api/v1/whistleblowing/cases?limit=100"),
  });
  const handlers = useQuery<Handler[]>({
    queryKey: ["wb", "handlers"],
    enabled: officer,
    queryFn: () => getJson("/api/v1/whistleblowing/handlers"),
  });

  async function assign(caseId: string) {
    setMessage(null);
    const res = await fetch(`/api/v1/whistleblowing/cases/${caseId}/assign`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assignedTo: choice[caseId] }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setMessage(
        apiErrorMessage(apiErrorFromBody(res.status, json), t("failed")),
      );
      return;
    }
    await Promise.all([cases.refetch(), handlers.refetch()]);
  }

  if (!officer) {
    return (
      <div className="space-y-2">
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("officerOnly")}</p>
      </div>
    );
  }

  const open = (cases.data ?? []).filter(
    (c) => c.status !== "resolved" && c.status !== "closed",
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("workloadBalance")}</CardTitle>
        </CardHeader>
        <CardContent>
          {(handlers.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noHandlers")}</p>
          ) : (
            <div className="flex flex-wrap gap-3 text-sm">
              {(handlers.data ?? []).map((h) => (
                <span
                  key={`${h.userId}-${h.role}`}
                  className="rounded border px-2 py-1"
                >
                  {h.name} · {t(`roles.${h.role}`)} ·{" "}
                  {t("openCases", { count: h.openCases })}
                </span>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {message && (
        <p role="alert" className="text-sm text-red-700">
          {message}
        </p>
      )}

      <Card>
        <CardContent className="pt-6">
          {cases.isError ? (
            <p role="alert" className="text-sm text-red-700">
              {t("loadFailed")}
            </p>
          ) : cases.isPending ? (
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          ) : open.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("empty")}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">{t("case")}</th>
                  <th className="py-2 pr-4 font-medium">{t("priority")}</th>
                  <th className="py-2 pr-4 font-medium">{t("handler")}</th>
                  <th className="py-2 pr-4 font-medium">{t("routeTo")}</th>
                </tr>
              </thead>
              <tbody>
                {open.map((c) => (
                  <tr key={c.id} className="border-b last:border-0">
                    <td className="py-2 pr-4">{c.caseNumber}</td>
                    <td className="py-2 pr-4">
                      {t(`priorities.${c.priority}`)}
                    </td>
                    <td className="py-2 pr-4">
                      {c.assignedToName ?? t("unassigned")}
                    </td>
                    <td className="py-2 pr-4">
                      <div className="flex gap-2">
                        <select
                          className="rounded border px-2 py-1"
                          aria-label={t("routeTo")}
                          value={choice[c.id] ?? ""}
                          onChange={(e) =>
                            setChoice((s) => ({ ...s, [c.id]: e.target.value }))
                          }
                        >
                          <option value="">{t("choose")}</option>
                          {(handlers.data ?? []).map((h) => (
                            <option
                              key={`${h.userId}-${h.role}`}
                              value={h.userId}
                            >
                              {h.name} ({h.openCases})
                            </option>
                          ))}
                        </select>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!choice[c.id]}
                          onClick={() => assign(c.id)}
                        >
                          {t("assign")}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
