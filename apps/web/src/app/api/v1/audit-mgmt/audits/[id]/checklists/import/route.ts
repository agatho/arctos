import {
  db,
  audit,
  auditChecklist,
  auditChecklistItem,
  catalog,
  catalogEntry,
  orgActiveCatalog,
} from "@grc/db";
import {
  AUDIT_TEMPLATE_CATALOG_SOURCES,
  CHECKLIST_IMPORT_LANGUAGES,
  importChecklistFromCatalogSchema,
  type ChecklistImportLanguage,
} from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { withAuth, withAuditContext } from "@/lib/api";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see api.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ id: string }> };

// [OP-498] Import of checklist items from a framework catalog.
//
// THE DEFECT. The execution page fetched template entries and posted each one
// as `{ question, reference }` to POST .../checklists — a route that creates
// an empty checklist from `{ name, sourceType }`. Every request was refused
// with 422, the page counted the refusals as nothing and reported
// "0 items imported". The catalog picker next to it went through the
// auto-generate route instead, which wrote German question texts regardless
// of the user's language, ignored a re-import (a second full copy every
// time) and did not record which catalog entry an item stands for.
//
// THE CONTRACT. GET lists what can be imported (without `catalogId`) or the
// entries of one catalog (with it). POST imports the chosen entries into one
// checklist per audit and catalog; see importChecklistFromCatalogSchema for
// the body. Items carry the catalog entry id; the partial unique index
// aci_checklist_catalog_entry_uniq makes a re-import skip what is there.

/** Upper bound on the entries read for one catalog (largest seeded: 266). */
const MAX_CATALOG_ENTRIES = 2000;

interface ImportableCatalog {
  id: string;
  name: string;
  // [OP-527] German name; null when the catalog has none
  nameDe: string | null;
  source: string;
  version: string | null;
  kind: "active" | "template";
}

/** The catalogs the org may import from: its active control catalogs plus
 *  the platform audit-methodology templates (IIA, SOC 2, COBIT), which the
 *  templates route already offers without activation. */
async function importableCatalogs(orgId: string): Promise<ImportableCatalog[]> {
  const activations = await db
    .select({ id: orgActiveCatalog.catalogId })
    .from(orgActiveCatalog)
    .where(
      and(
        eq(orgActiveCatalog.orgId, orgId),
        eq(orgActiveCatalog.catalogType, "control"),
      ),
    );
  const active = new Set(activations.map((a) => a.id));
  const templateCondition = and(
    eq(catalog.scope, "platform"),
    inArray(catalog.source, [...AUDIT_TEMPLATE_CATALOG_SOURCES]),
  );
  const rows = await db
    .select({
      id: catalog.id,
      name: catalog.name,
      // [OP-527] German name for the German UI
      nameDe: catalog.nameDe,
      source: catalog.source,
      version: catalog.version,
    })
    .from(catalog)
    .where(
      and(
        eq(catalog.isActive, true),
        active.size > 0
          ? or(inArray(catalog.id, [...active]), templateCondition)
          : templateCondition,
      ),
    )
    .orderBy(asc(catalog.name));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    nameDe: r.nameDe,
    source: r.source,

    version: r.version,
    kind: active.has(r.id) ? "active" : "template",
  }));
}

interface EntryRow {
  id: string;
  parentEntryId: string | null;
  code: string;
  name: string;
  nameDe: string | null;
  description: string | null;
  descriptionDe: string | null;
  level: number;
  sortOrder: number;
  metadata: unknown;
}

async function loadEntries(catalogId: string): Promise<EntryRow[]> {
  return db
    .select({
      id: catalogEntry.id,
      parentEntryId: catalogEntry.parentEntryId,
      code: catalogEntry.code,
      name: catalogEntry.name,
      nameDe: catalogEntry.nameDe,
      description: catalogEntry.description,
      descriptionDe: catalogEntry.descriptionDe,
      level: catalogEntry.level,
      sortOrder: catalogEntry.sortOrder,
      metadata: catalogEntry.metadata,
    })
    .from(catalogEntry)
    .where(
      and(
        eq(catalogEntry.catalogId, catalogId),
        eq(catalogEntry.status, "active"),
      ),
    )
    .orderBy(asc(catalogEntry.sortOrder), asc(catalogEntry.code))
    .limit(MAX_CATALOG_ENTRIES);
}

function title(e: EntryRow, language: ChecklistImportLanguage): string {
  return language === "de" ? (e.nameDe ?? e.name) : e.name;
}

function description(
  e: EntryRow,
  language: ChecklistImportLanguage,
): string | null {
  return language === "de" ? (e.descriptionDe ?? e.description) : e.description;
}

const IMPLEMENTATION_GROUPS = ["ig1", "ig2", "ig3"] as const;

