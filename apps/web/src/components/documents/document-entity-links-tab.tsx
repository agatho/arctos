"use client";

// [OP-523] The "links" tab of a document: the records the document is linked
// to, and -- for the roles POST/DELETE /api/v1/documents/:id/entity-links
// admit -- linking and unlinking. An auditor (third line) who holds no other
// linking role may link documents only to audit records; the dialog offers
// such a user only those record types (documentLinkScope in @grc/shared).
//
// [OP-530] The dialog picks the target record from a search over the records
// of the chosen type (GET /api/v1/documents/link-targets) instead of asking
// for its UUID, the list shows each linked record's title, and the remove
// button appears only on the links the server reports as removable by the
// current user (an auditor cannot tell an audit finding from another one).

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Check, Link2, Loader2, Plus, Trash2 } from "lucide-react";
import {
  AUDITOR_DOCUMENT_LINK_ENTITY_TYPES,
  DOCUMENT_LINK_ENTITY_TYPES,
  DOCUMENT_LINK_WRITE_ROLES,
  type DocumentEntityLink,
} from "@grc/shared";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import { useEnumLabel } from "@/lib/enum-label";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";

const AUDITOR_ROLE = ["auditor"] as const;

/** Wait this long after the last keystroke before searching. */
const SEARCH_DELAY_MS = 250;

interface LinkTarget {
  id: string;
  title: string;
  auditTitle: string | null;
}

