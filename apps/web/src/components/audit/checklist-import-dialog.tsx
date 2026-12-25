"use client";

// [OP-498] Import of audit checklist items from a framework catalog.
//
// The dialog lists the catalogs the organisation may import from (its active
// control catalogs and the platform audit templates), lets the auditor choose
// the whole catalog, sections, single requirements or — for CIS Controls — an
// implementation group, and the language the item texts are written in (the
// interface language by default). It posts one request to
// POST /api/v1/audit-mgmt/audits/[id]/checklists/import; entries the
// checklist already holds are skipped by the server and reported back.

import { useId, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import type {
  ChecklistImportLanguage,
  ImportChecklistFromCatalogInput,
} from "@grc/shared";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse, apiErrorFromBody } from "@/lib/api-client";
import { catalogName } from "@/lib/catalog-entry-text";

interface ImportableCatalog {
  id: string;
  name: string;
  nameDe?: string | null;
  source: string;
  version: string | null;
  kind: "active" | "template";
}

interface ImportableEntry {
  id: string;
  parentEntryId: string | null;
  code: string;
  title: string;
  level: number;
  isSection: boolean;
  implementationGroups: string[];
}

type ChecklistImportMode = "all" | "sections" | "entries" | "ig";

/** Server limit for sectionIds and entryIds (importChecklistFromCatalogSchema). */
export const MAX_IMPORT_SELECTION = 100;

interface ChecklistImportSelection {
  catalogId: string;
  language: ChecklistImportLanguage;
  mode: ChecklistImportMode;
  sectionIds: string[];
  entryIds: string[];
  implementationGroup: "ig1" | "ig2" | "ig3" | null;
}

type ChecklistImportPayloadResult =
  | { ok: true; payload: ImportChecklistFromCatalogInput }
  | {
      ok: false;
      reason: "noCatalog" | "emptySelection" | "tooMany" | "noGroup";
    };

/** Request body for the chosen selection — exactly one way of choosing. */
export function buildChecklistImportPayload(
  s: ChecklistImportSelection,
): ChecklistImportPayloadResult {
  if (!s.catalogId) return { ok: false, reason: "noCatalog" };
  const base = { catalogId: s.catalogId, language: s.language };
  switch (s.mode) {
    case "all":
      return { ok: true, payload: base };
    case "sections":
      if (s.sectionIds.length === 0)
        return { ok: false, reason: "emptySelection" };
      if (s.sectionIds.length > MAX_IMPORT_SELECTION)
        return { ok: false, reason: "tooMany" };
      return { ok: true, payload: { ...base, sectionIds: s.sectionIds } };
    case "entries":
      if (s.entryIds.length === 0)
        return { ok: false, reason: "emptySelection" };
      if (s.entryIds.length > MAX_IMPORT_SELECTION)
        return { ok: false, reason: "tooMany" };
      return { ok: true, payload: { ...base, entryIds: s.entryIds } };
    case "ig":
      if (!s.implementationGroup) return { ok: false, reason: "noGroup" };
      return {
        ok: true,
        payload: { ...base, implementationGroup: s.implementationGroup },
      };
  }
}

export interface ChecklistImportResult {
  checklistId: string;
  checklistName: string;
  created: number;
  skipped: number;
}

interface Props {
  auditId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (result: ChecklistImportResult) => void;
}

const NO_IDS: string[] = [];

/** GET helper: the `data` object of a successful response, or the
 *  `ApiRequestError` of a failed one (localised where it is shown). */
async function getJson(url: string): Promise<Record<string, unknown>> {
  const res = await fetch(url);
  if (!res.ok) throw await apiErrorFromResponse(res);
  const json = (await res.json().catch(() => null)) as {
    data?: Record<string, unknown>;
  } | null;
  return json?.data ?? {};
}

function uiLanguage(locale: string): ChecklistImportLanguage {
  return locale.toLowerCase().startsWith("en") ? "en" : "de";
}

