"use client";

// [OP-495] Add ICS evidence: upload a file (multipart POST /api/v1/evidence,
// stored through the FileStorage abstraction) or record a reference to
// evidence kept elsewhere (JSON POST). The object it belongs to is either
// fixed by the caller (control detail, finding detail, …) or chosen here:
// a control, a test of a control, or a finding.

import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { usePickerOptions } from "@/hooks/use-picker-options";
import { useDateFormat } from "@/lib/format-date";
import {
  EVIDENCE_ENTITY_TYPES,
  EVIDENCE_MAX_FILE_SIZE,
  type EvidenceEntityType,
} from "@grc/shared";
import { useEvidenceLabels } from "./evidence-labels";

const SELECT_CLASS =
  "mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm";

interface ControlTestOption {
  id: string;
  testType: string;
  testDate?: string | null;
  status?: string | null;
}

interface EvidenceUploadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Attach to this object; the chooser is hidden. */
  entity?: { type: EvidenceEntityType; id: string };
  /** Called with the id of the new evidence. */
  onCreated?: (id: string) => void;
}

type ErrorKey =
  | "generic"
  | "missingFields"
  | "tooLarge"
  | "typeNotAllowed"
  | "contentMismatch"
  | "malware"
  | "scanUnavailable"
  | "entityNotFound"
  | "storage"
  | "forbidden";

/** Map a failed response to a translated message. */
function evidenceUploadErrorKey(
  status: number,
  code: string | undefined,
): ErrorKey {
  if (status === 403) return "forbidden";
  if (status === 413 || code === "file_too_large") return "tooLarge";
  if (code === "content_type_mismatch") return "contentMismatch";
  if (status === 415) return "typeNotAllowed";
  if (code === "malware_detected") return "malware";
  if (code === "entity_not_found") return "entityNotFound";
  if (status === 503) return "scanUnavailable";
  if (status === 502) return "storage";
  return "generic";
}

/** POST the evidence; resolves to its id or throws the error key. */
async function submitEvidence(body: FormData | object): Promise<string> {
  const res = await fetch(
    "/api/v1/evidence",
    body instanceof FormData
      ? { method: "POST", body }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const json = (await res.json().catch(() => ({}))) as {
    data?: { id?: string };
    code?: string;
  };
  if (!res.ok || !json.data?.id) {
    throw new EvidenceUploadError(
      evidenceUploadErrorKey(res.status, json.code),
    );
  }
  return json.data.id;
}

class EvidenceUploadError extends Error {
  readonly key: ErrorKey;
  constructor(key: ErrorKey) {
    super(key);
    this.key = key;
  }
}

/** Upload one file for a fixed object (used outside this dialog). */
export async function uploadEvidenceFile(
  entity: { type: EvidenceEntityType; id: string },
  file: File,
  category = "document",
): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  form.append("entityType", entity.type);
  form.append("entityId", entity.id);
  form.append("category", category);
  return submitEvidence(form);
}

/** Refresh every evidence list on the page after a change. */
export async function invalidateEvidenceQueries(
  queryClient: ReturnType<typeof useQueryClient>,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["evidence"] }),
    queryClient.invalidateQueries({ queryKey: ["controls", "evidence"] }),
  ]);
}

