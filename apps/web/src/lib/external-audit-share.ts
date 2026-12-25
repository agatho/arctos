// [OP-401] Records an organisation can share with an external auditor, and
// how a shared record is read. Only the listed types and columns leave the
// organisation; file paths stay inside (a shared document or piece of
// evidence is described, not handed out as a storage location).

import { db, externalAuditorActivity } from "@grc/db";
import { sql } from "drizzle-orm";

const ENTITIES = {
  control: {
    table: "control",
    title: "title",
    columns: ["title", "description", "control_type", "status"],
  },
  risk: {
    table: "risk",
    title: "title",
    columns: [
      "title",
      "description",
      "risk_category",
      "status",
      "risk_score_inherent",
      "risk_score_residual",
    ],
  },
  finding: {
    table: "finding",
    title: "title",
    columns: ["title", "description", "severity", "status"],
  },
  document: {
    table: "document",
    title: "title",
    columns: [
      "title",
      "category",
      "status",
      "current_version",
      "file_name",
      "mime_type",
      "file_size",
    ],
  },
  evidence: {
    table: "evidence",
    title: "file_name",
    columns: [
      "file_name",
      "description",
      "category",
      "mime_type",
      "file_size",
      "entity_type",
      "entity_id",
    ],
  },
} as const;

type SharableType = keyof typeof ENTITIES;

export const SHARABLE_TYPES = Object.keys(ENTITIES) as SharableType[];

export function isSharableType(v: string): v is SharableType {
  return v in ENTITIES;
}

/** Title of each record, keyed by id; absent ids do not exist in the org. */
export async function entityTitles(
  orgId: string,
  type: SharableType,
  ids: string[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (ids.length === 0) return out;
  const def = ENTITIES[type];
  const rows = (await db.execute(sql`
    SELECT id::text AS id, ${sql.raw(def.title)}::text AS title
      FROM ${sql.raw(def.table)}
     WHERE org_id = ${orgId}
       AND deleted_at IS NULL
       AND id::text = ANY(ARRAY[${sql.join(
         ids.map((i) => sql`${i}`),
         sql`, `,
       )}]::text[])
  `)) as unknown as Array<{ id: string; title: string | null }>;
  for (const r of rows) out.set(r.id, r.title ?? "");
  return out;
}

/** The shared columns of one record, or null when it does not exist. */
export async function loadSharedEntity(
  orgId: string,
  type: SharableType,
  id: string,
): Promise<Record<string, unknown> | null> {
  const def = ENTITIES[type];
  const [row] = (await db.execute(sql`
    SELECT id, created_at, ${sql.raw(def.columns.join(", "))}
      FROM ${sql.raw(def.table)}
     WHERE org_id = ${orgId} AND id = ${id} AND deleted_at IS NULL
  `)) as unknown as Array<Record<string, unknown>>;
  return row ?? null;
}

export async function recordExternalAuditorActivity(
  orgId: string,
  externalUserId: string,
  action: string,
  entityType: string,
  entityId: string,
  detail: Record<string, unknown> = {},
): Promise<void> {
  await db.insert(externalAuditorActivity).values({
    orgId,
    externalUserId,
    action: action.slice(0, 20),
    entityType,
    entityId,
    detail,
  });
}
