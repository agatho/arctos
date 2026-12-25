// [OP-523] The auditor's limit when linking documents to records.
//
// The routes that create and remove document links admit the auditor, but
// an auditor who holds no other linking role may only touch links to audit
// records (`documentLinkScope` in @grc/shared). A finding counts only when it
// was raised in an audit. Everything else is refused with 403 and the stable
// detailCode `auditor_link_audit_records_only`.

import { documentLinkScope, isAuditorDocumentLinkType } from "@grc/shared";

import type { ApiContext } from "@/lib/api";
import { auditFindingIds } from "@/lib/document-link-targets";
import { apiError } from "@/lib/route-responses";

/**
 * A 403 response when the caller may not create or remove a link to
 * (`entityType`, `entityId`), otherwise null.
 */
export async function documentLinkRefusal(
  ctx: ApiContext,
  entityType: string,
  entityId: string,
): Promise<Response | null> {
  const scope = documentLinkScope(ctx.roles ?? []);
  if (scope === "all") return null;

  const refuse = () =>
    apiError(
      403,
      "auditor_link_audit_records_only",
      "An auditor may link documents only to audit records",
    );

  if (scope === "none" || !isAuditorDocumentLinkType(entityType)) {
    return refuse();
  }

  if (
    entityType === "finding" &&
    !(await auditFindingIds(ctx.orgId, [entityId])).has(entityId)
  ) {
    return refuse();
  }

  return null;
}

/**
 * [OP-530] The ids of the links among `links` the caller may remove: the
 * same rule as documentLinkRefusal, answered for a whole list so the links
 * tab shows a remove button only where DELETE would succeed. An auditor
 * could not tell an audit finding from another one on the client.
 */
export async function removableLinkIds(
  ctx: ApiContext,
  links: Array<{ id: string; entityType: string; entityId: string }>,
): Promise<Set<string>> {
  const scope = documentLinkScope(ctx.roles ?? []);
  if (scope === "all") return new Set(links.map((l) => l.id));
  if (scope === "none") return new Set();
  const auditFindings = await auditFindingIds(
    ctx.orgId,
    links.filter((l) => l.entityType === "finding").map((l) => l.entityId),
  );
  return new Set(
    links
      .filter(
        (l) =>
          isAuditorDocumentLinkType(l.entityType) &&
          (l.entityType !== "finding" || auditFindings.has(l.entityId)),
      )
      .map((l) => l.id),
  );
}