export function EvidenceUploadDialog({
  open,
  onOpenChange,
  entity,
  onCreated,
}: EvidenceUploadDialogProps) {
  const t = useTranslations("controls.evidence");
  const { entityTypeLabel, categoryLabel, categories } = useEvidenceLabels();
  const tc = useTranslations("controls");
  const { formatDate } = useDateFormat();
  const id = useId();
  const queryClient = useQueryClient();

  const [mode, setMode] = useState<"file" | "reference">("file");
  const [entityType, setEntityType] = useState<EvidenceEntityType>("control");
  const [controlId, setControlId] = useState("");
  const [testId, setTestId] = useState("");
  const [findingId, setFindingId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [reference, setReference] = useState("");
  const [category, setCategory] = useState<string>("document");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<ErrorKey | null>(null);
  const [busy, setBusy] = useState(false);

  const choosing = !entity && open;
  const controls = usePickerOptions(
    "controls",
    choosing && entityType !== "finding",
  );
  const findings = usePickerOptions(
    "findings",
    choosing && entityType === "finding",
  );
  const tests = useQuery<ControlTestOption[]>({
    queryKey: ["evidence", "control-tests", controlId],
    enabled: choosing && entityType === "control_test" && controlId !== "",
    queryFn: async () => {
      const res = await fetch(`/api/v1/controls/${controlId}/tests`);
      if (!res.ok) return [];
      const json = (await res.json()) as { data?: ControlTestOption[] };
      return json.data ?? [];
    },
  });

  function reset() {
    setMode("file");
    setEntityType("control");
    setControlId("");
    setTestId("");
    setFindingId("");
    setFile(null);
    setName("");
    setReference("");
    setCategory("document");
    setDescription("");
    setError(null);
  }

  function close() {
    reset();
    onOpenChange(false);
  }

  function target(): { type: EvidenceEntityType; id: string } | null {
    if (entity) return entity;
    const targetId =
      entityType === "control"
        ? controlId
        : entityType === "control_test"
          ? testId
          : findingId;
    return targetId ? { type: entityType, id: targetId } : null;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const to = target();
    if (
      !to ||
      (mode === "file" && !file) ||
      (mode === "reference" && (!name.trim() || !reference.trim()))
    ) {
      setError("missingFields");
      return;
    }
    if (mode === "file" && file && file.size > EVIDENCE_MAX_FILE_SIZE) {
      setError("tooLarge");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let createdId: string;
      if (mode === "file" && file) {
        const form = new FormData();
        form.append("file", file);
        form.append("entityType", to.type);
        form.append("entityId", to.id);
        form.append("category", category);
        if (description.trim()) form.append("description", description.trim());
        createdId = await submitEvidence(form);
      } else {
        createdId = await submitEvidence({
          entityType: to.type,
          entityId: to.id,
          category,
          fileName: name.trim(),
          filePath: reference.trim(),
          ...(description.trim() ? { description: description.trim() } : {}),
        });
      }
      await invalidateEvidenceQueries(queryClient);
      onCreated?.(createdId);
      close();
    } catch (err) {
      setError(err instanceof EvidenceUploadError ? err.key : "generic");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("dialog.title")}</DialogTitle>
          <DialogDescription>{t("dialog.description")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4 text-sm">
          <fieldset>
            <legend className="font-medium">{t("dialog.modeLabel")}</legend>
            <div className="mt-1 flex flex-wrap gap-4">
              {(["file", "reference"] as const).map((m) => (
                <label key={m} className="inline-flex items-center gap-2">
                  <input
                    type="radio"
                    name={`${id}-mode`}
                    value={m}
                    checked={mode === m}
                    onChange={() => setMode(m)}
                  />
                  {m === "file"
                    ? t("dialog.modeFile")
                    : t("dialog.modeReference")}
                </label>
              ))}
            </div>
          </fieldset>

          {!entity && (
            <div className="space-y-3">
              <div>
                <label htmlFor={`${id}-type`} className="font-medium">
                  {t("dialog.entityType")}
                </label>
                <select
                  id={`${id}-type`}
                  className={SELECT_CLASS}
                  value={entityType}
                  onChange={(e) => {
                    setEntityType(e.target.value as EvidenceEntityType);
                    setTestId("");
                  }}
                >
                  {EVIDENCE_ENTITY_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {entityTypeLabel(type)}
                    </option>
                  ))}
                </select>
              </div>

              {entityType !== "finding" && (
                <div>
                  <label htmlFor={`${id}-control`} className="font-medium">
                    {t("dialog.control")}
                  </label>
                  <select
                    id={`${id}-control`}
                    className={SELECT_CLASS}
                    value={controlId}
                    onChange={(e) => {
                      setControlId(e.target.value);
                      setTestId("");
                    }}
                  >
                    <option value="">{t("dialog.choose")}</option>
                    {(controls.data ?? []).map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {entityType === "control_test" && controlId !== "" && (
                <div>
                  <label htmlFor={`${id}-test`} className="font-medium">
                    {t("dialog.controlTest")}
                  </label>
                  {tests.data && tests.data.length === 0 ? (
                    <p className="mt-1 text-gray-500">{t("dialog.noTests")}</p>
                  ) : (
                    <select
                      id={`${id}-test`}
                      className={SELECT_CLASS}
                      value={testId}
                      onChange={(e) => setTestId(e.target.value)}
                    >
                      <option value="">{t("dialog.choose")}</option>
                      {(tests.data ?? []).map((test) => (
                        <option key={test.id} value={test.id}>
                          {test.testDate
                            ? `${formatDate(test.testDate)} · ${tc(`tests.type.${test.testType}`)}`
                            : tc(`tests.type.${test.testType}`)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {entityType === "finding" && (
                <div>
                  <label htmlFor={`${id}-finding`} className="font-medium">
                    {t("dialog.finding")}
                  </label>
                  <select
                    id={`${id}-finding`}
                    className={SELECT_CLASS}
                    value={findingId}
                    onChange={(e) => setFindingId(e.target.value)}
                  >
                    <option value="">{t("dialog.choose")}</option>
                    {(findings.data ?? []).map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {mode === "file" ? (
            <div>
              <label htmlFor={`${id}-file`} className="font-medium">
                {t("dialog.file")}
              </label>
              <input
                id={`${id}-file`}
                type="file"
                className="mt-1 block w-full text-sm"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              <p className="mt-1 text-xs text-gray-500">
                {t("dialog.fileHint")}
              </p>
            </div>
          ) : (
            <>
              <div>
                <label htmlFor={`${id}-name`} className="font-medium">
                  {t("dialog.name")}
                </label>
                <Input
                  id={`${id}-name`}
                  value={name}
                  maxLength={500}
                  placeholder={t("dialog.namePlaceholder")}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor={`${id}-reference`} className="font-medium">
                  {t("dialog.reference")}
                </label>
                <Input
                  id={`${id}-reference`}
                  value={reference}
                  maxLength={1000}
                  placeholder={t("dialog.referencePlaceholder")}
                  onChange={(e) => setReference(e.target.value)}
                />
              </div>
            </>
          )}

          <div>
            <label htmlFor={`${id}-category`} className="font-medium">
              {t("dialog.category")}
            </label>
            <select
              id={`${id}-category`}
              className={SELECT_CLASS}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {categoryLabel(c)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor={`${id}-description`} className="font-medium">
              {t("dialog.descriptionLabel")}
            </label>
            <Textarea
              id={`${id}-description`}
              rows={3}
              maxLength={5000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          {error && (
            <p role="alert" className="text-red-600">
              {t(`dialog.errors.${error}`)}
            </p>
          )}

          <div className="flex justify-end gap-2 border-t pt-3">
            <Button type="button" variant="outline" onClick={close}>
              {t("dialog.cancel")}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 size={14} className="animate-spin" />}
              {busy ? t("dialog.submitting") : t("dialog.submit")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
