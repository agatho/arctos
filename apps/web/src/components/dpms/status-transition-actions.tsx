"use client";

// [OP-516] One button per allowed next status, each posting the target
// status to the endpoint. The DPMS transition routes
// (breaches/:id/transition, dpia/:id/transition) answer a refused gate with
// 422 and a list of blocker codes; the codes are shown translated, never the
// route's own (mixed-language) message text. Any other failure is said by
// `useApiErrorMessage()`.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";

export interface TransitionAction {
  target: string;
  label: string;
  variant?: "default" | "outline" | "destructive";
  /**
   * [OP-523] The move needs a written reason (e.g. closing a breach from
   * the assessment, Art. 33(5) GDPR). The button then asks for it first and
   * posts it as `body[field]`. The texts come from the page.
   */
  reasonPrompt?: {
    field: string;
    label: string;
    confirm: string;
    cancel: string;
  };
}

interface BlockerBody {
  blockers?: Array<{ code?: unknown; severity?: unknown; params?: unknown }>;
}

/** A refused gate: its code and the values its text interpolates. */
interface RefusedGate {
  code: string;
  params?: Record<string, string | number>;
}

function gateParams(
  value: unknown,
): Record<string, string | number> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === "string" || typeof v === "number") out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** The error-level blockers of a refused transition, if any. */
async function refusedGates(res: Response): Promise<RefusedGate[]> {
  try {
    const body = (await res.clone().json()) as BlockerBody;
    if (!Array.isArray(body.blockers)) return [];
    return body.blockers
      .filter((b) => b.severity === undefined || b.severity === "error")
      .filter(
        (b): b is typeof b & { code: string } =>
          typeof b.code === "string" && b.code !== "",
      )
      .map((b) => ({ code: b.code, params: gateParams(b.params) }));
  } catch {
    return [];
  }
}

export function StatusTransitionActions({
  endpoint,
  actions,
  onDone,
}: {
  endpoint: string;
  actions: TransitionAction[];
  onDone: () => void | Promise<void>;
}) {
  const t = useTranslations("dpms.transitions");
  const apiErrorMessage = useApiErrorMessage();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [blockers, setBlockers] = useState<RefusedGate[]>([]);
  const [asking, setAsking] = useState<TransitionAction | null>(null);
  const [reasonText, setReasonText] = useState("");

  if (actions.length === 0) return null;

  const blockerText = ({ code, params }: RefusedGate) =>
    typeof t.has === "function" && t.has(`blockers.${code}`)
      ? params
        ? t(`blockers.${code}`, params)
        : t(`blockers.${code}`)
      : t("blockers.unknown");

  const run = async (target: string, extra: Record<string, string> = {}) => {
    setBusy(target);
    setError(null);
    setBlockers([]);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetStatus: target, ...extra }),
      });
      if (!res.ok) {
        const gates = await refusedGates(res);
        if (gates.length > 0) {
          setError(t("blocked"));
          setBlockers(gates);
        } else {
          setError(
            apiErrorMessage(await apiErrorFromResponse(res), t("failed")),
          );
        }
        return;
      }
      setAsking(null);
      setReasonText("");
      await onDone();
    } finally {
      setBusy(null);
    }
  };

  const start = (a: TransitionAction) => {
    if (a.reasonPrompt) {
      setAsking(a);
      setReasonText("");
      setError(null);
      setBlockers([]);
      return;
    }
    void run(a.target);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {actions.map((a) => (
          <Button
            key={a.target}
            size="sm"
            variant={a.variant ?? "outline"}
            disabled={busy !== null}
            onClick={() => start(a)}
          >
            {busy === a.target && (
              <Loader2 size={14} className="mr-1 animate-spin" />
            )}
            {a.label}
          </Button>
        ))}
      </div>
      {asking?.reasonPrompt && (
        <div className="space-y-2 rounded-md border border-gray-200 p-3">
          <label className="block text-sm font-medium text-gray-700">
            {asking.reasonPrompt.label}
            <Textarea
              className="mt-1"
              rows={3}
              value={reasonText}
              onChange={(e) => setReasonText(e.target.value)}
            />
          </label>
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={busy !== null || reasonText.trim() === ""}
              onClick={() =>
                asking.reasonPrompt &&
                void run(asking.target, {
                  [asking.reasonPrompt.field]: reasonText.trim(),
                })
              }
            >
              {busy === asking.target && (
                <Loader2 size={14} className="mr-1 animate-spin" />
              )}
              {asking.reasonPrompt.confirm}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy !== null}
              onClick={() => setAsking(null)}
            >
              {asking.reasonPrompt.cancel}
            </Button>
          </div>
        </div>
      )}
      {error && (
        <div role="alert" className="text-sm text-red-700">
          <p>{error}</p>
          {blockers.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {blockers.map((gate) => (
                <li key={gate.code}>{blockerText(gate)}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
