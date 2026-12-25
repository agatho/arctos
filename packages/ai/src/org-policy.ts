// [ARCTOS-FULL-2026-08-31 / WP6 · S05-03]
//
// Loading the org policy from the database.
//
// Separate from `policy.ts` (pure, testable) and from `router.ts` (knows
// no database). `@grc/db` is fetched exclusively via `await import()`:
// `packages/db/src/index.ts` sets up connection pools on module load and
// checks the runtime role. A static import would trigger that in every
// unit test of `@grc/ai`.
//
// Three sources are read, in this order of precedence:
//   1. `ai_org_policy`      — the organisation's explicit decision
//   2. `organization.data_residency` — derives the mode when (1) is missing
//   3. `data_residency_rule` with `rule_type = 'processing'` and
//      `is_enforced` — narrows further in EVERY case
//
// Points 2 and 3 are the core of S05-03: this data model existed, together
// with a compliance cron, but was never consulted by the AI layer.

import {
  defaultPolicySnapshot,
  isAiEgressMode,
  modeFromDataResidency,
  type AiEgressMode,
  type OrgAiPolicySnapshot,
  type ResidencyRuleSnapshot,
} from "./policy";
import { isAiProvider, localModelRegion } from "./router";
import type { AiProvider } from "./types";

/**
 * Short-lived process cache. The policy changes rarely but is needed on
 * every AI call. 30 s is short enough for a change in the admin UI to take
 * effect without a restart, and long enough not to run three queries per
 * request.
 */
const CACHE_TTL_MS = 30_000;
const cache = new Map<string, { at: number; value: OrgAiPolicySnapshot }>();

/** Clear the cache — called by the admin route after every write. */
export function invalidateOrgAiPolicy(orgId?: string): void {
  if (orgId) cache.delete(orgId);
  else cache.clear();
}

function toStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((v): v is string => typeof v === "string");
  }
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed)
        ? parsed.filter((v): v is string => typeof v === "string")
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

function toProviderArray(value: unknown): AiProvider[] {
  return toStringArray(value).filter(isAiProvider);
}

interface PolicyRow {
  egress_mode: string;
  allowed_providers: unknown;
  allow_user_provider_choice: boolean;
  default_provider: string | null;
  require_transparency_notice: boolean;
}

interface OrgRow {
  data_residency: string | null;
}

interface RuleRow {
  name: string;
  allowed_regions: unknown;
  denied_regions: unknown;
  is_enforced: boolean;
  violation_action: string;
}

export interface LoadedOrgAiPolicy extends OrgAiPolicySnapshot {
  requireTransparencyNotice: boolean;
}

/**
 * Minimal contract of a Drizzle connection. Callers WITHOUT an
 * AsyncLocalStorage context — the worker crons — pass in the org-scoped
 * connection from `withOrgReadContext()` here; otherwise, under RLS,
 * `ai_org_policy` would come back empty and the policy would silently
 * fall back to the derived default.
 */
export interface SqlExecutor {
  execute: (query: never) => Promise<unknown>;
}

/**
 * Loads an organisation's policy snapshot.
 *
 * Error tolerance is asymmetric on purpose: if the `ai_org_policy` table
 * is missing (migration 0415 not yet run), the mode derived from
 * `data_residency` is used. If, on the other hand, the ORGANISATION query
 * fails, `local_only` is assumed — when in doubt, no third-country
 * transfer. That is the direction in which a compliance product may err.
 */