function toggle(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

export function ChecklistImportDialog({
  auditId,
  open,
  onOpenChange,
  onImported,
}: Props) {
  const t = useTranslations("auditMgmt");
  const apiErrorMessage = useApiErrorMessage();
  const locale = useLocale();
  const fieldId = useId();
  const queryClient = useQueryClient();

  const [catalogId, setCatalogId] = useState("");
  const [language, setLanguage] = useState<ChecklistImportLanguage>(
    uiLanguage(locale),
  );
  const [mode, setMode] = useState<ChecklistImportMode>("all");
  const [sectionIds, setSectionIds] = useState<string[]>([]);
  const [entryIds, setEntryIds] = useState<string[]>([]);
  const [implementationGroup, setImplementationGroup] = useState<
    "ig1" | "ig2" | "ig3" | null
  >(null);
  const [filter, setFilter] = useState("");
  const [submitting, setSubmitting] = useState(false);
  // Message key plus values, translated when rendered; or, for a failed
  // request, the message already localised by `useApiErrorMessage()`.
  const [submitError, setSubmitError] = useState<
    | { key: string; values: Record<string, string | number> }
    | { message: string }
    | null
  >(null);

  const base = `/api/v1/audit-mgmt/audits/${auditId}/checklists/import`;

  // Catalog list, loaded while the dialog is open.
  const catalogsQuery = useQuery<ImportableCatalog[]>({
    queryKey: ["audit-mgmt", "audits", auditId, "checklist-import"],
    enabled: open,
    queryFn: async () => {
      const json = await getJson(base);
      return (json.catalogs ?? []) as ImportableCatalog[];
    },
  });
  const catalogs = catalogsQuery.data ?? (catalogsQuery.isError ? [] : null);

  // Entries of the chosen catalog, titled in the chosen language.
  const entriesQuery = useQuery<{
    entries: ImportableEntry[];
    importedEntryIds: string[];
  }>({
    queryKey: [
      "audit-mgmt",
      "audits",
      auditId,
      "checklist-import",
      catalogId,
      language,
    ],
    enabled: open && catalogId !== "",
    queryFn: async () => {
      const json = await getJson(
        `${base}?catalogId=${catalogId}&language=${language}`,
      );
      return {
        entries: (json.entries ?? []) as ImportableEntry[],
        importedEntryIds: (json.importedEntryIds ?? []) as string[],
      };
    },
  });
  const entries = useMemo(
    () => entriesQuery.data?.entries ?? (entriesQuery.isError ? [] : null),
    [entriesQuery.data, entriesQuery.isError],
  );
  const importedIds = entriesQuery.data?.importedEntryIds ?? NO_IDS;

  const loadError = catalogsQuery.error ?? entriesQuery.error;
  const error = submitError
    ? submitError
    : loadError
      ? {
          message: apiErrorMessage(
            loadError,
            t("execution.importDialog.loadError"),
          ),
        }
      : null;

  const requirements = useMemo(
    () => (entries ?? []).filter((e) => !e.isSection),
    [entries],
  );
  const sections = useMemo(
    () => (entries ?? []).filter((e) => e.isSection),
    [entries],
  );
  const hasGroups = requirements.some((e) => e.implementationGroups.length > 0);
  const visibleRequirements = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return requirements;
    return requirements.filter(
      (e) =>
        e.code.toLowerCase().includes(q) || e.title.toLowerCase().includes(q),
    );
  }, [requirements, filter]);
  const importedSet = useMemo(() => new Set(importedIds), [importedIds]);
  const alreadyImported = requirements.filter((e) =>
    importedSet.has(e.id),
  ).length;

  const selectCatalog = (id: string) => {
    setCatalogId(id);
    setMode("all");
    setSectionIds([]);
    setEntryIds([]);
    setImplementationGroup(null);
    setFilter("");
    setSubmitError(null);
  };

  const close = () => {
    onOpenChange(false);
    setSubmitError(null);
  };

  const submit = async () => {
    const built = buildChecklistImportPayload({
      catalogId,
      language,
      mode,
      sectionIds,
      entryIds,
      implementationGroup,
    });
    if (!built.ok) {
      setSubmitError({
        key: `invalid.${built.reason}`,
        values: { max: MAX_IMPORT_SELECTION },
      });
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch(
        `/api/v1/audit-mgmt/audits/${auditId}/checklists/import`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(built.payload),
        },
      );
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setSubmitError({
          message: apiErrorMessage(
            apiErrorFromBody(res.status, json),
            t("execution.importDialog.submitError"),
          ),
        });
        return;
      }
      const data = json?.data as
        | {
            checklist: { id: string; name: string };
            created: number;
            skipped: number;
          }
        | undefined;
      // What is imported now counts as "already there" on the next open.
      void queryClient.invalidateQueries({
        queryKey: ["audit-mgmt", "audits", auditId, "checklist-import"],
      });
      if (data) {
        onImported({
          checklistId: data.checklist.id,
          checklistName: data.checklist.name,
          created: data.created,
          skipped: data.skipped,
        });
      }
      onOpenChange(false);
    } catch (err) {
      setSubmitError({
        message: apiErrorMessage(err, t("execution.importDialog.submitError")),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const activeCatalogs = (catalogs ?? []).filter((c) => c.kind === "active");
  const templateCatalogs = (catalogs ?? []).filter(
    (c) => c.kind === "template",
  );
  // [OP-527] the framework name in the interface language
  const catalogLabel = (c: ImportableCatalog) => {
    const name = catalogName(locale, c);
    return c.version ? `${name} · ${c.version}` : name;
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(o) : close())}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("execution.importDialog.title")}</DialogTitle>
          <DialogDescription>
            {t("execution.importDialog.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <div>
            <label
              htmlFor={`${fieldId}-catalog`}
              className="text-sm font-medium"
            >
              {t("execution.importDialog.framework")}
            </label>
            {catalogs === null ? (
              <p className="flex items-center gap-2 text-gray-500">
                <Loader2 size={14} className="animate-spin" />
                {t("execution.importDialog.loading")}
              </p>
            ) : catalogs.length === 0 ? (
              <p className="text-gray-500">
                {t("execution.importDialog.noCatalogs")}
              </p>
            ) : (
              <select
                id={`${fieldId}-catalog`}
                value={catalogId}
                onChange={(e) => selectCatalog(e.target.value)}
                className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              >
                <option value="">
                  {t("execution.importDialog.chooseFramework")}
                </option>
                {activeCatalogs.length > 0 && (
                  <optgroup label={t("execution.checklists.activeCatalogs")}>
                    {activeCatalogs.map((c) => (
                      <option key={c.id} value={c.id}>
                        {catalogLabel(c)}
                      </option>
                    ))}
                  </optgroup>
                )}
                {templateCatalogs.length > 0 && (
                  <optgroup
                    label={t("execution.checklists.frameworkTemplates")}
                  >
                    {templateCatalogs.map((c) => (
                      <option key={c.id} value={c.id}>
                        {catalogLabel(c)}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            )}
          </div>

          <div>
            <label
              htmlFor={`${fieldId}-language`}
              className="text-sm font-medium"
            >
              {t("execution.importDialog.language")}
            </label>
            <select
              id={`${fieldId}-language`}
              value={language}
              onChange={(e) =>
                setLanguage(e.target.value as ChecklistImportLanguage)
              }
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
            >
              <option value="de">
                {t("execution.importDialog.languageDe")}
              </option>
              <option value="en">
                {t("execution.importDialog.languageEn")}
              </option>
            </select>
          </div>

          {catalogId && entries === null && (
            <p className="flex items-center gap-2 text-gray-500">
              <Loader2 size={14} className="animate-spin" />
              {t("execution.importDialog.loading")}
            </p>
          )}

          {catalogId && entries !== null && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">
                {t("execution.importDialog.scope")}
              </legend>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name={`${fieldId}-mode`}
                  checked={mode === "all"}
                  onChange={() => setMode("all")}
                />
                {t("execution.importDialog.modeAll", {
                  count: requirements.length,
                })}
              </label>
              {sections.length > 0 && (
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name={`${fieldId}-mode`}
                    checked={mode === "sections"}
                    onChange={() => setMode("sections")}
                  />
                  {t("execution.importDialog.modeSections")}
                </label>
              )}
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name={`${fieldId}-mode`}
                  checked={mode === "entries"}
                  onChange={() => setMode("entries")}
                />
                {t("execution.importDialog.modeEntries", {
                  max: MAX_IMPORT_SELECTION,
                })}
              </label>
              {hasGroups && (
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name={`${fieldId}-mode`}
                    checked={mode === "ig"}
                    onChange={() => setMode("ig")}
                  />
                  {t("execution.importDialog.modeGroup")}
                </label>
              )}

              {mode === "sections" && (
                <div className="max-h-60 overflow-y-auto rounded-md border border-gray-200 p-2">
                  {sections.map((e) => (
                    <label
                      key={e.id}
                      className="flex items-start gap-2 py-0.5"
                      style={{ paddingLeft: `${Math.max(0, e.level) * 12}px` }}
                    >
                      <input
                        type="checkbox"
                        checked={sectionIds.includes(e.id)}
                        onChange={() => setSectionIds((l) => toggle(l, e.id))}
                      />
                      <span>
                        <span className="font-mono text-xs text-gray-500">
                          {e.code}
                        </span>{" "}
                        {e.title}
                      </span>
                    </label>
                  ))}
                </div>
              )}

              {mode === "entries" && (
                <div className="space-y-2">
                  <Input
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    placeholder={t("execution.importDialog.filter")}
                    aria-label={t("execution.importDialog.filter")}
                  />
                  <p className="text-xs text-gray-500">
                    {t("execution.importDialog.selected", {
                      count: entryIds.length,
                      max: MAX_IMPORT_SELECTION,
                    })}
                  </p>
                  <div className="max-h-60 overflow-y-auto rounded-md border border-gray-200 p-2">
                    {visibleRequirements.map((e) => (
                      <label
                        key={e.id}
                        className="flex items-start gap-2 py-0.5"
                      >
                        <input
                          type="checkbox"
                          checked={entryIds.includes(e.id)}
                          onChange={() => setEntryIds((l) => toggle(l, e.id))}
                        />
                        <span>
                          <span className="font-mono text-xs text-gray-500">
                            {e.code}
                          </span>{" "}
                          {e.title}
                          {importedSet.has(e.id) && (
                            <span className="ml-1 text-xs text-gray-400">
                              ({t("execution.importDialog.alreadyThere")})
                            </span>
                          )}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {mode === "ig" && (
                <div className="flex gap-2">
                  {(["ig1", "ig2", "ig3"] as const).map((ig) => (
                    <Button
                      key={ig}
                      type="button"
                      size="sm"
                      variant={
                        implementationGroup === ig ? "default" : "outline"
                      }
                      aria-pressed={implementationGroup === ig}
                      onClick={() => setImplementationGroup(ig)}
                      title={t(`execution.checklists.ig.${ig}`)}
                    >
                      {ig.toUpperCase()}
                    </Button>
                  ))}
                </div>
              )}

              {alreadyImported > 0 && (
                <p className="text-xs text-gray-500">
                  {t("execution.importDialog.alreadyImported", {
                    count: alreadyImported,
                  })}
                </p>
              )}
            </fieldset>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 p-2 text-red-800"
            >
              {"message" in error
                ? error.message
                : t(`execution.importDialog.${error.key}`, error.values)}
            </p>
          )}

          <div className="flex justify-end gap-2 border-t pt-3">
            <Button type="button" variant="outline" onClick={close}>
              {t("execution.common.cancel")}
            </Button>
            <Button
              type="button"
              onClick={() => void submit()}
              disabled={!catalogId || entries === null || submitting}
            >
              {submitting && (
                <Loader2 size={14} className="mr-1 animate-spin" />
              )}
              {t("execution.importDialog.submit")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
