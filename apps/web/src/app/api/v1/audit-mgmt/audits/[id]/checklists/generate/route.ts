import {
  db,
  auditChecklist,
  auditChecklistItem,
  audit,
  control,
  catalogEntry,
  orgActiveCatalog,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, isNull, inArray, asc, sql as dsql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { organisationLocale } from "@/lib/output-locale";
import { outputTranslator } from "@/lib/output-i18n";

type RouteParams = { params: Promise<{ id: string }> };

// POST /api/v1/audit-mgmt/audits/[id]/checklists/generate
// Generate a checklist from items in scope.
//
// Body (optional): { catalogId?: string }
//   - If `catalogId` is provided: generate ONLY from that catalog's entries
//     (requires the catalog to be active on the org). Enables targeted
//     dropdown picks like "ISO 27001 Annex A" in the Audit-Checklist UI.
//   - Without `catalogId`: legacy behaviour -- prefer org-owned `control`
//     rows, fall back to catalog_entry rows across ALL active control
//     catalogs.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const { id } = await params;
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  // [OP-532] Generated questions are records every member reads: the
  // organisation's default language (`serverOutput.records.audit`).
  const recordText = outputTranslator(
    await organisationLocale(ctx.orgId),
    "serverOutput.records.audit",
  );

  // Optional body — tolerate empty body for backwards compatibility.
  //   { catalogId?: string,
  //     implementationGroup?: "ig1" | "ig2" | "ig3"  // only meaningful for CIS
  //   }
  let targetCatalogId: string | undefined;
  let implementationGroup: "ig1" | "ig2" | "ig3" | undefined;
  try {
    const raw = await req.text();
    if (raw && raw.trim().length > 0) {
      const body = JSON.parse(raw);
      if (typeof body?.catalogId === "string" && body.catalogId.length > 0) {
        targetCatalogId = body.catalogId;
      }
      if (
        body?.implementationGroup === "ig1" ||
        body?.implementationGroup === "ig2" ||
        body?.implementationGroup === "ig3"
      ) {
        implementationGroup = body.implementationGroup;
      }
    }
  } catch {
    // Invalid JSON body -- ignore and use legacy behaviour.
  }

  // Get the audit
  const [existing] = await db
    .select()
    .from(audit)
    .where(
      and(
        eq(audit.id, id),
        eq(audit.orgId, ctx.orgId),
        isNull(audit.deletedAt),
      ),
    );

  if (!existing) {
    return Response.json({ error: "Audit not found" }, { status: 404 });
  }

  type Item = {
    controlId: string | null;
    title: string;
    description: string | null;
    criterionReference: string | null; // e.g. "CIS v8 · CIS-06.3", "ISO 27002 A.5.1"
    source: "control" | "catalog_entry";
  };
  const items: Item[] = [];

  // Branch A: Specific catalog picked in the UI -- bypass controls, only
  // generate from the targeted catalog's entries (and only if the org has
  // it activated, to prevent cross-tenant abuse).
  if (targetCatalogId) {
    const [activation] = await db
      .select({ catalogId: orgActiveCatalog.catalogId })
      .from(orgActiveCatalog)
      .where(
        and(
          eq(orgActiveCatalog.orgId, ctx.orgId),
          eq(orgActiveCatalog.catalogType, "control"),
          eq(orgActiveCatalog.catalogId, targetCatalogId),
        ),
      );
    if (!activation) {
      return Response.json(
        {
          error: "Catalog is not activated on this organization",
          detailCode: "catalog_not_active",
        },
        { status: 422 },
      );
    }
    // IG filter: only level-1 safeguards whose metadata.{ig}=true.
    // Level-0 controls are by definition cross-IG (headers) and are not
    // emitted as a separate checklist item when an IG is selected —
    // otherwise we would have 18 additional vague "Implemented?" questions.
    const igPredicate = implementationGroup
      ? and(
          eq(catalogEntry.level, 1),
          dsql`${catalogEntry.metadata} ->> ${implementationGroup} = 'true'`,
        )
      : undefined;

    // Fetch the catalogue source for the criterion prefix (e.g. "CIS v8")
    const [targetCatalog] = await db
      .select({ source: orgActiveCatalog.catalogId })
      .from(orgActiveCatalog)
      .where(
        and(
          eq(orgActiveCatalog.orgId, ctx.orgId),
          eq(orgActiveCatalog.catalogId, targetCatalogId),
        ),
      )
      .limit(1);
    const catPrefix = targetCatalog ? "" : "";
    void catPrefix; // kept for symmetry — criterion_reference nutzt e.code

    const entries = await db
      .select({
        id: catalogEntry.id,
        code: catalogEntry.code,
        name: catalogEntry.name,
        nameDe: catalogEntry.nameDe,
        description: catalogEntry.description,
        descriptionDe: catalogEntry.descriptionDe,
      })
      .from(catalogEntry)
      .where(
        and(
          eq(catalogEntry.catalogId, targetCatalogId),
          eq(catalogEntry.status, "active"),
          ...(igPredicate ? [igPredicate] : []),
        ),
      )
      .orderBy(asc(catalogEntry.sortOrder))
      .limit(500);
    for (const e of entries) {
      const title = `${e.code} — ${e.nameDe ?? e.name}`;
      items.push({
        controlId: null,
        title,
        description: e.descriptionDe ?? e.description,
        criterionReference: e.code,
        source: "catalog_entry",
      });
    }
  } else {
    // Branch B: Legacy behaviour -- prefer org-owned controls, fall back
    // to catalog entries across all active control catalogs.
    const controls = await db
      .select({
        id: control.id,
        title: control.title,
        description: control.description,
      })
      .from(control)
      .where(and(eq(control.orgId, ctx.orgId), isNull(control.deletedAt)))
      .limit(200);
    for (const c of controls) {
      items.push({
        controlId: c.id,
        title: c.title,
        description: c.description,
        criterionReference: null, // No external criterion — own control
        source: "control",
      });
    }
    if (items.length === 0) {
      const activeCatalogs = await db
        .select({ catalogId: orgActiveCatalog.catalogId })
        .from(orgActiveCatalog)
        .where(
          and(
            eq(orgActiveCatalog.orgId, ctx.orgId),
            eq(orgActiveCatalog.catalogType, "control"),
          ),
        );

      if (activeCatalogs.length > 0) {
        const catalogIds = activeCatalogs.map((c) => c.catalogId);
        const entries = await db
          .select({
            id: catalogEntry.id,
            code: catalogEntry.code,
            name: catalogEntry.name,
            nameDe: catalogEntry.nameDe,
            description: catalogEntry.description,
            descriptionDe: catalogEntry.descriptionDe,
          })
          .from(catalogEntry)
          .where(
            and(
              inArray(catalogEntry.catalogId, catalogIds),
              eq(catalogEntry.status, "active"),
            ),
          )
          .orderBy(asc(catalogEntry.sortOrder))
          .limit(500);

        for (const e of entries) {
          const title = `${e.code} — ${e.nameDe ?? e.name}`;
          items.push({
            controlId: null,
            title,
            description: e.descriptionDe ?? e.description,
            criterionReference: e.code,
            source: "catalog_entry",
          });
        }
      }
    }
  }

  if (items.length === 0) {
    return Response.json(
      {
        error:
          "No controls or active catalog entries in scope. Activate a control catalog (e.g. ISO 27001 Annex A) on this organization or add controls before generating a checklist.",
        detailCode: "no_controls_in_scope",
      },
      { status: 422 },
    );
  }

  const igSuffix = implementationGroup
    ? ` · ${implementationGroup.toUpperCase()}`
    : "";
  const created = await withAuditContext(ctx, async (tx) => {
    const [checklist] = await tx
      .insert(auditChecklist)
      .values({
        orgId: ctx.orgId,
        auditId: id,
        name: `Auto-generated Checklist - ${existing.title}${igSuffix}`,
        sourceType: "auto_controls",
        totalItems: items.length,
        completedItems: 0,
        createdBy: ctx.userId,
      })
      .returning();

    const rows = items.map((item, idx) => ({
      orgId: ctx.orgId,
      checklistId: checklist.id,
      controlId: item.controlId,
      question: recordText("checklistQuestion", { title: item.title }),
      expectedEvidence: item.description
        ? item.description.substring(0, 200)
        : undefined,
      criterionReference: item.criterionReference ?? undefined,
      sortOrder: idx + 1,
    }));

    const createdItems = await tx
      .insert(auditChecklistItem)
      .values(rows)
      .returning();

    return {
      checklist,
      itemCount: createdItems.length,
    };
  });

  return Response.json({ data: created }, { status: 201 });
});
