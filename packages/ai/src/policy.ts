// [ARCTOS-FULL-2026-08-31 / WP6 · S05-01, S05-02, S05-03, S05-22]
//
// Provider policy of the AI layer — the place where the product promise
// "everything self-hosted, no US cloud dependency" is decided
// technically.
//
// Starting point according to the audit:
//  * S05-01 Privacy routing merely preferred local models and fell back
//    to the cloud default without a warning when none was configured —
//    precisely on the two routes (ROPA, DPIA) that set the flag.
//  * S05-02 `claude_cli` counted as available as long as
//    `CLAUDE_CLI_ENABLED` was not explicitly `false`. An installation
//    without a single AI variable thus sent GRC content to Anthropic.
//  * S05-03 Provider and jurisdiction came exclusively from
//    `process.env`. `organization.data_residency` and
//    `data_residency_rule` (rule type `processing`) were never read.
//  * S05-22 The provider was a freely selectable request field.
//
// This module is deliberately PURE: no database, no `process.env`, no
// network calls. It receives a snapshot of the policy
// (`OrgAiPolicySnapshot`, loaded by `org-policy.ts`) together with the
// list of providers actually configured, and decides deterministically
// from them. That makes the decision unit-testable without contacting a
// single provider.
//
// Basic stance: **fail closed**. If no permitted provider is found, an
// `AiPolicyViolationError` is thrown — never is a substitute provider
// chosen, never is there a silent fallback to the cloud.

import type { AiProvider } from "./types";

// ──────────────────────────────────────────────────────────────
// Provider jurisdiction
// ──────────────────────────────────────────────────────────────

/**
 * Where a provider processes the transmitted content. `regions` uses the
 * codes of the existing `data_region_code` enum
 * (`packages/db/src/schema/data-sovereignty.ts`), so that a tenant's
 * `data_residency_rule` rules can be evaluated against AI egress without
 * a translation layer.
 */
export interface ProviderPlacement {
  /** `local` = in the operator's network, no egress. */
  kind: "local" | "third_country";
  /** Processing regions in the `data_region_code` vocabulary. */
  regions: string[];
  /** Responsible vendor — appears in the transparency notice. */
  controller: string;
  /** ISO country code of the processing. */
  country: string;
}

/**
 * Region in which the operator runs its local models. Without a value we
 * assume `eu_central` — that is the claim the product advertises, and it
 * can be corrected via `AI_LOCAL_REGION` if an installation is located
 * elsewhere.
 */
export const DEFAULT_LOCAL_REGION = "eu_central";

export function providerPlacements(
  localRegion: string = DEFAULT_LOCAL_REGION,
): Record<AiProvider, ProviderPlacement> {
  const local: ProviderPlacement = {
    kind: "local",
    regions: [localRegion],
    controller: "self-hosted (operator)",
    country: regionCountry(localRegion),
  };
  return {
    claude_cli: {
      kind: "third_country",
      regions: ["us_east"],
      controller: "Anthropic PBC",
      country: "US",
    },
    claude_api: {
      kind: "third_country",
      regions: ["us_east"],
      controller: "Anthropic PBC",
      country: "US",
    },
    openai: {
      kind: "third_country",
      regions: ["us_east"],
      controller: "OpenAI, L.L.C.",
      country: "US",
    },
    gemini: {
      kind: "third_country",
      regions: ["us_east"],
      controller: "Google Ireland Ltd. / Google LLC",
      country: "US",
    },
    ollama: local,
    lmstudio: { ...local, controller: "self-hosted (operator, LM Studio)" },
  };
}

function regionCountry(region: string): string {
  switch (region) {
    case "ch":
      return "CH";
    case "uk":
      return "GB";
    case "us_east":
    case "us_west":
      return "US";
    case "ap_southeast":
      return "SG";
    default:
      return "DE";
  }
}

