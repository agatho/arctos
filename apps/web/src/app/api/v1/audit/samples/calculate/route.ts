import { requireModule } from "@grc/auth";
import {
  calculateAttributeSampleSize,
  calculateSampleSizeSchema,
  SampleSizeError,
} from "@grc/shared";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-472] POST /api/v1/audit/samples/calculate — the sample-size calculator
// of the sampling page. Attribute sampling: population, confidence level,
// tolerable and expected deviation rate in, the required sample size and the
// number of deviations it tolerates out. Nothing is stored; POST because the
// parameters are a calculation input, not a resource filter.

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = calculateSampleSizeSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  try {
    const result = calculateAttributeSampleSize(body.data);
    return Response.json({ data: { ...body.data, ...result } });
  } catch (err) {
    if (err instanceof SampleSizeError) {
      return Response.json({ error: err.message }, { status: 422 });
    }
    throw err;
  }
});
