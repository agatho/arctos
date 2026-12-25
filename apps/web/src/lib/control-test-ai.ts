// [OP-382] Shared lookup of the control a test checklist or script is
// generated for. The generate routes inserted the control id from the
// request without looking at the control: a foreign-key check does not go
// through row-level security, so another organisation's control was
// accepted, and the content could not have been about the control anyway.

import { db, control } from "@grc/db";
import { and, eq, isNull } from "drizzle-orm";

export async function controlForGeneration(orgId: string, controlId: string) {
  const [row] = await db
    .select({
      id: control.id,
      title: control.title,
      description: control.description,
      controlType: control.controlType,
    })
    .from(control)
    .where(
      and(
        eq(control.id, controlId),
        eq(control.orgId, orgId),
        isNull(control.deletedAt),
      ),
    );
  return row ?? null;
}
