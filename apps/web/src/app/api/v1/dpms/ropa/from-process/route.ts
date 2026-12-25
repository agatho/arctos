// POST /api/v1/dpms/ropa/from-process
//
// Sprint 3.1: Bootstrap endpoint. Creates a RoPA draft entry from
// an existing BPM process. Goal: the process owner does not have to enter
// all fields manually -- title + description are taken over from the
// process, the DPIA flag is preset if the process metadata is relevant.
//
// Body: { processId: uuid, legalBasis: enum }

import { db, ropaEntry, process as processTable } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { z } from "zod";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { organisationLocale } from "@/lib/output-locale";
import { outputTranslator } from "@/lib/output-i18n";

const bodySchema = z.object({
  processId: z.string().guid(),
  legalBasis: z.enum([
    "consent",
    "contract",
    "legal_obligation",
    "vital_interest",
    "public_interest",
    "legitimate_interest",
  ]),
  legalBasisDetail: z.string().max(2000).optional(),
});

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "dpo", "process_owner", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("dpms", ctx.orgId, "POST");
  if (moduleCheck) return moduleCheck;

  const body = await req.json();
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 },
    );
  }

  // Load process
  const [proc] = await db
    .select()
    .from(processTable)
    .where(
      and(
        eq(processTable.id, parsed.data.processId),
        eq(processTable.orgId, ctx.orgId),
      ),
    );
  if (!proc) {
    return Response.json(
      {
        error: "Process not found in BPM module",
        hint: "Make sure the process exists in the Processes area.",
      },
      { status: 404 },
    );
  }

  // Duplicate check: is there already a RoPA that has this process name as its title?
  const existingRopa = await db
    .select({ id: ropaEntry.id, status: ropaEntry.status })
    .from(ropaEntry)
    .where(and(eq(ropaEntry.orgId, ctx.orgId), eq(ropaEntry.title, proc.name)));

  if (existingRopa.length > 0) {
    return Response.json(
      {
        error: "RoPA already exists for this process",
        existingRopaId: existingRopa[0].id,
        existingStatus: existingRopa[0].status,
        hint: "Update the existing RoPA entry instead of creating a new one.",
      },
      { status: 409 },
    );
  }

  // [OP-532] The default purpose is a record every member reads: the
  // organisation's default language (`serverOutput.records.dpms`).
  const recordText = outputTranslator(
    await organisationLocale(ctx.orgId),
    "serverOutput.records.dpms",
  );
  const created = await withAuditContext(ctx, async (tx) => {
    const [r] = await tx
      .insert(ropaEntry)
      .values({
        orgId: ctx.orgId,
        title: proc.name,
        purpose:
          proc.description ??
          recordText("ropaPurposeFromProcess", { name: proc.name }),
        legalBasis: parsed.data.legalBasis,
        legalBasisDetail: parsed.data.legalBasisDetail ?? null,
        processingDescription: proc.description ?? null,
        status: "draft",
        createdBy: ctx.userId,
        responsibleId: ctx.userId,
      })
      .returning();
    return r;
  });

  return Response.json(
    {
      data: created,
      sourceProcess: { id: proc.id, name: proc.name },
      hint: "RoPA created as a draft. Add data categories, subjects and recipients manually, then run the DPIA check and activate it.",
      nextSteps: [
        {
          step: "add_data_categories",
          label: "Add data categories",
          endpoint: `/api/v1/dpms/ropa/${created.id}/categories`,
        },
        {
          step: "dpia_check",
          label: "Check the DPIA triggers",
          endpoint: `/api/v1/dpms/ropa/${created.id}/dpia-check`,
        },
      ],
    },
    { status: 201 },
  );
});
