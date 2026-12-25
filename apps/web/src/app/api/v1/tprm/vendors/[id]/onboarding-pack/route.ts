// TPRM Overhaul: vendor onboarding pack (ZIP).

import JSZip from "jszip";
import { db, vendor } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, isNull, sql } from "drizzle-orm";
import { withAuth, withReadContext } from "@/lib/api";
import { toCsvCell } from "@/lib/import-export/csv-sanitizer";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// #S04-05 (ARCTOS-FULL-2026-08-31): the local implementation quoted
// `" , \n ;` but did not neutralize the Excel formula triggers
// `= + - @`, so free-text fields exported here executed as formulas when
// the pack was opened. Delegates to the central sanitizer; the extra `;`
// quoting is preserved so the output stays byte-compatible for German
// Excel users.
function csv(s: unknown): string {
  const cell = toCsvCell(s, ",");
  if (cell.startsWith('"')) return cell;
  return cell.includes(";") ? `"${cell.replace(/"/g, '""')}"` : cell;
}

// [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-076] Six raw queries, until
// Wave 4b six times `as any[]`. Row shapes named from the SELECT list;
// columns that the driver returns as `Date` or `string` depending on
// configuration are named as a union instead of invented.

type DueDiligenceRow = {
  id: string;
  title: string | null;
  status: string | null;
  start_date: Date | string | null;
  completed_date: Date | string | null;
  overall_score: number | string | null;
};

type ContractRow = {
  id: string;
  title: string | null;
  contract_type: string | null;
  status: string | null;
  start_date: Date | string | null;
  end_date: Date | string | null;
  value_amount: number | string | null;
  value_currency: string | null;
};

type ScorecardRow = {
  id: string;
  scoring_period: Date | string | null;
  overall_score: number | string | null;
  quality_score: number | string | null;
  sla_score: number | string | null;
  security_score: number | string | null;
  financial_score: number | string | null;
};

type SubProcessorRow = {
  id: string;
  sub_processor_name: string | null;
  country: string | null;
  services_provided: string | null;
  status: string | null;
};

type LksgRow = {
  id: string;
  assessment_date: Date | string | null;
  status: string | null;
  risk_categories: string[] | string | null;
};

type SignOffRow = {
  signer_role: string;
  signoff_type: string;
  signed_at: Date | string | null;
  comments: string | null;
  chain_hash: string | null;
};