/** Regions that count as EU/EEA or as covered by an adequacy decision. */
export const EU_ADEQUATE_REGIONS = new Set([
  "eu_central",
  "eu_west",
  "eu_north",
  "ch", // adequacy decision
  "uk", // adequacy decision
]);

/**
 * Country codes whose presence in `organization.data_residency` means:
 * processing must not leave the EU/EEA area. EU-27 + EEA + the two
 * adequacy countries.
 */
export const EU_BOUND_COUNTRIES = new Set([
  "AT",
  "BE",
  "BG",
  "HR",
  "CY",
  "CZ",
  "DK",
  "EE",
  "FI",
  "FR",
  "DE",
  "GR",
  "HU",
  "IE",
  "IT",
  "LV",
  "LT",
  "LU",
  "MT",
  "NL",
  "PL",
  "PT",
  "RO",
  "SK",
  "SI",
  "ES",
  "SE",
  "IS",
  "LI",
  "NO",
  "CH",
  "GB",
  "EU",
]);

// ──────────────────────────────────────────────────────────────
// Policy snapshot
// ──────────────────────────────────────────────────────────────

export type AiEgressMode =
  "disabled" | "local_only" | "eu_only" | "any_configured";

export const AI_EGRESS_MODES: AiEgressMode[] = [
  "disabled",
  "local_only",
  "eu_only",
  "any_configured",
];

export function isAiEgressMode(v: unknown): v is AiEgressMode {
  return typeof v === "string" && (AI_EGRESS_MODES as string[]).includes(v);
}

export interface ResidencyRuleSnapshot {
  name: string;
  allowedRegions: string[];
  deniedRegions: string[];
  isEnforced: boolean;
  /** `block` = hard rejection; everything else is logged. */
  violationAction: string;
}

export interface OrgAiPolicySnapshot {
  orgId: string;
  egressMode: AiEgressMode;
  /** Empty array = no additional restriction beyond the mode. */
  allowedProviders: AiProvider[];
  /** May an end user choose the provider per request? (S05-22) */
  allowUserProviderChoice: boolean;
  defaultProvider: AiProvider | null;
  /** `organization.data_residency`, if set. */
  dataResidency: string | null;
  /** `data_residency_rule` with `rule_type = 'processing'`. */
  residencyRules: ResidencyRuleSnapshot[];
  /** Region of the local models (AI_LOCAL_REGION). */
  localRegion: string;
  /** Where the mode comes from — for transparency and error messages. */
  modeSource: "org_policy" | "data_residency" | "operator_default";
}

/** Snapshot without any org configuration (test helper / fallback). */
export function defaultPolicySnapshot(
  orgId: string,
  localRegion: string = DEFAULT_LOCAL_REGION,
): OrgAiPolicySnapshot {
  return {
    orgId,
    egressMode: "any_configured",
    allowedProviders: [],
    allowUserProviderChoice: false,
    defaultProvider: null,
    dataResidency: null,
    residencyRules: [],
    localRegion,
    modeSource: "operator_default",
  };
}

// ──────────────────────────────────────────────────────────────
// Error class
// ──────────────────────────────────────────────────────────────

export type AiPolicyViolationCode =
  | "ai_disabled"
  | "no_provider_configured"
  | "no_permitted_provider"
  | "no_local_provider"
  | "provider_not_permitted"
  | "user_choice_forbidden";

/**
 * Thrown instead of falling back to a non-permitted provider. The routes
 * map this to 403 (policy) or 503 (nothing configured) — visible failure
 * instead of a silent third-country transfer.
 */
export class AiPolicyViolationError extends Error {
  readonly code: AiPolicyViolationCode;
  readonly orgId: string | null;
  readonly requestedProvider: AiProvider | null;
  readonly permittedProviders: AiProvider[];
  readonly egressMode: AiEgressMode;

