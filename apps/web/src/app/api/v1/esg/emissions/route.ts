import {
  db,
  emissionActivityData,
  emissionFactor,
  emissionSource,
  organization,
} from "@grc/db";
import { createActivityDataSchema, esgEmissionsQuerySchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, asc, desc, eq, gte, isNull, lte, or, sql } from "drizzle-orm";
import { withAuth, withAuditContext, searchParamsToObject } from "@/lib/api";
import {
  buildEmissionsOverview,
  factorUnitSuffix,
  type EmissionActivityRow,
} from "@/lib/esg-emissions";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// /api/v1/esg/emissions — [OP-473] GHG inventory on top of the carbon
// accounting tables (emission_source + emission_activity_data, CO2e computed
// by the `compute_co2e` trigger from emission_factor).
//
// GET  ?year=YYYY — activity data of the year, split into scope 1, scope 2
//      (location- and market-based) and scope 3, with totals for the year
//      and, where data exists, for the previous year. Default: current year.
// POST — record activity data for one emission source. Without an explicit
//      emissionFactorId the factor is resolved from the library: same
//      activity type, fuel and unit as the source, valid in or before the
//      year of the period, the org's own custom factors first, then the
//      org's country, then the EU average, newest first. When no factor
//      matches, the row is stored without CO2e and `factorResolved` is false.

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const query = esgEmissionsQuerySchema.safeParse(
    searchParamsToObject(new URL(req.url).searchParams),
  );
  if (!query.success) {
    return Response.json(
      { error: "Validation failed", details: query.error.flatten() },
      { status: 422 },
    );
  }
  const year = query.data.year ?? new Date().getFullYear();

  const rows: EmissionActivityRow[] = await db
    .select({
      id: emissionActivityData.id,
      sourceId: emissionActivityData.sourceId,
      scope: emissionSource.scope,
      scope3Category: emissionSource.scope3Category,
      sourceName: emissionSource.sourceName,
      facilityName: emissionSource.facilityName,
      periodStart: emissionActivityData.reportingPeriodStart,
      periodEnd: emissionActivityData.reportingPeriodEnd,
      quantity: emissionActivityData.quantity,
      unit: emissionActivityData.unit,
      dataQuality: emissionActivityData.dataQuality,
      evidenceReference: emissionActivityData.evidenceReference,
      computationMethod: emissionActivityData.computationMethod,
      co2eTonnes: emissionActivityData.computedCo2eTonnes,
      factorValue: emissionFactor.co2eFactor,
      factorUnit: emissionFactor.unit,
      factorSource: emissionFactor.factorSource,
    })
    .from(emissionActivityData)
    .innerJoin(
      emissionSource,
      eq(emissionActivityData.sourceId, emissionSource.id),
    )
    .leftJoin(
      emissionFactor,
      eq(emissionActivityData.emissionFactorId, emissionFactor.id),
    )
    .where(
      and(
        eq(emissionActivityData.orgId, ctx.orgId),
        gte(emissionActivityData.reportingPeriodStart, `${year - 1}-01-01`),
        lte(emissionActivityData.reportingPeriodStart, `${year}-12-31`),
      ),
    )
    .orderBy(
      asc(emissionSource.scope),
      asc(emissionSource.sourceName),
      asc(emissionActivityData.reportingPeriodStart),
    );

  return Response.json({ data: buildEmissionsOverview(rows, year) });
});

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "esg_manager",
    "esg_contributor",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createActivityDataSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const input = body.data;
  if (input.reportingPeriodEnd < input.reportingPeriodStart) {
    return Response.json(
      { error: "reportingPeriodEnd must not be before reportingPeriodStart" },
      { status: 422 },
    );
  }

  const [source] = await db
    .select()
    .from(emissionSource)
    .where(
      and(
        eq(emissionSource.id, input.sourceId),
        eq(emissionSource.orgId, ctx.orgId),
      ),
    );
  if (!source) {
    return Response.json(
      { error: "Emission source not found" },
      { status: 404 },
    );
  }
  if (!source.isActive) {
    return Response.json(
      { error: "Emission source is inactive" },
      { status: 422 },
    );
  }
  if (input.computationMethod === "market_based" && source.scope !== 2) {
    return Response.json(
      { error: "Market-based accounting applies to scope 2 sources only" },
      { status: 422 },
    );
  }
  const computationMethod =
    source.scope === 2 ? (input.computationMethod ?? "location_based") : null;

  const visibleFactor = or(
    isNull(emissionFactor.orgId),
    eq(emissionFactor.orgId, ctx.orgId),
  );

  let factor: typeof emissionFactor.$inferSelect | undefined;
  if (input.emissionFactorId) {
    [factor] = await db
      .select()
      .from(emissionFactor)
      .where(and(eq(emissionFactor.id, input.emissionFactorId), visibleFactor));
    if (!factor) {
      return Response.json(
        { error: "Emission factor not found" },
        { status: 422 },
      );
    }
  } else {
    const [org] = await db
      .select({ countryCode: organization.countryCode })
      .from(organization)
      .where(eq(organization.id, ctx.orgId));
    const country = org?.countryCode?.toUpperCase() ?? null;
    const periodYear = Number(input.reportingPeriodStart.slice(0, 4));
    const unitPattern = `%/${factorUnitSuffix(input.unit)}`;
    [factor] = await db
      .select()
      .from(emissionFactor)
      .where(
        and(
          visibleFactor,
          eq(emissionFactor.activityType, source.sourceType),
          source.fuelType
            ? eq(emissionFactor.fuelType, source.fuelType)
            : isNull(emissionFactor.fuelType),
          sql`${emissionFactor.unit} LIKE ${unitPattern}`,
          lte(emissionFactor.validYear, periodYear),
        ),
      )
      .orderBy(
        sql`CASE WHEN ${emissionFactor.orgId} IS NOT NULL THEN 0 ELSE 1 END`,
        sql`CASE WHEN ${emissionFactor.country} = ${country} THEN 0 WHEN ${emissionFactor.country} = ${"EU"} THEN 1 ELSE 2 END`,
        desc(emissionFactor.validYear),
      )
      .limit(1);
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(emissionActivityData)
      .values({
        orgId: ctx.orgId,
        sourceId: source.id,
        reportingPeriodStart: input.reportingPeriodStart,
        reportingPeriodEnd: input.reportingPeriodEnd,
        quantity: String(input.quantity),
        unit: input.unit,
        dataQuality: input.dataQuality,
        evidenceReference: input.evidenceReference,
        emissionFactorId: factor?.id ?? null,
        computationMethod,
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });

  return Response.json(
    {
      data: {
        ...created,
        factorResolved: Boolean(factor),
        emissionFactor: factor
          ? {
              id: factor.id,
              factorSource: factor.factorSource,
              unit: factor.unit,
              co2eFactor: factor.co2eFactor,
              validYear: factor.validYear,
              country: factor.country,
            }
          : null,
      },
    },
    { status: 201 },
  );
});