function implementationGroups(e: EntryRow): string[] {
  const m = e.metadata;
  if (!m || typeof m !== "object") return [];
  const rec = m as Record<string, unknown>;
  return IMPLEMENTATION_GROUPS.filter(
    (g) => rec[g] === true || rec[g] === "true",
  );
}

/** Requirement = an entry without children; sections only group them. */
function childrenIndex(entries: EntryRow[]): Map<string, EntryRow[]> {
  const byParent = new Map<string, EntryRow[]>();
  for (const e of entries) {
    if (!e.parentEntryId) continue;
    const list = byParent.get(e.parentEntryId) ?? [];
    list.push(e);
    byParent.set(e.parentEntryId, list);
  }
  return byParent;
}

function leavesBelow(
  sectionId: string,
  byParent: Map<string, EntryRow[]>,
): EntryRow[] {
  const out: EntryRow[] = [];
  const stack = [...(byParent.get(sectionId) ?? [])];
  const seen = new Set<string>();
  while (stack.length > 0) {
    const e = stack.shift()!;
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    const kids = byParent.get(e.id);
    if (kids && kids.length > 0) stack.unshift(...kids);
    else out.push(e);
  }
  return out;
}

async function findAudit(id: string, orgId: string) {
  const [row] = await db
    .select({ id: audit.id })
    .from(audit)
    .where(
      and(eq(audit.id, id), eq(audit.orgId, orgId), isNull(audit.deletedAt)),
    );
  return row ?? null;
}

/** The checklist a re-import of `catalogId` adds to. */
async function previousImportChecklist(
  auditId: string,
  orgId: string,
  catalogId: string,
) {
  const [row] = await db
    .select()
    .from(auditChecklist)
    .where(
      and(
        eq(auditChecklist.auditId, auditId),
        eq(auditChecklist.orgId, orgId),
        eq(auditChecklist.sourceCatalogId, catalogId),
      ),
    )
    .orderBy(desc(auditChecklist.createdAt))
    .limit(1);
  return row ?? null;
}

const listQuerySchema = z.object({
  catalogId: z.string().guid().optional(),
  language: z.enum(CHECKLIST_IMPORT_LANGUAGES).default("de"),
});

// GET /api/v1/audit-mgmt/audits/[id]/checklists/import
//   without catalogId → { data: { catalogs: ImportableCatalog[] } }
//   with catalogId    → { data: { catalog, entries, importedEntryIds } }
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: RouteParams,
) {
  const { id } = await params;
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const query = listQuerySchema.safeParse({
    catalogId: url.searchParams.get("catalogId") ?? undefined,
    language: url.searchParams.get("language") ?? undefined,
  });
  if (!query.success) {
    return Response.json(
      { error: "Validation failed", details: query.error.flatten() },
      { status: 422 },
    );
  }

  if (!(await findAudit(id, ctx.orgId))) {
    return Response.json({ error: "Audit not found" }, { status: 404 });
  }

  const catalogs = await importableCatalogs(ctx.orgId);
  if (!query.data.catalogId) {
    return Response.json({ data: { catalogs } });
  }

  const target = catalogs.find((c) => c.id === query.data.catalogId);
  if (!target) {
    return Response.json(
      {
        error: "Catalog is not available for import in this organization",
        detailCode: "catalog_not_active",
      },
      { status: 404 },
    );
  }

  const language = query.data.language;
  const entries = await loadEntries(target.id);
  const byParent = childrenIndex(entries);
  const previous = await previousImportChecklist(id, ctx.orgId, target.id);
  const imported = previous
    ? await db
        .select({ catalogEntryId: auditChecklistItem.catalogEntryId })
        .from(auditChecklistItem)
        .where(
          and(
            eq(auditChecklistItem.checklistId, previous.id),
            eq(auditChecklistItem.orgId, ctx.orgId),
          ),
        )
    : [];

  return Response.json({
    data: {
      catalog: target,
      checklistId: previous?.id ?? null,
      entries: entries.map((e) => ({
        id: e.id,
        parentEntryId: e.parentEntryId,
        code: e.code,
        title: title(e, language),
        level: e.level,
        isSection: (byParent.get(e.id)?.length ?? 0) > 0,
        implementationGroups: implementationGroups(e),
      })),
      importedEntryIds: imported
        .map((r) => r.catalogEntryId)
        .filter((x): x is string => x !== null),
    },
  });
});

