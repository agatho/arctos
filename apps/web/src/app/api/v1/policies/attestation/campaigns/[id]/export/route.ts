import {
  db,
  attestationCampaign,
  attestationResponse,
  control,
  organization,
  user,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, asc, eq, inArray } from "drizzle-orm";
import { attestationExportQuerySchema } from "@grc/shared";
import { resolveTimeZone } from "@grc/shared/locales";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import { clientIpForAudit, logExportOrThrow } from "@/lib/export-audit";
import { renderStructuredPdfResponse } from "@/lib/pdf";
import { resolveOutputLocale } from "@/lib/output-locale";
import { listedCampaign } from "@/lib/policy-attestation";
import { notFound } from "@/lib/route-responses";
import {
  attestationReportFileStem,
  buildAttestationCsv,
  buildAttestationPdfReport,
  type AttestationReportData,
} from "@/lib/attestation-report";

// [OP-487] GET /api/v1/policies/attestation/campaigns/:id/export
//   ?format=csv|pdf&lang=de|en
//
// The results of a campaign for the audit file: every user with the answer,
// the reason of a decline and the time. Recorded in data_export_log before
// the file leaves — the list names people.
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "dpo",
    "compliance_officer",
    "auditor",
    "ciso",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("dms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const query = attestationExportQuerySchema.safeParse(
    Object.fromEntries(new URL(req.url).searchParams),
  );
  if (!query.success) {
    return Response.json(
      { error: "Validation failed", details: query.error.flatten() },
      { status: 422 },
    );
  }
  const { format } = query.data;
  // [OP-497] lang param, else the requester's stored language, else org default.
  const lang = query.data.lang ?? (await resolveOutputLocale(null, ctx));

  const [campaign] = await db
    .select()
    .from(attestationCampaign)
    .where(
      and(
        eq(attestationCampaign.id, id),
        eq(attestationCampaign.orgId, ctx.orgId),
        listedCampaign,
      ),
    );
  if (!campaign) return notFound("Attestation campaign");

  const [org] = await db
    .select({ name: organization.name, timeZone: organization.timeZone })
    .from(organization)
    .where(eq(organization.id, ctx.orgId));
  const responses = await db
    .select({
      userName: user.name,
      userEmail: user.email,
      response: attestationResponse.response,
      comment: attestationResponse.comment,
      attestedAt: attestationResponse.attestedAt,
    })
    .from(attestationResponse)
    .leftJoin(user, eq(attestationResponse.userId, user.id))
    .where(eq(attestationResponse.campaignId, id))
    .orderBy(asc(user.name));
  const controls =
    campaign.controlIds.length === 0
      ? []
      : await db
          .select({ title: control.title })
          .from(control)
          .where(
            and(
              eq(control.orgId, ctx.orgId),
              inArray(control.id, campaign.controlIds),
            ),
          )
          .orderBy(asc(control.title));

  const data: AttestationReportData = {
    orgName: org?.name ?? "",
    timeZone: resolveTimeZone(org?.timeZone),
    campaign,
    controls,
    responses,
  };
  const stem = attestationReportFileStem(campaign.name);

  await logExportOrThrow({
    orgId: ctx.orgId,
    userId: ctx.userId,
    exportType: format === "pdf" ? "pdf_report" : "csv_export",
    entityType: "attestation_campaign",
    description: `Attestation campaign results (${campaign.name})`,
    recordCount: responses.length,
    containsPersonalData: true,
    fileName: `${stem}.${format}`,
    ipAddress: clientIpForAudit(req),
  });

  if (format === "pdf") {
    return renderStructuredPdfResponse(
      buildAttestationPdfReport(data, lang),
      stem,
    );
  }
  return new Response(buildAttestationCsv(data, lang), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${stem}.csv"`,
    },
  });
});
