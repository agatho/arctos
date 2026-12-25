// POST /api/v1/portal/report/:orgCode — Submit whistleblower report (public, no auth)
// GET  /api/v1/portal/report/:orgCode — Load org info for report form

import { resolveOrgByCode } from "@grc/auth/anonymous-token";
import { submitReportSchema } from "@grc/shared";
import { withErrorHandler } from "@/lib/api-wrapper";
import { submitWhistleblowingReport } from "@/lib/whistleblowing-intake";

interface RouteParams {
  params: Promise<{ orgCode: string }>;
}

// GET — Org info for report form
export const GET = withErrorHandler(async function GET(
  _req: Request,
  { params }: RouteParams,
) {
  const { orgCode } = await params;

  // #WP3-S02-05 — `organization` is FORCE-RLS and this endpoint is anonymous by
  // design (HinSchG §16: requiring a session would identify the reporter). A
  // context-free read under `grc_app` returned 0 rows, so the legally mandated
  // reporting channel answered "Organization not found" for every valid org
  // code. Resolve through the narrow SECURITY DEFINER helper (migration 0412).
  const org = await resolveOrgByCode(orgCode);

  if (!org) {
    return Response.json({ error: "Organization not found" }, { status: 404 });
  }

  return Response.json({
    data: {
      orgId: org.id,
      orgName: org.name,
      orgCode,
      categories: [
        "fraud",
        "corruption",
        "discrimination",
        "privacy",
        "environmental",
        "health_safety",
        "other",
      ],
    },
  });
});

// POST — Submit report
// [OP-400] The intake itself lives in lib/whistleblowing-intake.ts, shared
// with /api/v1/whistleblowing/intake/submit.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const { orgCode } = await params;
  const body = submitReportSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const ip =
    req.headers.get("x-forwarded-for") ||
    req.headers.get("x-real-ip") ||
    "unknown";
  const result = await submitWhistleblowingReport(orgCode, body.data, ip);
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: result.status });
  }
  return Response.json(
    {
      data: {
        mailboxToken: result.mailboxToken,
        caseNumber: result.caseNumber,
        tokenExpiresAt: result.tokenExpiresAt.toISOString(),
      },
    },
    { status: 201 },
  );
});
