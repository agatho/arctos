import { z } from "zod";

// [OP-523] Who may link a document to which record.
//
// The auditor is the third line of defence: it documents its own audit work
// but does not shape the records of the first and second line. An auditor
// may therefore link documents only to audit records -- the audit itself,
// its checklists, its evidence and the findings raised in an audit. Every
// other role that may link documents does so without that restriction.

/** Roles that may link documents to any record. */
export const DOCUMENT_LINK_WRITE_ROLES = [
  "admin",
  "risk_manager",
  "control_owner",
  "dpo",
  "process_owner",
] as const;

/**
 * The record types a document can be linked to from the user interface.
 * `finding` is the shared finding entity (ICS, audit, BCMS exercises).
 */
export const DOCUMENT_LINK_ENTITY_TYPES = [
  "risk",
  "control",
  "finding",
  "asset",
  "process",
  "vendor",
  "audit",
  "audit_checklist",
  "audit_evidence",
  "incident",
  "bia_assessment",
  "bcp",
  "ropa_entry",
  "dpia",
  "contract",
] as const;

export type DocumentLinkEntityType =
  (typeof DOCUMENT_LINK_ENTITY_TYPES)[number];

/**
 * [OP-530] Query of GET /api/v1/documents/link-targets: the records of one
 * type a document can be linked to, searched by title (or id).
 */
export const documentLinkTargetQuerySchema = z.object({
  entityType: z.enum(DOCUMENT_LINK_ENTITY_TYPES),
  search: z.string().max(200).optional().default(""),
});

/**
 * The audit record types an auditor may link documents to. A `finding`
 * qualifies only when it was raised in an audit; the route checks that
 * against the finding itself.
 */
export const AUDITOR_DOCUMENT_LINK_ENTITY_TYPES = [
  "audit",
  "audit_checklist",
  "audit_evidence",
  "finding",
] as const;

/**
 * "all" when one of `roles` may link documents to any record, "audit" when
 * the only qualifying role is the auditor, "none" otherwise.
 */
export function documentLinkScope(
  roles: readonly string[],
): "all" | "audit" | "none" {
  if (
    roles.some((r) =>
      (DOCUMENT_LINK_WRITE_ROLES as readonly string[]).includes(r),
    )
  ) {
    return "all";
  }
  return roles.includes("auditor") ? "audit" : "none";
}

/** Is `entityType` one of the audit record types an auditor may link? */
export function isAuditorDocumentLinkType(entityType: string): boolean {
  return (AUDITOR_DOCUMENT_LINK_ENTITY_TYPES as readonly string[]).includes(
    entityType,
  );
}
