// [ARCTOS-FULL-2026-08-31 / WP6 · S05-13]
// "Validation" meant: `valid = !!decrypted.apiKey && length > 10`. That
// is a length check, not a connection check — and it wrote
// `validationStatus: "valid"` to the database. A promise about a check
// that did not take place is the same pattern as S14-02.
// The status is now `configured_not_reachable` as long as no real
// connection check has taken place, and the `baseUrl` is checked against
// the SSRF rules.

import { db, eamAiConfig } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { assertBaseUrlSafe, loadEamAiConfig } from "../../_shared/config";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/eam/ai/config/validate — Test provider connection
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("eam", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const config = await loadEamAiConfig(ctx.orgId);
  if (!config) {
    return Response.json(
      { error: "No AI provider configured" },
      { status: 404 },
    );
  }

  const checks: Array<{ check: string; passed: boolean; detail?: string }> = [];

  // 1. Completeness of the details (what the old version called "valid")
  const needsKey = config.provider !== "ollama";
  const hasKey = Boolean(
    config.values.apiKey && config.values.apiKey.length > 10,
  );
  checks.push({
    check: "credentials_present",
    passed: needsKey ? hasKey : Boolean(config.values.baseUrl),
    detail: needsKey ? "API key stored" : "Base URL for local inference stored",
  });

  // 2. Target address permitted (SSRF)
  if (config.values.baseUrl) {
    try {
      await assertBaseUrlSafe(config.values.baseUrl);
      checks.push({ check: "base_url_safe", passed: true });
    } catch (err) {
      checks.push({
        check: "base_url_safe",
        passed: false,
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // 3. Encryption at rest
  checks.push({
    check: "encrypted_at_rest",
    passed: config.atRestEncryption === "aes_256_gcm",
    detail:
      config.atRestEncryption === "aes_256_gcm"
        ? "AES-256-GCM"
        : "Legacy Base64 format — please save again",
  });

  const allPassed = checks.every((c) => c.passed);

  // Deliberately NOT "valid": no connection was established. The value
  // says what was actually checked.
  const status = allPassed ? "configured_not_reachable" : "invalid";

  await db
    .update(eamAiConfig)
    .set({
      validationStatus: status,
      lastValidatedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(eamAiConfig.id, config.id));

  return Response.json({
    data: {
      provider: config.provider,
      validationStatus: status,
      checks,
      note:
        "This check tests the configuration, not whether the provider can be reached. " +
        "A real connection test would trigger a paid model call.",
    },
  });
});
