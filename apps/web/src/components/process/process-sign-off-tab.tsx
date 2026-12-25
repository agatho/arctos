"use client";
// [OP-423] Texts were hard-coded (the default locale is English); they come from `bpmAdvanced.processSignOffTab` now.

import { useCallback, useState, useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useSession } from "next-auth/react";
import { useDateFormat } from "@/lib/format-date";
import { toast } from "sonner";
import { Loader2, ShieldCheck, ShieldX, FileSignature } from "lucide-react";

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";

interface SignOff {
  id: string;
  signerRole: string;
  signoffType: string;
  signedAt: string;
  comments: string | null;
  chainHash: string;
  payloadHash: string;
  previousChainHash: string | null;
}

const SIGNER_ROLES: readonly string[] = [
  "process_owner",
  "quality_manager",
  "compliance_officer",
  "risk_manager",
  "ciso",
  "dpo",
  "auditor",
  "admin",
];

const SIGNOFF_TYPES: readonly string[] = [
  "review",
  "approval",
  "publish",
  "retire",
];

export function ProcessSignOffTab({
  processId,
  processOwnerId,
}: {
  processId: string;
  processOwnerId?: string | null;
}) {
  const t = useTranslations("bpmAdvanced.processSignOffTab");
  const apiErrorMessage = useApiErrorMessage();
  const { formatDateTime } = useDateFormat();
  const roleLabel = (v: string) =>
    SIGNER_ROLES.includes(v) ? t(`roles.${v}`) : v;
  const typeLabel = (v: string) =>
    SIGNOFF_TYPES.includes(v) ? t(`types.${v}`) : v;
  // [ARCTOS-FULL-2026-08-31 / WP12 · S14-09] One id root per component
  // instance, so every <label htmlFor> below points at its own control
  // even when this component is rendered more than once on a page.
  const a11yId = useId();

  const [open, setOpen] = useState(false);
  // [OP-513] The sign-off is given in a role the user holds in the current
  // organisation; the API refuses any other.
  const { data: auth } = useSession();
  const currentOrgId =
    auth?.user?.currentOrgId ?? auth?.user?.roles?.[0]?.orgId;
  // The owner of this process may sign as "process_owner" without holding
  // the organisation-wide role (same rule as the API).
  const isThisProcessOwner =
    !!processOwnerId && processOwnerId === auth?.user?.id;
  const heldRoles = SIGNER_ROLES.filter(
    (r) =>
      (r === "process_owner" && isThisProcessOwner) ||
      auth?.user?.roles?.some((x) => x.orgId === currentOrgId && x.role === r),
  );
  const [chosenRole, setSignerRole] = useState<string | null>(null);
  const signerRole =
    chosenRole && heldRoles.includes(chosenRole)
      ? chosenRole
      : (heldRoles[0] ?? "");
  const [signoffType, setSignoffType] = useState("approval");
  const [comments, setComments] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // [OP-245 · Gestalt A] Fetch on mount via `@tanstack/react-query` instead
  // of an effect plus mirrored loading/data state (pattern from wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response leaves both parts at
  // their previous defaults (empty list, chain valid).
  const {
    data,
    isPending: loading,
    refetch,
  } = useQuery<{
    rows: SignOff[];
    chainValid: boolean;
  }>({
    queryKey: ["processes", processId, "sign-off"],
    queryFn: async () => {
      const resp = await fetch(`/api/v1/processes/${processId}/sign-off`);
      if (!resp.ok) return { rows: [], chainValid: true };
      const j = await resp.json();
      return {
        rows: (j.data?.signOffs ?? []) as SignOff[],
        chainValid: (j.data?.chainValid ?? true) as boolean,
      };
    },
  });
  const rows = data?.rows ?? [];
  const chainValid = data?.chainValid ?? true;

  const reload = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const submit = useCallback(async () => {
    setSubmitting(true);
    try {
      const resp = await fetch(`/api/v1/processes/${processId}/sign-off`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          signerRole,
          signoffType,
          comments: comments || null,
        }),
      });
      if (resp.ok) {
        toast.success(t("recorded"));
        setOpen(false);
        setComments("");
        reload();
      } else {
        toast.error(
          apiErrorMessage(await apiErrorFromResponse(resp), t("failed")),
        );
      }
    } finally {
      setSubmitting(false);
    }
  }, [
    processId,
    signerRole,
    signoffType,
    comments,
    reload,
    t,
    apiErrorMessage,
  ]);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <FileSignature className="h-5 w-5" />
            {t("title")}
          </CardTitle>
          <CardDescription className="flex items-center gap-2">
            {chainValid ? (
              <>
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                {t("chainIntact", { count: rows.length })}
              </>
            ) : (
              <>
                <ShieldX className="h-4 w-4 text-red-600" />
                <span className="text-red-600">{t("chainBroken")}</span>
              </>
            )}
          </CardDescription>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm">{t("signOff")}</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("dialogTitle")}</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div>
                <label
                  htmlFor={`${a11yId}-as-role`}
                  className="text-sm font-medium"
                >
                  {t("asRole")}
                </label>
                <Select value={signerRole} onValueChange={setSignerRole}>
                  <SelectTrigger id={`${a11yId}-as-role`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {heldRoles.map((r) => (
                      <SelectItem key={r} value={r}>
                        {roleLabel(r)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label
                  htmlFor={`${a11yId}-sign-off-type`}
                  className="text-sm font-medium"
                >
                  {t("signOffType")}
                </label>
                <Select value={signoffType} onValueChange={setSignoffType}>
                  <SelectTrigger id={`${a11yId}-sign-off-type`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SIGNOFF_TYPES.map((v) => (
                      <SelectItem key={v} value={v}>
                        {typeLabel(v)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label
                  htmlFor={`${a11yId}-comments`}
                  className="text-sm font-medium"
                >
                  {t("comments")}
                </label>
                <Textarea
                  id={`${a11yId}-comments`}
                  value={comments}
                  onChange={(e) => setComments(e.target.value)}
                />
              </div>
            </div>
            <DialogFooter>
              <Button onClick={submit} disabled={submitting || !signerRole}>
                {submitting && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}
                {t("record")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardHeader>
      <CardContent>
        {loading ? (
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
        ) : rows.length === 0 ? (
          <p className="text-center text-sm text-muted-foreground">
            {t("empty")}
          </p>
        ) : (
          <ul className="divide-y">
            {rows.map((r) => (
              <li key={r.id} className="py-2">
                <div className="flex items-center justify-between">
                  <div>
                    <Badge variant="outline">{typeLabel(r.signoffType)}</Badge>{" "}
                    <span className="font-medium">
                      {roleLabel(r.signerRole)}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {formatDateTime(r.signedAt)}
                  </div>
                </div>
                {r.comments && <div className="mt-1 text-sm">{r.comments}</div>}
                <div className="mt-1 truncate font-mono text-[10px] text-muted-foreground">
                  {t("chainHash", { hash: r.chainHash.slice(0, 24) })}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