export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "vendor_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const m = await requireModule("tprm", ctx.orgId, req.method);
  if (m) return m;

  const { id } = await params;
  const [v] = await db
    .select()
    .from(vendor)
    .where(
      and(
        eq(vendor.id, id),
        eq(vendor.orgId, ctx.orgId),
        isNull(vendor.deletedAt),
      ),
    );
  if (!v) return Response.json({ error: "Vendor not found" }, { status: 404 });

  // [OP-462] Five of these six queries named columns their tables do not
  // have, so every pack request failed. Each query now reads the real
  // columns under the names the CSV writers below expect:
  //   vendor_due_diligence  sent_at/completed_at/risk_score as start_date/
  //                         completed_date/overall_score; it has no title, so
  //                         title is NULL.
  //   contract              effective_date/expiration_date/total_value/
  //                         currency as start_date/end_date/value_amount/
  //                         value_currency.
  //   vendor_scorecard      computed_at as scoring_period; the dimension
  //                         scores live in dimension_scores (sla_compliance,
  //                         security_posture, financial_stability). There is
  //                         no quality dimension, so quality_score is NULL.
  //   vendor_sub_processor  name/hosting_country/service_description/
  //                         approval_status.
  //   lksg_assessment       risk_areas (JSON) as risk_categories text.
  const data = await withReadContext(ctx, async (tx) => {
    const dd = (await tx.execute(sql`
      SELECT dd.id, NULL::text AS title, dd.status,
             dd.sent_at AS start_date, dd.completed_at AS completed_date,
             dd.risk_score AS overall_score
      FROM vendor_due_diligence dd
      WHERE dd.vendor_id = ${id}
      ORDER BY dd.sent_at DESC NULLS LAST
    `)) as unknown as DueDiligenceRow[];

    const contracts = (await tx.execute(sql`
      SELECT id, title, contract_type, status,
             effective_date AS start_date, expiration_date AS end_date,
             total_value AS value_amount, currency AS value_currency
      FROM contract
      WHERE vendor_id = ${id} AND deleted_at IS NULL
    `)) as unknown as ContractRow[];

    const scorecards = (await tx.execute(sql`
      SELECT id, computed_at AS scoring_period, overall_score,
             NULL::numeric AS quality_score,
             (dimension_scores->>'sla_compliance')::numeric AS sla_score,
             (dimension_scores->>'security_posture')::numeric AS security_score,
             (dimension_scores->>'financial_stability')::numeric AS financial_score
      FROM vendor_scorecard
      WHERE vendor_id = ${id}
      ORDER BY computed_at DESC
      LIMIT 12
    `)) as unknown as ScorecardRow[];

    const subProcessors = (await tx.execute(sql`
      SELECT id, name AS sub_processor_name, hosting_country AS country,
             service_description AS services_provided,
             approval_status AS status
      FROM vendor_sub_processor
      WHERE vendor_id = ${id}
    `)) as unknown as SubProcessorRow[];

    const lksg = (await tx.execute(sql`
      SELECT id, assessment_date, status, risk_areas::text AS risk_categories
      FROM lksg_assessment
      WHERE vendor_id = ${id}
    `)) as unknown as LksgRow[];

    const signOffs = (await tx.execute(sql`
      SELECT signer_role, signoff_type, signed_at, comments, chain_hash
      FROM vendor_sign_off
      WHERE vendor_id = ${id}
      ORDER BY signed_at
    `)) as unknown as SignOffRow[];

    return { dd, contracts, scorecards, subProcessors, lksg, signOffs };
  });

  const zip = new JSZip();

  zip.file(
    "README.txt",
    [
      `ARCTOS Vendor Onboarding Pack`,
      `Generated: ${new Date().toISOString()}`,
      `Vendor: ${v.name}`,
      `Legal name: ${v.legalName ?? "—"}`,
      `Tier: ${v.tier}`,
      `Status: ${v.status}`,
      `Country: ${v.country ?? "—"}`,
      `DORA critical-ICT: ${v.doraCriticalIct ? "YES" : "no"}`,
      `LkSG tier-1: ${v.lksgTier1 ? "YES" : "no"}`,
      `Designation rationale: ${v.designationRationale ?? "—"}`,
      ``,
      `Contents:`,
      `- due-diligence.csv (${data.dd.length})`,
      `- contracts.csv (${data.contracts.length})`,
      `- scorecards.csv (${data.scorecards.length})`,
      `- sub-processors.csv (${data.subProcessors.length})`,
      `- lksg-assessments.csv (${data.lksg.length})`,
      `- sign-off-chain.txt (${data.signOffs.length})`,
    ].join("\n"),
  );

  zip.file(
    "due-diligence.csv",
    [
      "ID,Title,Status,Start,Completed,Score",
      ...data.dd.map((d) =>
        [
          csv(d.id),
          csv(d.title),
          csv(d.status),
          csv(d.start_date),
          csv(d.completed_date),
          csv(d.overall_score),
        ].join(","),
      ),
    ].join("\n"),
  );

  zip.file(
    "contracts.csv",
    [
      "ID,Title,Type,Status,Start,End,Value,Currency",
      ...data.contracts.map((c) =>
        [
          csv(c.id),
          csv(c.title),
          csv(c.contract_type),
          csv(c.status),
          csv(c.start_date),
          csv(c.end_date),
          csv(c.value_amount),
          csv(c.value_currency),
        ].join(","),
      ),
    ].join("\n"),
  );

  zip.file(
    "scorecards.csv",
    [
      "Period,Overall,Quality,SLA,Security,Financial",
      ...data.scorecards.map((s) =>
        [
          csv(s.scoring_period),
          csv(s.overall_score),
          csv(s.quality_score),
          csv(s.sla_score),
          csv(s.security_score),
          csv(s.financial_score),
        ].join(","),
      ),
    ].join("\n"),
  );

  zip.file(
    "sub-processors.csv",
    [
      "Name,Country,Services,Status",
      ...data.subProcessors.map((s) =>
        [
          csv(s.sub_processor_name),
          csv(s.country),
          csv(s.services_provided),
          csv(s.status),
        ].join(","),
      ),
    ].join("\n"),
  );

  zip.file(
    "lksg-assessments.csv",
    [
      "AssessmentDate,Status,RiskCategories",
      ...data.lksg.map((l) =>
        [csv(l.assessment_date), csv(l.status), csv(l.risk_categories)].join(
          ",",
        ),
      ),
    ].join("\n"),
  );

  zip.file(
    "sign-off-chain.txt",
    data.signOffs
      .map(
        (s) =>
          `${s.signed_at}  ${s.signoff_type.padEnd(12)} ${s.signer_role.padEnd(20)} chain:${s.chain_hash?.slice(0, 16) ?? ""}\n${s.comments ?? ""}`,
      )
      .join("\n\n"),
  );

  const buf = await zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
  });
  const slug = v.name.replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 50);

  return new Response(
    new Blob([buf as BlobPart], { type: "application/zip" }),
    {
      status: 200,
      headers: {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="vendor-pack-${slug}-${Date.now()}.zip"`,
      },
    },
  );
});