// POST /api/v1/audit-mgmt/audits/[id]/checklists/import
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const { id } = await params;
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const body = importChecklistFromCatalogSchema.safeParse(raw);
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const input = body.data;

  if (!(await findAudit(id, ctx.orgId))) {
    return Response.json({ error: "Audit not found" }, { status: 404 });
  }

  const target = (await importableCatalogs(ctx.orgId)).find(
    (c) => c.id === input.catalogId,
  );
  if (!target) {
    return Response.json(
      {
        error: "Catalog is not available for import in this organization",
        detailCode: "catalog_not_active",
      },
      { status: 422 },
    );
  }

  const entries = await loadEntries(target.id);
  const byParent = childrenIndex(entries);
  const byId = new Map(entries.map((e) => [e.id, e]));
  const isLeaf = (e: EntryRow) => (byParent.get(e.id)?.length ?? 0) === 0;

  let selected: EntryRow[];
  if (input.entryIds) {
    const unknown = input.entryIds.filter((x) => {
      const e = byId.get(x);
      return !e || !isLeaf(e);
    });
    if (unknown.length > 0) {
      return Response.json(
        {
          error: "Entries are not requirements of this catalog",
          unknownEntryIds: unknown,
        },
        { status: 422 },
      );
    }
    selected = input.entryIds.map((x) => byId.get(x)!);
  } else if (input.sectionIds) {
    const unknown = input.sectionIds.filter((x) => {
      const e = byId.get(x);
      return !e || isLeaf(e);
    });
    if (unknown.length > 0) {
      return Response.json(
        {
          error: "Entries are not sections of this catalog",
          unknownSectionIds: unknown,
        },
        { status: 422 },
      );
    }
    selected = input.sectionIds.flatMap((s) => leavesBelow(s, byParent));
  } else if (input.implementationGroup) {
    const ig = input.implementationGroup;
    selected = entries.filter(
      (e) => isLeaf(e) && implementationGroups(e).includes(ig),
    );
  } else {
    selected = entries.filter(isLeaf);
  }

  // One item per entry, in catalog order, whichever way they were chosen.
  const order = new Map(entries.map((e, i) => [e.id, i]));
  selected = [...new Map(selected.map((e) => [e.id, e])).values()].sort(
    (a, b) => order.get(a.id)! - order.get(b.id)!,
  );
  if (selected.length === 0) {
    return Response.json(
      {
        error: "The selection contains no catalog requirements",
        detailCode: "catalog_selection_empty",
      },
      { status: 422 },
    );
  }

  let existing: typeof auditChecklist.$inferSelect | null;
  if (input.checklistId) {
    const [row] = await db
      .select()
      .from(auditChecklist)
      .where(
        and(
          eq(auditChecklist.id, input.checklistId),
          eq(auditChecklist.auditId, id),
          eq(auditChecklist.orgId, ctx.orgId),
        ),
      );
    if (!row) {
      return Response.json({ error: "Checklist not found" }, { status: 404 });
    }
    existing = row;
  } else {
    existing = await previousImportChecklist(id, ctx.orgId, target.id);
  }

  const language = input.language;
  const result = await withAuditContext(ctx, async (tx) => {
    let checklist = existing;
    const checklistCreated = !checklist;
    if (!checklist) {
      // [OP-527] the default checklist name is the framework name in the
      // chosen language
      const frameworkName =
        language === "de" ? (target.nameDe ?? target.name) : target.name;
      const name =
        input.checklistName ??
        (target.version
          ? `${frameworkName} (${target.version})`
          : frameworkName);

      const [row] = await tx
        .insert(auditChecklist)
        .values({
          orgId: ctx.orgId,
          auditId: id,
          name: name.slice(0, 500),
          sourceType: "template",
          sourceCatalogId: target.id,
          totalItems: 0,
          completedItems: 0,
          createdBy: ctx.userId,
        })
        .returning();
      checklist = row!;
    }

    const [{ maxSort }] = await tx
      .select({
        maxSort: sql<number>`COALESCE(MAX(${auditChecklistItem.sortOrder}), 0)::int`,
      })
      .from(auditChecklistItem)
      .where(eq(auditChecklistItem.checklistId, checklist.id));

    const inserted = await tx
      .insert(auditChecklistItem)
      .values(
        selected.map((e, idx) => ({
          orgId: ctx.orgId,
          checklistId: checklist!.id,
          catalogEntryId: e.id,
          question: `${e.code} — ${title(e, language)}`,
          expectedEvidence: description(e, language) ?? undefined,
          criterionReference: e.code.slice(0, 200),
          sortOrder: maxSort + idx + 1,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: auditChecklistItem.id });

    const [counts] = await tx
      .select({
        total: sql<number>`COUNT(*)::int`,
        completed: sql<number>`(COUNT(*) FILTER (WHERE ${auditChecklistItem.result} IS NOT NULL))::int`,
      })
      .from(auditChecklistItem)
      .where(eq(auditChecklistItem.checklistId, checklist.id));

    const [updated] = await tx
      .update(auditChecklist)
      .set({
        totalItems: counts!.total,
        completedItems: counts!.completed,
      })
      .where(eq(auditChecklist.id, checklist.id))
      .returning();

    return {
      checklist: updated!,
      checklistCreated,
      created: inserted.length,
      skipped: selected.length - inserted.length,
    };
  });

  return Response.json(
    { data: result },
    { status: result.checklistCreated ? 201 : 200 },
  );
});