  /**
   * [OP-261] The part of the explanation that concerns the OPERATOR —
   * names of environment variables, switches, configuration paths.
   *
   * Why separate from `message`: the two sentences have different
   * recipients. `message` answers "why does this not work right now?" and
   * belongs to every signed-in account; this part answers "what do I have
   * to switch on?" and belongs to the administration. As long as both
   * were in ONE string, the response layer could not separate them — it
   * receives an error, not a role, and passed the whole string through.
   *
   * `null` means: there is nothing that concerns only the operator.
   */
  readonly operatorHint: string | null;

  constructor(args: {
    code: AiPolicyViolationCode;
    message: string;
    operatorHint?: string | null;
    orgId?: string | null;
    requestedProvider?: AiProvider | null;
    permittedProviders?: AiProvider[];
    egressMode?: AiEgressMode;
  }) {
    super(args.message);
    this.name = "AiPolicyViolationError";
    this.code = args.code;
    this.orgId = args.orgId ?? null;
    this.requestedProvider = args.requestedProvider ?? null;
    this.permittedProviders = args.permittedProviders ?? [];
    this.egressMode = args.egressMode ?? "any_configured";
    this.operatorHint = args.operatorHint ?? null;
  }
}

/**
 * [OP-261] The sentence EVERY signed-in account may see: the state, and
 * whom to contact.
 */
export const NO_PROVIDER_MESSAGE =
  "No AI provider is enabled. Please contact your administration.";

/**
 * [OP-261] The sentence that concerns only the administration: WHICH
 * switches the operator has to set. Previously it was in `message` and thus
 * went to every signed-in account in every AI route.
 */
export const NO_PROVIDER_OPERATOR_HINT =
  "The operator has to enable a provider explicitly " +
  "(lokal: OLLAMA_BASE_URL / LMSTUDIO_BASE_URL; Cloud: ANTHROPIC_API_KEY / " +
  "OPENAI_API_KEY / GOOGLE_AI_API_KEY / CLAUDE_CLI_ENABLED=true).";

/**
 * [OP-261] One source for "no provider enabled".
 *
 * Previously there were four: this file and three routes that built the
 * error by hand and copied the same text once more. Four copies mean four
 * places where the separation of recipients can be lost again.
 */
export function noProviderConfiguredError(args?: {
  orgId?: string | null;
  egressMode?: AiEgressMode;
}): AiPolicyViolationError {
  return new AiPolicyViolationError({
    code: "no_provider_configured",
    orgId: args?.orgId ?? null,
    egressMode: args?.egressMode,
    message: NO_PROVIDER_MESSAGE,
    operatorHint: NO_PROVIDER_OPERATOR_HINT,
  });
}

// ──────────────────────────────────────────────────────────────
// Evaluation
// ──────────────────────────────────────────────────────────────

export interface ProviderVerdict {
  allowed: boolean;
  /** Violations that led to the rejection. */
  reasons: string[];
  /** Rule violations with `violation_action <> 'block'`. */
  warnings: string[];
}

/**
 * Checks a single provider against the policy snapshot.
 * Evaluates in this order:
 *   1. Egress mode (`disabled` / `local_only` / `eu_only`)
 *   2. the organisation's explicit provider allowlist
 *   3. `data_residency_rule` rules of type `processing`
 */
