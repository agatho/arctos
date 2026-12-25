// [OP-389] Checks that ids a request refers to belong to the caller's
// organisation.
//
// Row-level security filters what a tenant reads; a foreign-key check on
// insert or update does not go through it. A route that stores a parent,
// predecessor, owner or head id as given therefore accepts the id of another
// organisation's row. Each reference is looked up in its table under the
// caller's organisation before the write.

import { db, user, userOrganizationRole } from "@grc/db";
import { and, eq, isNull } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";

type OrgTable = PgTable & { id: AnyPgColumn; orgId: AnyPgColumn };

interface OrgRef {
  /** Field name, reported back in the 422. */
  field: string;
  id: string | null | undefined;
  table: OrgTable;
}

/** 422 for the first reference that is not a row of the organisation. */
export async function checkOrgRefs(
  orgId: string,
  refs: OrgRef[],
): Promise<Response | null> {
  for (const ref of refs) {
    if (!ref.id) continue;
    const [row] = await db
      .select({ id: ref.table.id })
      .from(ref.table)
      .where(and(eq(ref.table.id, ref.id), eq(ref.table.orgId, orgId)));
    if (!row) {
      return Response.json(
        {
          error: `${ref.field} does not refer to a record of this organization`,
        },
        { status: 422 },
      );
    }
  }
  return null;
}

/** 422 unless the user is a member of the organisation. */
export async function checkOrgMember(
  orgId: string,
  field: string,
  userId: string | null | undefined,
): Promise<Response | null> {
  if (!userId) return null;
  const [row] = await db
    .select({ id: user.id })
    .from(userOrganizationRole)
    .innerJoin(user, eq(user.id, userOrganizationRole.userId))
    .where(
      and(
        eq(userOrganizationRole.userId, userId),
        eq(userOrganizationRole.orgId, orgId),
        isNull(userOrganizationRole.deletedAt),
      ),
    );
  return row
    ? null
    : Response.json(
        { error: `${field} is not a member of this organization` },
        { status: 422 },
      );
}
