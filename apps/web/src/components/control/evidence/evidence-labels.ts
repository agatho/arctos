"use client";

// [OP-495] Translated labels for ICS evidence: the object type it is attached
// to (the raw `entityType` was shown before), its category and its kind.

import { useTranslations } from "next-intl";
import { EVIDENCE_ENTITY_TYPES, type EvidenceCategory } from "@grc/shared";

const CATEGORIES: readonly EvidenceCategory[] = [
  "screenshot",
  "document",
  "log_export",
  "email",
  "certificate",
  "report",
  "photo",
  "config_export",
  "other",
];

export function useEvidenceLabels() {
  const t = useTranslations("controls.evidence");
  return {
    entityTypeLabel(type: string): string {
      return (EVIDENCE_ENTITY_TYPES as readonly string[]).includes(type)
        ? t(`entityType.${type}`)
        : t("entityType.unknown");
    },
    categoryLabel(category: string): string {
      return (CATEGORIES as readonly string[]).includes(category)
        ? t(`category.${category}`)
        : t("category.other");
    },
    categories: CATEGORIES,
  };
}

/** Human-readable file size. */
export function formatFileSize(bytes?: number | null): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Download URL of an uploaded evidence file. */
export function evidenceDownloadUrl(id: string): string {
  return `/api/v1/evidence/${id}/download`;
}

/** A reference that is a web address can be opened as a link. */
export function isWebUrl(value: string | null | undefined): value is string {
  return !!value && /^https?:\/\/\S+$/i.test(value.trim());
}
