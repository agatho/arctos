import { db, emissionActivityData, emissionSource } from "@grc/db";
import {
  EMISSION_SOURCE_ACCOUNTING_FIELDS,
  updateEmissionSourceSchema,
} from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, count, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// PATCH /api/v1/esg/carbon/sources/[id] — [OP-356] change an emission source.
// Until now a source could only be created: a typo in its name, a facility
// that moved or a source that is no longer in use stayed as entered.
//
// Rules, enforced here and not in the form:
//   * name and facility can always be changed;
//   * isActive retires a source (POST /esg/emissions refuses new activity
//     data for it, the source disappears from the entry form) or reactivates
//     it; existing activity data and its CO2e stay as they are;
//   * scope, scope 3 category, activity type and fuel decide under which
//     scope the stored CO2e is reported and which factor was applied. Once
//     the source has activity data they are fixed (409); a source entered
//     with the wrong scope is retired and recreated;
//   * a scope 3 category exists only on a scope 3 source (422).
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "esg_manager",
    "esg_contributor",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id, "id");

  const body = updateEmissionSourceSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const input = body.data;

  const [current] = await db
    .select()
    .from(emissionSource)
    .where(and(eq(emissionSource.id, id), eq(emissionSource.orgId, ctx.orgId)));
  if (!current) {
    return Response.json(
      { error: "Emission source not found" },
      { status: 404 },
    );
  }

  const changedAccounting = EMISSION_SOURCE_ACCOUNTING_FIELDS.filter(
    (field) => input[field] !== undefined && input[field] !== current[field],
  );
  if (changedAccounting.length > 0) {
    const [{ n }] = await db
      .select({ n: count() })
      .from(emissionActivityData)
      .where(
        and(
          eq(emissionActivityData.sourceId, id),
          eq(emissionActivityData.orgId, ctx.orgId),
        ),
      );
    if (n > 0) {
      return Response.json(
        {
          error:
            "The source has activity data; scope, category, activity type and fuel are fixed",
          code: "emission_source_has_activity_data",
          fields: changedAccounting,
        },
        { status: 409 },
      );
    }
  }

  const scope = input.scope ?? current.scope;
  const scope3Category =
    input.scope3Category !== undefined
      ? input.scope3Category
      : scope === 3
        ? current.scope3Category
        : null;
  if (scope !== 3 && scope3Category !== null) {
    return Response.json(
      { error: "A scope 3 category applies to scope 3 sources only" },
      { status: 422 },
    );
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(emissionSource)
      .set({
        ...input,
        scope,
        scope3Category,
      })
      .where(
        and(eq(emissionSource.id, id), eq(emissionSource.orgId, ctx.orgId)),
      )
      .returning();
    return row;
  });

  if (!updated) {
    return Response.json(
      { error: "Emission source not found" },
      { status: 404 },
    );
  }
  return Response.json({ data: updated });
});
