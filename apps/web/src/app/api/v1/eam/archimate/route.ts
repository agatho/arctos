// [OP-395] ArchiMate Open Exchange Format for the EAM module.
//
// The import page offered an ArchiMate import, a CSV import and an ArchiMate
// export; none of the three had a route behind it, the buttons did nothing.
//
// GET  /api/v1/eam/archimate — the organisation's elements and
//      relationships as an exchange file (download).
// POST /api/v1/eam/archimate — reads an exchange file. With dryRun it only
//      reports what it would do. Otherwise it creates the elements, reusing
//      one that an earlier import (metadata.archimateId) or an export of
//      this organisation (identifier id-<uuid>) already brought in, and the
//      relationships that do not exist yet, in one transaction.

import {
  db,
  architectureElement,
  architectureRelationship,
  organization,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { buildArchimateExchange, parseArchimateExchange } from "@grc/shared";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { withAuditContext, withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { pgArray } from "../../_lib/pg-array";

const MAX_ELEMENTS = 5000;
const MAX_RELATIONSHIPS = 20000;

const importSchema = z.object({
  xml: z.string().min(1).max(10_000_000),
  dryRun: z.boolean().default(false),
});

const UUID_IDENT =
  /^id-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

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

  const [org] = await db
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, ctx.orgId));
  const elements = await db
    .select({
      id: architectureElement.id,
      name: architectureElement.name,
      type: architectureElement.type,
      description: architectureElement.description,
    })
    .from(architectureElement)
    .where(eq(architectureElement.orgId, ctx.orgId))
    .orderBy(architectureElement.name);
  const relationships = await db
    .select({
      id: architectureRelationship.id,
      sourceId: architectureRelationship.sourceId,
      targetId: architectureRelationship.targetId,
      type: architectureRelationship.relationshipType,
    })
    .from(architectureRelationship)
    .where(eq(architectureRelationship.orgId, ctx.orgId));

  const { xml, skippedElements, skippedRelationships } = buildArchimateExchange(
    {
      modelName: org?.name ?? "Architecture",
      elements,
      relationships,
    },
  );
  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="architecture.archimate.xml"`,
      "X-Skipped-Elements": String(skippedElements),
      "X-Skipped-Relationships": String(skippedRelationships),
    },
  });
});

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("eam", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = importSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  let model: ReturnType<typeof parseArchimateExchange>;
  try {
    model = parseArchimateExchange(body.data.xml);
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Unreadable model" },
      { status: 422 },
    );
  }
  if (
    model.elements.length > MAX_ELEMENTS ||
    model.relationships.length > MAX_RELATIONSHIPS
  ) {
    return Response.json(
      {
        error: `At most ${MAX_ELEMENTS} elements and ${MAX_RELATIONSHIPS} relationships per import`,
      },
      { status: 422 },
    );
  }

  // Elements this organisation already holds for an identifier.
  const identifiers = model.elements.map((e) => e.identifier);
  const ownIds = identifiers
    .map((i) => UUID_IDENT.exec(i)?.[1])
    .filter((v): v is string => Boolean(v));
  const existing = new Map<string, string>();
  if (identifiers.length > 0) {
    const byArchimateId = await db
      .select({
        id: architectureElement.id,
        archimateId: sql<string>`${architectureElement.metadata}->>'archimateId'`,
      })
      .from(architectureElement)
      .where(
        and(
          eq(architectureElement.orgId, ctx.orgId),
          sql`${architectureElement.metadata}->>'archimateId' = ANY(${pgArray(identifiers, "text[]")})`,
        ),
      );
    for (const row of byArchimateId) existing.set(row.archimateId, row.id);
    if (ownIds.length > 0) {
      const byId = await db
        .select({ id: architectureElement.id })
        .from(architectureElement)
        .where(
          and(
            eq(architectureElement.orgId, ctx.orgId),
            inArray(architectureElement.id, ownIds),
          ),
        );
      for (const row of byId) existing.set(`id-${row.id}`, row.id);
    }
  }

  const toCreate = model.elements.filter((e) => !existing.has(e.identifier));
  const summary = {
    elementsCreated: toCreate.length,
    elementsReused: model.elements.length - toCreate.length,
    relationshipsCreated: 0,
    relationshipsExisting: 0,
    skippedElementTypes: model.skippedElementTypes,
    skippedRelationships: model.skippedRelationships,
  };

  if (body.data.dryRun) {
    // Relationships between reused elements may already exist; the dry run
    // counts every one it read as new unless both ends are reused.
    summary.relationshipsCreated = model.relationships.length;
    return Response.json({ data: { ...summary, dryRun: true } });
  }

  await withAuditContext(ctx, async (tx) => {
    const idOf = new Map(existing);
    for (let i = 0; i < toCreate.length; i += 500) {
      const batch = toCreate.slice(i, i + 500);
      const rows = await tx
        .insert(architectureElement)
        .values(
          batch.map((e) => ({
            orgId: ctx.orgId,
            name: e.name,
            description: e.description,
            layer: e.layer,
            type: e.type as typeof architectureElement.$inferInsert.type,
            metadata: { archimateId: e.identifier },
            createdBy: ctx.userId,
          })),
        )
        .returning({ id: architectureElement.id });
      rows.forEach((r, j) => idOf.set(batch[j]!.identifier, r.id));
    }

    const ids = [...new Set(idOf.values())];
    const present = new Set<string>();
    if (ids.length > 0) {
      const rels = await tx
        .select({
          sourceId: architectureRelationship.sourceId,
          targetId: architectureRelationship.targetId,
          type: architectureRelationship.relationshipType,
        })
        .from(architectureRelationship)
        .where(
          and(
            eq(architectureRelationship.orgId, ctx.orgId),
            inArray(architectureRelationship.sourceId, ids),
          ),
        );
      for (const r of rels)
        present.add(`${r.sourceId}|${r.type}|${r.targetId}`);
    }

    const newRels: Array<typeof architectureRelationship.$inferInsert> = [];
    for (const r of model.relationships) {
      const sourceId = idOf.get(r.sourceIdentifier)!;
      const targetId = idOf.get(r.targetIdentifier)!;
      const key = `${sourceId}|${r.type}|${targetId}`;
      if (present.has(key)) {
        summary.relationshipsExisting += 1;
        continue;
      }
      present.add(key);
      newRels.push({
        orgId: ctx.orgId,
        sourceId,
        targetId,
        relationshipType:
          r.type as typeof architectureRelationship.$inferInsert.relationshipType,
        createdBy: ctx.userId,
      });
    }
    for (let i = 0; i < newRels.length; i += 1000) {
      await tx
        .insert(architectureRelationship)
        .values(newRels.slice(i, i + 1000));
    }
    summary.relationshipsCreated = newRels.length;
  });

  return Response.json(
    { data: { ...summary, dryRun: false } },
    { status: 201 },
  );
});
