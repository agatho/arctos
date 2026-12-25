// [ARCTOS-FULL-2026-08-31 / WP6 · S05-13]
//
// Shared handling of the per-org AI configuration of the EAM module.
//
// Four findings, all addressed here:
//
//  1. **The API key was stored in plain text.** The PUT route wrote
//         const encrypted = Buffer.from(configJson).toString("base64");
//     into a column named `config_encrypted`. Base64 is an encoding.
//     Anyone with read access to the DB or to a backup had the key.
//     `encryptSecret()` from `@grc/shared` is now used — the same
//     AES-256-GCM envelope format (`v1:iv:tag:ct`) as for connector and
//     SSO secrets, with key rotation via
//     `SECRET_ENCRYPTION_KEY_PREVIOUS`.
//
//     Existing rows are Base64 without a version prefix. They are
//     recognised on read, decrypted with a warning and resealed on the
//     next write. Silently breaking existing installations would be the
//     worse choice — but the state is reported in the GET as
//     `atRestEncryption: "legacy_base64"` instead of being concealed.
//
//  2. **`maskApiKey` masked the wrong value.** It ran over the Base64
//     BLOB (`maskApiKey(config[0].configEncrypted)`) — so the function
//     did not mask what it claimed to mask. It now runs over the
//     decrypted `apiKey`.
//
//  3. **Freely settable `baseUrl` as an SSRF surface.** `aiConfigSchema`
//     accepts `z.string().url().max(2000)`. As long as `llm-provider.ts`
//     was dead code, this was latent; the file was removed with S05-16,
//     and wherever the URL is used here, it goes through
//     `assertUrlIsSafe()` (DNS rebind protection included) — exactly the
//     helper that WP5 introduced for the same class of defect.
//
//  4. **The feature did not perform any LLM call at all** — see the
//     individual routes.

import { db, eamAiConfig } from "@grc/db";
import { eq, and } from "drizzle-orm";
import { decryptSecret, encryptSecret, isEncryptedSecret } from "@grc/shared";
import { assertUrlIsSafe } from "@grc/shared/lib/url-safety-server";
import { log } from "@/lib/logger";

export interface EamAiConfigValues {
  provider: string;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  maxTokens?: number;
  temperature?: number;
  organizationId?: string;
  azureDeployment?: string;
  azureApiVersion?: string;
}

export interface LoadedEamAiConfig {
  id: string;
  provider: string;
  values: EamAiConfigValues;
  validationStatus: string;
  lastValidatedAt: Date | null;
  /** `aes_256_gcm` = correctly encrypted, `legacy_base64` = legacy data. */
  atRestEncryption: "aes_256_gcm" | "legacy_base64";
}

/** Masks an API key — on the KEY, not on the blob. */
export function maskApiKey(key: string | undefined | null): string {
  if (!key || key.length < 8) return "****";
  return `${key.substring(0, 4)}…****${key.slice(-2)}`;
}

/** Seals the configuration for the `config_encrypted` column. */
export function sealEamAiConfig(values: EamAiConfigValues): string {
  return encryptSecret(JSON.stringify(values));
}

function openEamAiConfig(stored: string): {
  values: EamAiConfigValues;
  atRestEncryption: LoadedEamAiConfig["atRestEncryption"];
} {
  if (isEncryptedSecret(stored)) {
    return {
      values: JSON.parse(decryptSecret(stored)) as EamAiConfigValues,
      atRestEncryption: "aes_256_gcm",
    };
  }
  // Legacy data: Base64 without envelope. Resealed on the next write;
  // until then explicitly reported as unprotected.
  log.warn(
    "[eam/ai/config] legacy base64 payload found in eam_ai_config.config_encrypted — re-save the configuration to seal it with SECRET_ENCRYPTION_KEY",
  );
  return {
    values: JSON.parse(
      Buffer.from(stored, "base64").toString("utf8"),
    ) as EamAiConfigValues,
    atRestEncryption: "legacy_base64",
  };
}

/** Loads the active configuration of an organisation, or `null`. */
export async function loadEamAiConfig(
  orgId: string,
): Promise<LoadedEamAiConfig | null> {
  const rows = await db
    .select()
    .from(eamAiConfig)
    .where(and(eq(eamAiConfig.orgId, orgId), eq(eamAiConfig.isActive, true)))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  const opened = openEamAiConfig(row.configEncrypted);
  return {
    id: row.id,
    provider: row.provider,
    values: opened.values,
    validationStatus: row.validationStatus ?? "untested",
    lastValidatedAt: row.lastValidatedAt ?? null,
    atRestEncryption: opened.atRestEncryption,
  };
}

/**
 * Checks a `baseUrl` set by the org admin against the SSRF rules
 * (private networks, link-local, metadata endpoints, DNS rebind).
 * Throws `SsrfBlockedError`.
 */
export async function assertBaseUrlSafe(baseUrl: string): Promise<void> {
  await assertUrlIsSafe(baseUrl);
}