export async function loadOrgAiPolicy(
  orgId: string,
  opts: { db?: SqlExecutor } = {},
): Promise<LoadedOrgAiPolicy> {
  const cached = cache.get(orgId);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.value as LoadedOrgAiPolicy;
  }

  const localRegion = localModelRegion();
  const base = defaultPolicySnapshot(orgId, localRegion);
  let requireTransparencyNotice = true;

  const { sql } = await import("drizzle-orm");
  // See governed.ts: load `@grc/db` only when needed — loading the module
  // sets up connection pools.
  const conn = (opts.db ?? (await import("@grc/db")).db) as {
    execute: (q: unknown) => Promise<unknown>;
  };
  const rows = async <T>(q: ReturnType<typeof sql>): Promise<T[]> => {
    const r = await conn.execute(q);
    return (Array.isArray(r) ? r : []) as T[];
  };

  // ── 1. organization.data_residency ───────────────────────────────
  let dataResidency: string | null = null;
  try {
    const orgRows = await rows<OrgRow>(
      sql`SELECT data_residency FROM organization WHERE id = ${orgId}::uuid LIMIT 1`,
    );
    dataResidency = orgRows[0]?.data_residency ?? null;
  } catch (err) {
    // Fail closed: without the organisation we cannot assess the
    // jurisdiction. No third-country transfer on a hunch.
    const snapshot: LoadedOrgAiPolicy = {
      ...base,
      egressMode: "local_only",
      modeSource: "data_residency",
      requireTransparencyNotice: true,
    };
    console.error(
      "[ai/org-policy] organization lookup failed — falling back to local_only",
      err instanceof Error ? err.message : String(err),
    );
    return snapshot;
  }

  const derived = modeFromDataResidency(dataResidency);
  let egressMode: AiEgressMode = derived.mode;
  let modeSource: OrgAiPolicySnapshot["modeSource"] = derived.source;
  let allowedProviders: AiProvider[] = [];
  let allowUserProviderChoice = false;
  let defaultProvider: AiProvider | null = null;

  // ── 2. ai_org_policy ─────────────────────────────────────────────
  try {
    const policyRows = await rows<PolicyRow>(
      sql`SELECT egress_mode, allowed_providers, allow_user_provider_choice,
                 default_provider, require_transparency_notice
            FROM ai_org_policy WHERE org_id = ${orgId}::uuid LIMIT 1`,
    );
    const row = policyRows[0];
    if (row) {
      if (isAiEgressMode(row.egress_mode)) {
        egressMode = row.egress_mode;
        modeSource = "org_policy";
      }
      allowedProviders = toProviderArray(row.allowed_providers);
      allowUserProviderChoice = Boolean(row.allow_user_provider_choice);
      defaultProvider = isAiProvider(row.default_provider)
        ? row.default_provider
        : null;
      requireTransparencyNotice = row.require_transparency_notice !== false;
    }
  } catch (err) {
    // Table missing (old DB) → the derived mode stays in place.
    console.warn(
      "[ai/org-policy] ai_org_policy not readable — using data_residency-derived mode",
      err instanceof Error ? err.message : String(err),
    );
  }

  // ── 3. data_residency_rule (rule_type = 'processing') ────────────
  let residencyRules: ResidencyRuleSnapshot[] = [];
  try {
    const ruleRows = await rows<RuleRow>(
      sql`SELECT name, allowed_regions, denied_regions, is_enforced, violation_action
            FROM data_residency_rule
           WHERE org_id = ${orgId}::uuid
             AND rule_type = 'processing'`,
    );
    residencyRules = ruleRows.map((r) => ({
      name: r.name,
      allowedRegions: toStringArray(r.allowed_regions),
      deniedRegions: toStringArray(r.denied_regions),
      isEnforced: Boolean(r.is_enforced),
      violationAction: r.violation_action ?? "block",
    }));
  } catch (err) {
    console.warn(
      "[ai/org-policy] data_residency_rule not readable",
      err instanceof Error ? err.message : String(err),
    );
  }

  const snapshot: LoadedOrgAiPolicy = {
    orgId,
    egressMode,
    allowedProviders,
    allowUserProviderChoice,
    defaultProvider,
    dataResidency,
    residencyRules,
    localRegion,
    modeSource,
    requireTransparencyNotice,
  };

  cache.set(orgId, { at: Date.now(), value: snapshot });
  return snapshot;
}