export function evaluateProvider(
  provider: AiProvider,
  policy: OrgAiPolicySnapshot,
): ProviderVerdict {
  const placement = providerPlacements(policy.localRegion)[provider];
  const reasons: string[] = [];
  const warnings: string[] = [];

  if (!placement) {
    return { allowed: false, reasons: ["unknown_provider"], warnings };
  }

  // 1 — Egress mode
  if (policy.egressMode === "disabled") {
    reasons.push("AI features are disabled for this organisation.");
  } else if (policy.egressMode === "local_only" && placement.kind !== "local") {
    reasons.push(
      `Policy "local_only": ${provider} processes at ${placement.controller} (${placement.country}).`,
    );
  } else if (
    policy.egressMode === "eu_only" &&
    !placement.regions.every((r) => EU_ADEQUATE_REGIONS.has(r))
  ) {
    reasons.push(
      `Policy "eu_only": ${provider} processes in ${placement.regions.join(", ")} (${placement.country}).`,
    );
  }

  // 2 — explicit allowlist
  if (
    policy.allowedProviders.length > 0 &&
    !policy.allowedProviders.includes(provider)
  ) {
    reasons.push(
      `The organisation's provider allowlist permits only: ${policy.allowedProviders.join(", ")}.`,
    );
  }

  // 3 — data_residency_rule (rule_type = 'processing')
  for (const rule of policy.residencyRules) {
    if (!rule.isEnforced) continue;
    const denied = placement.regions.some((r) =>
      rule.deniedRegions.includes(r),
    );
    const outsideAllowed =
      rule.allowedRegions.length > 0 &&
      !placement.regions.every((r) => rule.allowedRegions.includes(r));
    if (!denied && !outsideAllowed) continue;

    const text =
      `Data residency rule "${rule.name}" (processing) excludes ` +
      `${placement.regions.join(", ")}.`;
    if (rule.violationAction === "block") {
      reasons.push(text);
    } else {
      warnings.push(`${text} violation_action=${rule.violationAction}`);
    }
  }

  return { allowed: reasons.length === 0, reasons, warnings };
}

export interface ProviderSelection {
  provider: AiProvider;
  placement: ProviderPlacement;
  /** All providers the policy permits (filtered by configuration). */
  permitted: AiProvider[];
  warnings: string[];
  /** Why exactly this provider was chosen. */
  reason:
    | "policy_default"
    | "operator_default"
    | "user_choice"
    | "only_permitted"
    | "privacy_local";
}

export interface SelectProviderArgs {
  policy: OrgAiPolicySnapshot;
  /** Providers actually configured (from `getAvailableProviders()`). */
  configured: AiProvider[];
  /** The operator's preference from `AI_DEFAULT_PROVIDER`, if valid. */
  operatorDefault?: AiProvider | null;
  /** Preference from the request (S05-22) — only effective if allowed. */
  requested?: AiProvider | null;
  /** Personal data in the prompt → local models only. */
  containsPersonalData?: boolean;
}

/**
 * Chooses the provider — or throws. There is deliberately no return value
 * "no provider, just use the cloud".
 */
