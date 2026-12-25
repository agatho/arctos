// [OP-474] Shared read helpers of the ESEF filing routes.

import { db, esefFiling } from "@grc/db";
import { and, eq } from "drizzle-orm";

type EsefFilingRow = typeof esefFiling.$inferSelect;

export async function loadEsefFiling(
  orgId: string,
  id: string,
): Promise<EsefFilingRow | undefined> {
  const [row] = await db
    .select()
    .from(esefFiling)
    .where(and(eq(esefFiling.id, id), eq(esefFiling.orgId, orgId)));
  return row;
}

function issues(row: Pick<EsefFilingRow, "validationErrors">) {
  return Array.isArray(row.validationErrors)
    ? (row.validationErrors as Array<{ severity?: string }>)
    : [];
}

/** The row in the shape the ESEF page reads, without the XHTML body. */
export function presentEsefFiling(row: Omit<EsefFilingRow, "xhtmlContent">) {
  const list = issues(row);
  return {
    ...row,
    lei: row.leiCode,
    taxonomy: row.taxonomyVersion,
    submittedAt: row.filedAt,
    errorCount: list.filter((i) => i.severity === "error").length,
    warningCount: list.filter((i) => i.severity === "warning").length,
  };
}
