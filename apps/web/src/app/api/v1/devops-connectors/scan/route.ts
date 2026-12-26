import { db, devopsConnectorConfig } from "@grc/db";
import { triggerDevopsScanSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { eq, and } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = triggerDevopsScanSchema.safeParse(await req.json());
  if (!body.success)
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );

  const [config] = await db
    .select()
    .from(devopsConnectorConfig)
    .where(
      and(
        eq(devopsConnectorConfig.id, body.data.configId),
        eq(devopsConnectorConfig.orgId, ctx.orgId),
      ),
    );
  if (!config)
    return Response.json({ error: "Config not found" }, { status: 404 });

  // The removed block wrote one `devops_test_result` per requested category
  // and repository with `status: "pass"` and `complianceRate: "100.00"`,
  // two constants from the source file with no call to the platform
  // anywhere, and then set the config to `synced` with a fresh `lastSyncAt`.
  // A repository without branch protection was filed as verified, audit
  // trail and timestamp included, and nothing in the record said that no
  // check stood behind it.
  //
  // Refusing is the only correct behaviour while no DevOps platform client
  // exists, as POST identity-connectors/sync does. The config's
  // `syncStatus` is left untouched, so it does not claim a scan that did
  // not happen either.
  return Response.json(
    {
      error: "Not implemented",
      detail:
        "DevOps connector scan cannot run in this build: no DevOps " +
        "platform client is wired up. Refusing to record unmeasured " +
        "compliance figures: a missing result is auditable, an invented " +
        "100 % compliance rate is not.",
      configId: config.id,
      platform: config.platform,
      requestedCategories: body.data.categories ?? [
        "branch_protection",
        "code_review",
      ],
    },
    { status: 501 },
  );
});
