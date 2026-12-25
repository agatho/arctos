"use client";

// [OP-474] One small create/edit dialog for the financial-reporting, report
// content and attestation pages. Fields are described as data; values travel
// as strings and the page converts them into its request body. The submit
// handler returns an error text (shown in the dialog) or null on success.

import { useCallback, useId, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";

export interface FormFieldSpec {
  name: string;
  label: string;
  type: "text" | "textarea" | "number" | "date" | "select" | "multiselect";
  options?: ReadonlyArray<{ value: string; label: string }>;
  required?: boolean;
  placeholder?: string;
  hint?: string;
  /** Shown only when this returns true for the current values. */
  visible?: (values: Record<string, string>) => boolean;
}

interface RecordFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  fields: readonly FormFieldSpec[];
  initial?: Record<string, string>;
  submitLabel: string;
  cancelLabel: string;
  onSubmit: (values: Record<string, string>) => Promise<string | null>;
}

export function RecordFormDialog(props: RecordFormDialogProps) {
  // The form mounts with the dialog, so every opening starts from `initial`.
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {props.open ? <RecordForm {...props} /> : null}
    </Dialog>
  );
}

function RecordForm({
  onOpenChange,
  title,
  description,
  fields,
  initial,
  submitLabel,
  cancelLabel,
  onSubmit,
}: RecordFormDialogProps) {
  const tCommon = useTranslations("common");
  const baseId = useId();
  const [values, setValues] = useState<Record<string, string>>(initial ?? {});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const set = (name: string, value: string) =>
    setValues((v) => ({ ...v, [name]: value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const problem = await onSubmit(values);
      if (problem) setError(problem);
      else onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DialogContent className="max-h-[90vh] overflow-y-auto">
      <form onSubmit={submit}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? (
            <DialogDescription>{description}</DialogDescription>
          ) : null}
        </DialogHeader>
        <div className="space-y-4 py-4">
          {fields
            .filter((f) => !f.visible || f.visible(values))
            .map((f) => {
              const id = `${baseId}-${f.name}`;
              const value = values[f.name] ?? "";
              return (
                <div key={f.name} className="space-y-1">
                  <label htmlFor={id} className="text-sm font-medium">
                    {f.label}
                    {f.required ? " *" : ""}
                  </label>
                  {f.type === "textarea" ? (
                    <Textarea
                      id={id}
                      value={value}
                      required={f.required}
                      placeholder={f.placeholder}
                      rows={6}
                      onChange={(e) => set(f.name, e.target.value)}
                    />
                  ) : f.type === "select" ? (
                    <select
                      id={id}
                      value={value}
                      required={f.required}
                      onChange={(e) => set(f.name, e.target.value)}
                      className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                    >
                      <option value="">{tCommon("notSelected")}</option>
                      {(f.options ?? []).map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : f.type === "multiselect" ? (
                    <select
                      id={id}
                      multiple
                      value={value ? value.split(",") : []}
                      onChange={(e) =>
                        set(
                          f.name,
                          Array.from(e.target.selectedOptions)
                            .map((o) => o.value)
                            .join(","),
                        )
                      }
                      className="h-32 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                    >
                      {(f.options ?? []).map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      id={id}
                      type={f.type}
                      value={value}
                      required={f.required}
                      placeholder={f.placeholder}
                      step={f.type === "number" ? "any" : undefined}
                      onChange={(e) => set(f.name, e.target.value)}
                    />
                  )}
                  {f.hint ? (
                    <p className="text-xs text-muted-foreground">{f.hint}</p>
                  ) : null}
                </div>
              );
            })}
          {error ? (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            {cancelLabel}
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {submitLabel}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

/**
 * [OP-506] Sends a JSON write; resolves to the failure (an `ApiRequestError`
 * carrying the problem codes, or the network error) or null on success.
 */
async function sendJsonRequest(
  url: string,
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  body: unknown,
): Promise<unknown> {
  try {
    const res = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return res.ok ? null : await apiErrorFromResponse(res);
  } catch (err) {
    return err;
  }
}

/**
 * `sendJson(url, method, body, fallback)`: a JSON write that resolves to the
 * error message in the reader's language, or null on success. [OP-506] The
 * route's own text (`detail`, `error`, zod field messages, problem lists)
 * is never shown; the message comes from the problem codes or `fallback`.
 */
export function useSendJson() {
  const apiErrorMessage = useApiErrorMessage();
  return useCallback(
    async (
      url: string,
      method: "POST" | "PUT" | "PATCH" | "DELETE",
      body: unknown,
      fallback: string,
    ): Promise<string | null> => {
      const failure = await sendJsonRequest(url, method, body);
      return failure ? apiErrorMessage(failure, fallback) : null;
    },
    [apiErrorMessage],
  );
}
