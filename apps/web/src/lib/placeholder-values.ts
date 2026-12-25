// [OP-474] Resolves report placeholders (`content_placeholder`) to their
// current value: a static text, a field of the organisation's master data, a
// live count, or today's date. The narrative builder renders templates with
// these values, and the placeholder list shows them.

import {
  db,
  contentPlaceholder,
  control,
  finding,
  organization,
  risk,
  securityIncident,
} from "@grc/db";
import { and, count, eq, inArray, isNull, ne, notInArray } from "drizzle-orm";
import { formatPlaceholderDate } from "@grc/shared";

type PlaceholderRow = Pick<
  typeof contentPlaceholder.$inferSelect,
  | "id"
  | "token"
  | "sourceType"
  | "sourceField"
  | "staticValue"
  | "formatPattern"
>;

interface ResolvedPlaceholder {
  value: string | null;
  error: string | null;
}

async function countFor(orgId: string, key: string): Promise<number | null> {
  const one = async (q: Promise<Array<{ value: number }>>): Promise<number> =>
    (await q)[0]?.value ?? 0;
  switch (key) {
    case "risks_total":
      return one(
        db
          .select({ value: count() })
          .from(risk)
          .where(and(eq(risk.orgId, orgId), isNull(risk.deletedAt))),
      );
    case "risks_open":
      return one(
        db
          .select({ value: count() })
          .from(risk)
          .where(
            and(
              eq(risk.orgId, orgId),
              isNull(risk.deletedAt),
              notInArray(risk.status, ["closed", "accepted"]),
            ),
          ),
      );
    case "controls_total":
      return one(
        db
          .select({ value: count() })
          .from(control)
          .where(and(eq(control.orgId, orgId), isNull(control.deletedAt))),
      );
    case "controls_effective":
      return one(
        db
          .select({ value: count() })
          .from(control)
          .where(
            and(
              eq(control.orgId, orgId),
              isNull(control.deletedAt),
              eq(control.status, "effective"),
            ),
          ),
      );
    case "findings_open":
      return one(
        db
          .select({ value: count() })
          .from(finding)
          .where(
            and(
              eq(finding.orgId, orgId),
              isNull(finding.deletedAt),
              inArray(finding.status, ["identified", "in_remediation"]),
            ),
          ),
      );
    case "incidents_open":
      return one(
        db
          .select({ value: count() })
          .from(securityIncident)
          .where(
            and(
              eq(securityIncident.orgId, orgId),
              isNull(securityIncident.deletedAt),
              ne(securityIncident.status, "closed"),
            ),
          ),
      );
    default:
      return null;
  }
}

const ORG_COLUMNS = {
  name: organization.name,
  short_name: organization.shortName,
  legal_form: organization.legalForm,
  lei: organization.lei,
  city: organization.city,
  country_code: organization.countryCode,
  org_code: organization.orgCode,
} as const;

/** Resolves each placeholder; a failure is reported per placeholder. */
export async function resolvePlaceholders(
  orgId: string,
  rows: readonly PlaceholderRow[],
  now: Date = new Date(),
): Promise<Map<string, ResolvedPlaceholder>> {
  const out = new Map<string, ResolvedPlaceholder>();

  let org: Record<string, string | null> | undefined;
  if (rows.some((r) => r.sourceType === "organization_field")) {
    const [row] = await db
      .select(ORG_COLUMNS)
      .from(organization)
      .where(eq(organization.id, orgId));
    org = row;
  }

  const counts = new Map<string, number | null>();
  for (const r of rows) {
    try {
      switch (r.sourceType) {
        case "static":
          out.set(r.id, { value: r.staticValue ?? "", error: null });
          break;
        case "organization_field": {
          const field = r.sourceField ?? "";
          if (!org || !(field in ORG_COLUMNS)) {
            out.set(r.id, { value: null, error: "unknown organisation field" });
          } else {
            const v = org[field];
            out.set(
              r.id,
              v
                ? { value: v, error: null }
                : { value: null, error: "the organisation field is empty" },
            );
          }
          break;
        }
        case "entity_count": {
          const key = r.sourceField ?? "";
          if (!counts.has(key)) counts.set(key, await countFor(orgId, key));
          const n = counts.get(key);
          out.set(
            r.id,
            n === null || n === undefined
              ? { value: null, error: "unknown count" }
              : { value: String(n), error: null },
          );
          break;
        }
        case "current_date":
          out.set(r.id, {
            value: formatPlaceholderDate(now, r.formatPattern ?? "yyyy-MM-dd"),
            error: null,
          });
          break;
        default:
          out.set(r.id, { value: null, error: "unsupported source type" });
      }
    } catch {
      out.set(r.id, { value: null, error: "the source could not be read" });
    }
  }
  return out;
}

/** Human-readable source description, e.g. `entity_count:risks_open`. */
function placeholderSourceLabel(r: PlaceholderRow): string {
  return r.sourceField
    ? `${r.sourceType}:${r.sourceField}`
    : (r.sourceType ?? "");
}

/** A placeholder row in the shape the placeholder page reads. */
export function presentPlaceholder(
  r: typeof contentPlaceholder.$inferSelect,
  resolved: ResolvedPlaceholder | undefined,
) {
  return {
    ...r,
    source: placeholderSourceLabel(r),
    currentValue: resolved?.value ?? null,
    error: resolved?.error ?? null,
    status: !r.isActive ? "inactive" : resolved?.error ? "error" : "active",
    // The table has no updated_at; creation is the last structural change.
    updatedAt: r.createdAt,
  };
}