export function DocumentEntityLinksTab({
  docId,
  links,
  emptyText,
  onChanged,
}: {
  docId: string;
  links: DocumentEntityLink[];
  emptyText: string;
  onChanged: () => void | Promise<void>;
}) {
  const t = useTranslations("documentSignature.entityLinks");
  const label = useEnumLabel();
  const apiErrorMessage = useApiErrorMessage();
  const canLinkAll = useHasOrgRole(DOCUMENT_LINK_WRITE_ROLES);
  const isAuditor = useHasOrgRole(AUDITOR_ROLE);
  const auditOnly = !canLinkAll && isAuditor;
  const canLink = canLinkAll || isAuditor;

  const types: readonly string[] = auditOnly
    ? AUDITOR_DOCUMENT_LINK_ENTITY_TYPES
    : DOCUMENT_LINK_ENTITY_TYPES;

  const [open, setOpen] = useState(false);
  const [entityType, setEntityType] = useState<string>(types[0] ?? "");
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [selected, setSelected] = useState<LinkTarget | null>(null);
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setTerm(search.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const targets = useQuery<LinkTarget[]>({
    queryKey: ["document-link-targets", entityType, term],
    enabled: open && entityType !== "",
    queryFn: async () => {
      const qs = new URLSearchParams({ entityType, search: term });
      const res = await fetch(`/api/v1/documents/link-targets?${qs}`);
      if (!res.ok) throw new Error(String(res.status));
      const json = (await res.json()) as { data?: LinkTarget[] };
      return json.data ?? [];
    },
  });

  const typeLabel = (type: string) =>
    typeof t.has === "function" && t.has(`types.${type}`)
      ? t(`types.${type}`)
      : label("entityType", type);

  const openDialog = () => {
    setEntityType(types[0] ?? "");
    setSearch("");
    setTerm("");
    setSelected(null);
    setDescription("");
    setError(null);
    setOpen(true);
  };

  const changeType = (type: string) => {
    setEntityType(type);
    setSelected(null);
  };

  const save = async () => {
    if (!selected) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/documents/${docId}/entity-links`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentId: docId,
          entityType,
          entityId: selected.id,
          ...(description.trim()
            ? { linkDescription: description.trim() }
            : {}),
        }),
      });
      if (!res.ok) {
        setError(apiErrorMessage(await apiErrorFromResponse(res), t("failed")));
        return;
      }
      setOpen(false);
      await onChanged();
    } finally {
      setSaving(false);
    }
  };

  const remove = async (linkId: string) => {
    setRemoveError(null);
    const res = await fetch(
      `/api/v1/documents/${docId}/entity-links/${linkId}`,
      { method: "DELETE" },
    );
    if (!res.ok) {
      setRemoveError(
        apiErrorMessage(await apiErrorFromResponse(res), t("removeFailed")),
      );
      return;
    }
    await onChanged();
  };

  return (
    <div className="space-y-3">
      {canLink && (
        <div className="flex justify-end">
          <Button size="sm" variant="outline" onClick={openDialog}>
            <Plus size={14} className="mr-1" />
            {t("add")}
          </Button>
        </div>
      )}
      {removeError && (
        <p role="alert" className="text-sm text-red-700">
          {removeError}
        </p>
      )}
      {links.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-200 bg-gray-50 py-12">
          <Link2 size={28} className="text-gray-400 mb-3" />
          <p className="text-sm text-gray-500">{emptyText}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {links.map((link) => (
            <div
              key={link.id}
              data-testid="document-entity-link"
              className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3"
            >
              <div className="flex min-w-0 items-center gap-3">
                <Link2 size={14} className="shrink-0 text-gray-400" />
                <div className="min-w-0">
                  <p className="text-xs text-gray-500">
                    {typeLabel(link.entityType)}
                  </p>
                  <p className="break-words text-sm font-medium text-gray-900">
                    {link.entityTitle ?? t("recordUnavailable")}
                  </p>
                  {link.linkDescription && (
                    <p className="text-xs text-gray-500">
                      {link.linkDescription}
                    </p>
                  )}
                </div>
              </div>
              {link.removable === true && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t("remove")}
                  title={t("remove")}
                  onClick={() => void remove(link.id)}
                >
                  <Trash2 size={14} />
                </Button>
              )}
            </div>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("dialogTitle")}</DialogTitle>
          </DialogHeader>
          <div className="min-w-0 space-y-3">
            {auditOnly && (
              <p className="text-sm text-gray-600">{t("auditorHint")}</p>
            )}
            <label className="block text-sm font-medium text-gray-700">
              {t("entityType")}
              <select
                className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                value={entityType}
                onChange={(e) => changeType(e.target.value)}
              >
                {types.map((type) => (
                  <option key={type} value={type}>
                    {typeLabel(type)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium text-gray-700">
              {t("search")}
              <Input
                type="search"
                className="mt-1"
                placeholder={t("searchPlaceholder")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <div
              role="listbox"
              aria-label={t("record")}
              className="max-h-56 overflow-y-auto rounded-md border border-gray-200"
            >
              {targets.isLoading ? (
                <p className="flex items-center gap-2 px-3 py-2 text-sm text-gray-500">
                  <Loader2 size={14} className="animate-spin" />
                  {t("searching")}
                </p>
              ) : targets.isError ? (
                <p role="alert" className="px-3 py-2 text-sm text-red-700">
                  {t("targetsFailed")}
                </p>
              ) : (targets.data ?? []).length === 0 ? (
                <p className="px-3 py-2 text-sm text-gray-500">
                  {t("noResults")}
                </p>
              ) : (
                (targets.data ?? []).map((target) => {
                  const isSelected = selected?.id === target.id;
                  return (
                    <div
                      key={target.id}
                      role="option"
                      aria-selected={isSelected}
                      tabIndex={0}
                      onClick={() => setSelected(target)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelected(target);
                        }
                      }}
                      className={`flex cursor-pointer items-start gap-2 px-3 py-2 text-sm hover:bg-gray-50 ${
                        isSelected ? "bg-blue-50" : ""
                      }`}
                    >
                      <Check
                        size={14}
                        className={`mt-0.5 shrink-0 ${
                          isSelected ? "text-blue-600" : "invisible"
                        }`}
                      />
                      <span className="min-w-0">
                        <span className="block break-words text-gray-900">
                          {target.title}
                        </span>
                        {target.auditTitle && (
                          <span className="block text-xs text-gray-500">
                            {t("inAudit", { title: target.auditTitle })}
                          </span>
                        )}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
            <label className="block text-sm font-medium text-gray-700">
              {t("description")}
              <Textarea
                className="mt-1"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t("cancel")}
            </Button>
            <Button
              onClick={() => void save()}
              disabled={saving || selected === null}
            >
              {saving && <Loader2 size={14} className="mr-1 animate-spin" />}
              {t("save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
