import { db, architectureElement, applicationPortfolio } from "@grc/db";
import { requireModule } from "@grc/auth";
import { biExportQuerySchema } from "@grc/shared";
import {
  and,
  asc,
  desc,
  eq,
  isNotNull,
  isNull,
  sql,
  type SQL,
} from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/eam/bi-export — Power BI REST API with OData-like query syntax
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "ciso",
    "process_owner",
    "auditor",
    "viewer",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("eam", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const params = {
    $filter: url.searchParams.get("$filter") ?? undefined,
    $select: url.searchParams.get("$select") ?? undefined,
    $top: parseInt(url.searchParams.get("$top") ?? "100"),
    $skip: parseInt(url.searchParams.get("$skip") ?? "0"),
    $orderby: url.searchParams.get("$orderby") ?? undefined,
  };

  const parsed = biExportQuerySchema.safeParse(params);
  if (!parsed.success)
    return Response.json({ error: parsed.error.flatten() }, { status: 422 });

  // [OP-176] `$filter`, `$select` and `$orderby` were validated and dropped:
  // every call returned all columns of all applications in storage order.
  // They now take effect, for the subset of OData this export supports:
  //   $filter   clauses `<field> eq|ne <literal>` joined by `and`; a literal
  //             is a quoted string ('' escapes a quote), a number, true,
  //             false or null
  //   $select   comma-separated field names
  //   $orderby  comma-separated `<field> [asc|desc]`
  // Anything outside that subset, or an unknown field, is a 422 naming the
  // problem, never a silently unfiltered answer.
  const { $filter, $select, $orderby, $top, $skip } = parsed.data;
  let filters: SQL[] = [];
  let selected: BiField[] | null = null;
  let order: SQL[] = [];
  try {
    if ($filter) filters = parseFilter($filter);
    if ($select) selected = parseSelect($select);
    if ($orderby) order = parseOrderBy($orderby);
  } catch (err) {
    if (err instanceof ODataError) {
      return Response.json({ error: err.message }, { status: 422 });
    }
    throw err;
  }

  // Fetch all applications with portfolio data (flat tabular format for BI)
  const apps = await db
    .select(BI_FIELDS)
    .from(architectureElement)
    .leftJoin(
      applicationPortfolio,
      eq(applicationPortfolio.elementId, architectureElement.id),
    )
    .where(and(eq(architectureElement.orgId, ctx.orgId), ...filters))
    .orderBy(...order, asc(architectureElement.id))
    .limit($top)
    .offset($skip);

  const picked = selected;
  const value = picked
    ? apps.map((row) =>
        Object.fromEntries(picked.map((name) => [name, row[name]])),
      )
    : apps;

  return Response.json({
    value,
    count: value.length,
  });
});

/** The columns of the export; the only names `$filter`, `$select` and
 * `$orderby` accept. */
const BI_FIELDS = {
  id: architectureElement.id,
  name: architectureElement.name,
  type: architectureElement.type,
  layer: architectureElement.layer,
  status: architectureElement.status,
  department: architectureElement.department,
  governanceStatus: architectureElement.governanceStatus,
  lifecycleStatus: applicationPortfolio.lifecycleStatus,
  timeClassification: applicationPortfolio.timeClassification,
  functionalFit: applicationPortfolio.functionalFit,
  technicalFit: applicationPortfolio.technicalFit,
  sixRStrategy: applicationPortfolio.sixRStrategy,
  businessCriticality: applicationPortfolio.businessCriticality,
  annualCost: applicationPortfolio.annualCost,
  userCount: applicationPortfolio.userCount,
  vendorName: applicationPortfolio.vendorName,
  licenseType: applicationPortfolio.licenseType,
  processesPersonalData: applicationPortfolio.processesPersonalData,
};
type BiField = keyof typeof BI_FIELDS;

class ODataError extends Error {}

function field(name: string): BiField {
  if (!Object.hasOwn(BI_FIELDS, name)) {
    throw new ODataError(`Unknown field '${name}'`);
  }
  return name as BiField;
}

function parseSelect(text: string): BiField[] {
  const names = text
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (names.length === 0) throw new ODataError("$select names no field");
  return names.map(field);
}

function parseOrderBy(text: string): SQL[] {
  return text.split(",").map((part) => {
    const m = /^\s*([A-Za-z]+)(?:\s+(asc|desc))?\s*$/i.exec(part);
    if (!m) throw new ODataError(`Unsupported $orderby term '${part.trim()}'`);
    const column = BI_FIELDS[field(m[1]!)];
    return m[2]?.toLowerCase() === "desc" ? desc(column) : asc(column);
  });
}

const CLAUSE =
  /\s*([A-Za-z]+)\s+(eq|ne)\s+('(?:[^']|'')*'|true|false|null|-?\d+(?:\.\d+)?)\s*(and\s+|$)/iy;

function parseFilter(text: string): SQL[] {
  const out: SQL[] = [];
  let open = false;
  CLAUSE.lastIndex = 0;
  while (CLAUSE.lastIndex < text.length) {
    const start = CLAUSE.lastIndex;
    const m = CLAUSE.exec(text);
    if (!m) {
      throw new ODataError(
        `Unsupported $filter at position ${start}: only '<field> eq|ne <literal>' joined by 'and'`,
      );
    }
    const column = BI_FIELDS[field(m[1]!)];
    open = m[4] !== "";
    const negate = m[2]!.toLowerCase() === "ne";
    const raw = m[3]!;
    if (raw.toLowerCase() === "null") {
      out.push(negate ? isNotNull(column) : isNull(column));
      if (!open) break;
      continue;
    }
    let match: SQL;
    if (raw.startsWith("'") || /^(true|false)$/i.test(raw)) {
      // Strings and booleans compare as text, so one rule covers text,
      // enum, uuid and boolean columns alike ('true' / 'false').
      const text = raw.startsWith("'")
        ? raw.slice(1, -1).replace(/''/g, "'")
        : raw.toLowerCase();
      match = sql`${column}::text = ${text}`;
    } else {
      // Numbers compare numerically (a numeric column renders `1000.00`);
      // a value that is not a number never matches.
      match = sql`CASE WHEN ${column}::text ~ '^-?[0-9]+([.][0-9]+)?$' THEN ${column}::text::numeric = ${Number(raw)} ELSE false END`;
    }
    out.push(negate ? sql`NOT coalesce(${match}, false)` : match);
    if (!open) break;
  }
  if (out.length === 0 || open) {
    throw new ODataError("$filter is empty or ends with 'and'");
  }
  return out;
}
