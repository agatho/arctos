// [OP-474] Shared reads of the XBRL tagging-instance routes.

import { db, xbrlTag, xbrlTaggingInstance } from "@grc/db";
import { and, eq } from "drizzle-orm";

export async function loadTaggingInstance(orgId: string, id: string) {
  const [row] = await db
    .select({
      instance: xbrlTaggingInstance,
      tag: {
        elementName: xbrlTag.elementName,
        labelEn: xbrlTag.labelEn,
        labelDe: xbrlTag.labelDe,
        dataType: xbrlTag.dataType,
        periodType: xbrlTag.periodType,
        isAbstract: xbrlTag.isAbstract,
      },
    })
    .from(xbrlTaggingInstance)
    .innerJoin(xbrlTag, eq(xbrlTaggingInstance.tagId, xbrlTag.id))
    .where(
      and(eq(xbrlTaggingInstance.id, id), eq(xbrlTaggingInstance.orgId, orgId)),
    );
  return row;
}
