"use client";

// [OP-520] A credential the server returns exactly once (an API key secret,
// a developer app's client secret). Shown with a copy button and the note
// that it cannot be shown again. The value lives only in the caller's state
// and is never logged.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy } from "lucide-react";

import { Button } from "@/components/ui/button";

export function SecretReveal({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  const t = useTranslations("developerPortal");
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setCopyFailed(false);
    } catch {
      setCopyFailed(true);
    }
  };

  return (
    <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-4">
      <p className="text-sm font-medium text-amber-900">{label}</p>
      <div className="flex items-center gap-2">
        <code
          data-testid="secret-value"
          className="flex-1 break-all rounded border bg-white px-3 py-2 font-mono text-xs"
        >
          {value}
        </code>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={t("secret.copy")}
          onClick={() => void copy()}
        >
          {copied ? (
            <Check className="h-3.5 w-3.5" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </Button>
      </div>
      {copied && (
        <p className="text-xs text-green-700" role="status">
          {t("secret.copied")}
        </p>
      )}
      {copyFailed && (
        <p className="text-xs text-red-700" role="alert">
          {t("secret.copyFailed")}
        </p>
      )}
      <p className="text-xs text-amber-800">{t("secret.onceWarning")}</p>
    </div>
  );
}
