"use client";

// [OP-487] "My attestations": the caller's attestation requests — training
// records, rights recertifications, access reviews — with the statement to
// confirm and the controls it concerns. Open requests are confirmed or
// declined with a reason; a decline goes to the campaign owner as a task.
// Policies are acknowledged under "My policies".

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { CheckCircle, ClipboardCheck, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { ModuleGate } from "@/components/module/module-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ErrorRetry } from "@/components/ui/error-retry";
import {
  RecordFormDialog,
  useSendJson,
} from "@/components/reporting/record-form-dialog";
import { fetchJson } from "@/lib/api-client";
import { useDateFormat } from "@/lib/format-date";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";

interface AttestationRequest {
  id: string;
  campaignName: string;
  campaignType: string;
  campaignStatus: string;
  description: string | null;
  dueDate: string;
  controls: Array<{ id: string; title: string }>;
  response: "pending" | "acknowledged" | "declined" | "expired";
  comment: string | null;
  attestedAt: string | null;
}

const KEY = ["policies", "attestation", "my-responses"];

export default function MyAttestationsPage() {
  return (
    <ModuleGate moduleKey="dms">
      <ModuleTabNav />
      <MyAttestations />
    </ModuleGate>
  );
}

function MyAttestations() {
  const t = useTranslations("policies.myAttestations");
  const sendJson = useSendJson();
  const tp = useTranslations("auditAdvanced.policyAttestationPage");
  const ta = useTranslations("actions");
  const { formatDate } = useDateFormat();
  const queryClient = useQueryClient();
  const [declining, setDeclining] = useState<AttestationRequest | null>(null);

  const {
    data: requests = [],
    isPending,
    isError,
    refetch,
  } = useQuery<AttestationRequest[]>({
    queryKey: KEY,
    queryFn: async () =>
      (
        await fetchJson<{ data: AttestationRequest[] }>(
          "/api/v1/policies/attestation/my-responses",
        )
      ).data,
  });

  const open = requests.filter(
    (r) => r.response === "pending" && r.campaignStatus === "active",
  );
  const answered = requests.filter((r) => !open.includes(r));

  const answer = async (
    r: AttestationRequest,
    response: "acknowledged" | "declined",
    comment?: string,
  ) => {
    const problem = await sendJson(
      `/api/v1/policies/attestation/my-responses/${r.id}`,
      "POST",
      { response, ...(comment ? { comment } : {}) },
      t("error"),
    );
    await queryClient.invalidateQueries({ queryKey: KEY });
    if (!problem) {
      toast.success(
        response === "acknowledged" ? t("confirmed") : t("declined"),
      );
    }
    return problem;
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
        <p className="text-muted-foreground">{t("description")}</p>
      </div>

      {isError ? (
        <ErrorRetry onRetry={() => void refetch()} />
      ) : isPending ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-5 w-5 text-blue-600" />
              <h2 className="text-lg font-semibold">{t("open")}</h2>
              <Badge className="bg-blue-100 text-blue-800">{open.length}</Badge>
            </div>
            {open.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noneOpen")}</p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {open.map((r) => (
                  <Card key={r.id} className="h-full">
                    <CardHeader className="pb-2">
                      <div className="flex items-start justify-between gap-2">
                        <CardTitle className="text-base">
                          {r.campaignName}
                        </CardTitle>
                        <Badge variant="outline">
                          {tp(`type.${r.campaignType}`)}
                        </Badge>
                      </div>
                      <CardDescription>
                        {t("dueBy", { date: formatDate(r.dueDate) })}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {r.description && (
                        <p className="text-sm whitespace-pre-line">
                          {r.description}
                        </p>
                      )}
                      {r.controls.length > 0 && (
                        <p className="text-xs text-muted-foreground">
                          {t("controls")}:{" "}
                          {r.controls.map((c) => c.title).join(", ")}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          onClick={async () => {
                            const problem = await answer(r, "acknowledged");
                            if (problem) toast.error(problem);
                          }}
                        >
                          {t("confirm")}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setDeclining(r)}
                        >
                          {t("decline")}
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>

          {answered.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <CheckCircle className="h-5 w-5 text-green-600" />
                <h2 className="text-lg font-semibold">{t("answered")}</h2>
              </div>
              <div className="divide-y rounded-md border">
                {answered.map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm"
                  >
                    <span>{r.campaignName}</span>
                    <span className="flex items-center gap-2 text-muted-foreground">
                      <Badge variant="outline">
                        {tp(`response.${r.response}`)}
                      </Badge>
                      {r.attestedAt ? formatDate(r.attestedAt) : ""}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      <RecordFormDialog
        open={declining !== null}
        onOpenChange={(o) => !o && setDeclining(null)}
        title={t("decline")}
        fields={[
          {
            name: "comment",
            label: t("declineReason"),
            type: "textarea",
            required: true,
            hint: t("declineHint"),
          },
        ]}
        submitLabel={t("decline")}
        cancelLabel={ta("cancel")}
        onSubmit={async (v) =>
          declining ? answer(declining, "declined", v.comment) : null
        }
      />
    </div>
  );
}