export function selectProvider(args: SelectProviderArgs): ProviderSelection {
  const { policy, configured } = args;
  const placements = providerPlacements(policy.localRegion);

  if (policy.egressMode === "disabled") {
    throw new AiPolicyViolationError({
      code: "ai_disabled",
      orgId: policy.orgId,
      egressMode: policy.egressMode,
      message:
        "AI features are disabled for this organisation (ai_org_policy.egress_mode = 'disabled').",
    });
  }

  if (configured.length === 0) {
    throw noProviderConfiguredError({
      orgId: policy.orgId,
      egressMode: policy.egressMode,
    });
  }

  const warnings: string[] = [];
  const permitted: AiProvider[] = [];
  const rejections = new Map<AiProvider, string[]>();

  for (const p of configured) {
    const verdict = evaluateProvider(p, policy);
    warnings.push(...verdict.warnings);
    if (verdict.allowed) permitted.push(p);
    else rejections.set(p, verdict.reasons);
  }

  // Personal data: hard narrowing to local models. That is the core of
  // S05-01 — previously it was a preference, now it is a condition.
  let pool = permitted;
  if (args.containsPersonalData) {
    pool = permitted.filter((p) => placements[p].kind === "local");
    if (pool.length === 0) {
      throw new AiPolicyViolationError({
        code: "no_local_provider",
        orgId: policy.orgId,
        egressMode: policy.egressMode,
        permittedProviders: permitted,
        message:
          "This request contains personal data and must not leave the installation, " +
          "but no local model is configured (Ollama or LM Studio). " +
          "The request was aborted; no cloud provider was contacted.",
      });
    }
  }

  if (pool.length === 0) {
    const detail = [...rejections.entries()]
      .map(([p, r]) => `${p}: ${r.join(" ")}`)
      .join(" | ");
    throw new AiPolicyViolationError({
      code: "no_permitted_provider",
      orgId: policy.orgId,
      egressMode: policy.egressMode,
      message:
        `No configured AI provider is permitted by this organisation's policy ` +
        `(egress_mode=${policy.egressMode}). ${detail}`,
    });
  }

  // User preference (S05-22)
  if (args.requested) {
    if (!policy.allowUserProviderChoice) {
      throw new AiPolicyViolationError({
        code: "user_choice_forbidden",
        orgId: policy.orgId,
        egressMode: policy.egressMode,
        requestedProvider: args.requested,
        permittedProviders: pool,
        message:
          "Choosing the AI provider per request is not enabled for this organisation " +
          "(ai_org_policy.allow_user_provider_choice = false). The policy determines the provider.",
      });
    }
    if (!pool.includes(args.requested)) {
      throw new AiPolicyViolationError({
        code: "provider_not_permitted",
        orgId: policy.orgId,
        egressMode: policy.egressMode,
        requestedProvider: args.requested,
        permittedProviders: pool,
        message:
          `The requested provider "${args.requested}" is not permitted by this organisation's policy. ` +
          `Permitted: ${pool.join(", ") || "(none)"}.`,
      });
    }
    return {
      provider: args.requested,
      placement: placements[args.requested],
      permitted: pool,
      warnings,
      reason: "user_choice",
    };
  }

  const pick = (p: AiProvider | null | undefined): AiProvider | null =>
    p && pool.includes(p) ? p : null;

  if (args.containsPersonalData) {
    const local =
      pick(policy.defaultProvider) ??
      pool.find((p) => placements[p].kind === "local");
    if (local) {
      return {
        provider: local,
        placement: placements[local],
        permitted: pool,
        warnings,
        reason: "privacy_local",
      };
    }
  }

  const policyDefault = pick(policy.defaultProvider);
  if (policyDefault) {
    return {
      provider: policyDefault,
      placement: placements[policyDefault],
      permitted: pool,
      warnings,
      reason: "policy_default",
    };
  }

  const operatorDefault = pick(args.operatorDefault);
  if (operatorDefault) {
    return {
      provider: operatorDefault,
      placement: placements[operatorDefault],
      permitted: pool,
      warnings,
      reason: "operator_default",
    };
  }

  // No default set: local models take precedence — the order is the
  // product promise, not the accident of the env order.
  // [OP-065] `pool[0]` was `AiProvider | undefined` and was both returned
  // as `provider` and used as a key into `placements`. An empty pool is
  // ruled out at this point — the branches above handle it — but that was
  // stated nowhere.
  const chosen = pool.find((p) => placements[p]?.kind === "local") ?? pool[0];
  const chosenPlacement = chosen === undefined ? undefined : placements[chosen];
  if (chosen === undefined || chosenPlacement === undefined) {
    throw new Error(
      "AI provider policy: no permitted provider left after filtering",
    );
  }
  return {
    provider: chosen,
    placement: chosenPlacement,
    permitted: pool,
    warnings,
    reason: "only_permitted",
  };
}

/**
 * Derives the egress mode from `organization.data_residency` when the
 * organisation has no explicit `ai_org_policy` row. This is the point at
 * which the existing data residency model is actually read by the AI
 * layer (S05-03).
 */
export function modeFromDataResidency(
  dataResidency: string | null | undefined,
): { mode: AiEgressMode; source: OrgAiPolicySnapshot["modeSource"] } {
  const code = (dataResidency ?? "").trim().toUpperCase();
  if (code && EU_BOUND_COUNTRIES.has(code)) {
    return { mode: "eu_only", source: "data_residency" };
  }
  return { mode: "any_configured", source: "operator_default" };
}
