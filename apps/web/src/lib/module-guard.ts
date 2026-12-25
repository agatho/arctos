// #WP3-S02-11 / S02-10 — Central module and role registration for all
// API routes under /api/v1.
//
// Finding S02-11 (Medium): of 985 mutating handlers, 368 did not call
// `requireModule(...)`. `requireModule` is the ONLY place where module
// enablement (`disabled`/`maintenance` → 404) and the preview write
// protection (`preview` + non-GET → 403) are enforced. An organisation for
// which a module is switched off could still write through the unprotected
// routes.
//
// Finding S02-10 (Medium): 91 mutating handlers call `withAuth()` with no
// role argument at all — `apps/web/src/lib/api.ts` then skips the role block
// completely (`if (roles.length)`), so that even `viewer` may write.
//
// Why a registry instead of 368 individual insertions:
//   * A control that has to be set by hand again in every new route file is
//     exactly the control that gets forgotten again — the finding itself is
//     the proof of that.
//   * `withAuth()` evaluates the registry centrally. Every route thereby
//     inherits the module guard and a role floor without touching 368 files.
//     Routes that already call `requireModule` themselves keep their call —
//     the additional check is idempotent and cached.
//   * `apps/web/src/__tests__/api/route-role-matrix.test.ts` checks that EVERY
//     mutating route has a registry entry and that no mutating route is
//     reachable with `viewer` alone. A new route without an entry turns the
//     test red.
//
// The module assignment is derived from the actually observed
// `requireModule(...)` usage of the 617 already protected handlers
// (audit artefact `S02-routes-matrix.csv`), so that central and local
// checks never use contradictory module keys.
//
// "platform" means: the route belongs to NO licensable business module
// (user, organisation, auth, billing and operations administration). For
// these routes there is deliberately no module guard; the role check stays.

import type { ModuleKey } from "@grc/shared";
import { requireModule } from "@grc/auth";

export type RouteModuleScope = ModuleKey | "platform";

/**
 * Prefix → module. Longest prefix wins (the list is sorted accordingly).
 * Paths without the `/api/v1` prefix; dynamic segments appear as `[id]`.
 */
export const ROUTE_MODULE_REGISTRY: ReadonlyArray<
  readonly [string, RouteModuleScope]
> = [
  ["/findings/[id]/status", "ics"],
  ["/findings/[id]/sync-treatment", "erm"],
  ["/findings/[id]/transitions", "ics"],
  ["/organizations/[id]/bpmn-validation-config", "bpm"],
  ["/organizations/[id]/risk-appetite", "erm"],
  ["/organizations/[id]/risk-methodology", "erm"],
  ["/ai/draft-policy", "dms"],
  ["/ai/explain-gap", "isms"],
  ["/ai/suggest-controls", "erm"],
  ["/compliance/calendar", "reporting"],
  ["/compliance/coverage", "ics"],
  ["/compliance/score", "ics"],
  ["/compliance/simulator", "ics"],
  ["/cross/executive-dashboard", "isms"],
  ["/cross/findings", "isms"],
  ["/cross/risk-sync", "erm"],
  ["/dashboard/audit-kpis", "audit"],
  ["/dashboard/audit-quick-stats", "audit"],
  ["/dashboard/bpm-kpis", "bpm"],
  ["/dashboard/dpms-kpis", "dpms"],
  ["/dashboard/tprm-kpis", "tprm"],
  ["/dora/critical-vendors", "isms"],
  ["/dora/ict-risks", "erm"],
  ["/findings/analytics", "ics"],
  ["/findings/bulk", "ics"],
  ["/findings/export", "ics"],
  ["/processes/[id]", "bpm"],
  ["/processes/ai", "bpm"],
  ["/processes/audit-pack", "bpm"],
  ["/processes/bulk", "bpm"],
  ["/processes/bulk-approve", "bpm"],
  ["/processes/cockpit", "bpm"],
  ["/processes/generate-bpmn", "bpm"],
  ["/processes/governance", "bpm"],
  ["/processes/governance-summary", "bpm"],
  ["/processes/import-bpmn-xml", "bpm"],
  ["/processes/import-excel", "bpm"],
  ["/processes/map", "bpm"],
  ["/processes/metro-layout", "bpm"],
  ["/processes/ropa-export", "dpms"],
  ["/processes/tree", "bpm"],
  ["/tax-cms/icfr-controls", "ics"],
  ["/tax-cms/risks", "erm"],
  ["/whistleblowing/intake", "platform"],
  ["/whistleblowing/intake-codes", "platform"],
  ["/academy", "academy"],
  ["/access-log", "platform"],
  ["/admin", "platform"],
  ["/agents", "platform"],
  ["/ai", "dms"],
  ["/ai-act", "isms"],
  ["/api-keys", "platform"],
  // [OP-470] Platform administration workflows: org-scoped (org_id + RLS),
  // admin-held, and not part of any licensable module.
  ["/approvals", "platform"],
  ["/asset-classification-overrides", "isms"],
  ["/assets", "isms"],
  ["/assurance", "platform"],
  // [OP-472] Statistical audit sampling.
  ["/audit/samples", "audit"],
  ["/audit-log", "platform"],
  ["/audit-mgmt", "audit"],
  ["/auth", "platform"],
  ["/automation", "platform"],
  ["/bcms", "bcms"],
  ["/bi-reports", "reporting"],
  ["/billing", "platform"],
  ["/bpm", "bpm"],
  ["/branding", "platform"],
  ["/budget", "platform"],
  ["/budgets", "platform"],
  ["/calendar", "platform"],
  // Personal/cross-cutting surface or reference data — not a
  // licensable business module, hence deliberately "platform" instead of an
  // invented module assignment that would lock an org out.
  ["/catalog-references", "platform"],
  // Personal/cross-cutting surface or reference data — not a
  // licensable business module, hence deliberately "platform" instead of an
  // invented module assignment that would lock an org out.
  ["/catalogs", "platform"],
  ["/cert-wizard", "audit"],
  ["/cloud-connectors", "ics"],
  ["/community", "community"],
  ["/compliance", "ics"],
  ["/content-requests", "platform"], // [OP-470]
  ["/connectors", "ics"],
  ["/contracts", "contract"],
  ["/control-test-campaigns", "ics"],
  ["/control-testing", "ics"],
  ["/control-tests", "ics"],
  ["/controls", "ics"],
  ["/copilot", "platform"],
  ["/costs", "platform"],
  ["/cross", "isms"],
  ["/dashboard", "audit"],
  // Personal/cross-cutting surface or reference data — not a
  // licensable business module, hence deliberately "platform" instead of an
  // invented module assignment that would lock an org out.
  ["/dashboards", "platform"],
  ["/data-links", "platform"], // [OP-470]
  ["/data-quality", "platform"], // [OP-470]
  ["/data-sovereignty", "platform"],
  ["/dd-sessions", "tprm"],
  ["/developer-apps", "platform"],
  ["/devops-connectors", "ics"],
  ["/dmn", "bpm"],
  ["/dms", "dms"],
  ["/documents", "dms"],
  ["/dora", "erm"],
  ["/dpms", "dpms"],
  ["/eam", "eam"],
  ["/entity-documents", "dms"],
  ["/erm", "erm"],
  ["/esg", "esg"],
  ["/events", "platform"],
  ["/evidence", "ics"],
  // [OP-472] Evidence requests on controls and audits.
  ["/evidence-requests", "ics"],
  ["/evidence-review", "ics"],
  // [OP-472] Exception tracking belongs to the audit module.
  ["/exception-reports", "audit"],
  ["/executive", "platform"],
  ["/export", "platform"],
  // [OP-401] The external-audit portal belongs to the audit module.
  ["/external-audit", "audit"],
  ["/feature-gates", "platform"],
  // [OP-474] Board reports, consolidation and ESEF filings belong to the
  // reporting module, like the report engine.
  ["/financial-reporting", "reporting"],
  ["/findings", "ics"],
  ["/framework-mappings", "ics"],
  ["/graph", "platform"],
  ["/grc", "platform"],
  ["/health", "platform"],
  ["/horizon-scanner", "platform"],
  ["/ics", "ics"],
  ["/identity", "platform"],
  ["/identity-connectors", "ics"],
  ["/import", "platform"],
  ["/import-jobs", "platform"],
  ["/invitations", "platform"],
  ["/isms", "isms"],
  ["/kris", "erm"],
  ["/lksg", "tprm"],
  ["/marketplace", "marketplace"],
  ["/maturity", "isms"],
  ["/meta", "platform"],
  ["/messaging", "platform"], // [OP-470]
  ["/mobile", "platform"],
  ["/my-attestations", "dms"], // [OP-487]
  ["/my-policies", "dms"], // [OP-487]
  ["/notifications", "platform"],
  ["/onboarding", "platform"],
  ["/organizations", "erm"],
  ["/platform", "platform"],
  ["/playbooks", "isms"],
  ["/playground", "platform"],
  ["/plugins", "platform"],
  ["/policies", "dms"],
  ["/portal", "platform"],
  ["/portals", "portals"],
  ["/predictive-risk", "erm"],
  ["/processes", "bpm"],
  ["/programmes", "programme"],
  ["/questionnaire-templates", "tprm"],
  ["/rcsa", "erm"],
  ["/references", "platform"],
  // [OP-318] Self-service registration review. Platform-level by nature:
  // the decision is whether someone joins the platform at all, and the
  // organisation does not exist until the approval creates it, so there is
  // no licensable module this could belong to.
  ["/registrations", "platform"],
  ["/regulatory", "platform"],
  ["/regulatory-changes", "platform"],
  ["/reminders", "platform"], // [OP-470]
  ["/reports", "reporting"],
  ["/retention-policies", "dms"],
  ["/review-cycles", "platform"], // [OP-470]
  ["/risk-acceptance", "erm"],
  ["/risk-acceptances", "erm"],
  ["/risk-quantification", "erm"],
  ["/risk-treatment-links", "erm"],
  ["/risks", "erm"],
  ["/roi", "platform"],
  // Personal/cross-cutting surface or reference data — not a
  // licensable business module, hence deliberately "platform" instead of an
  // invented module assignment that would lock an org out.
  ["/role-dashboards", "platform"],
  ["/roni", "platform"],
  // [OP-472] Root cause analyses of findings and incidents.
  ["/root-cause-analysis", "audit"],
  ["/scim", "platform"],
  ["/search", "platform"],
  ["/signature-requests", "dms"],
  ["/simulations", "simulations"],
  ["/subscriptions", "platform"],
  ["/tags", "platform"],
  ["/tasks", "platform"],
  ["/tax-cms", "erm"],
  ["/template-packs", "platform"],
  ["/time-entries", "platform"],
  ["/tprm", "tprm"],
  ["/translations", "platform"],
  ["/usage", "platform"],
  ["/users", "platform"],
  ["/vendors", "tprm"],
  ["/webhooks", "platform"],
  ["/whistleblowing", "whistleblowing"],
  ["/work-items", "platform"],
  // [OP-474] XBRL taxonomies and tagging feed the ESEF filings.
  ["/xbrl", "reporting"],
  ["/workflow-entities", "platform"], // [OP-470]
];

const SORTED = [...ROUTE_MODULE_REGISTRY].sort(
  (a, b) => b[0].split("/").length - a[0].split("/").length,
);

/** Normalise a concrete request path to the registry shape. */
export function normalizeApiPath(pathname: string): string | null {
  const m = pathname.match(/^\/api\/v1(\/.*)?$/);
  if (!m) return null;
  const rest = m[1] ?? "/";
  // Replace UUIDs / opaque tokens with the `[id]` placeholder so the registry
  // stays route-shaped rather than instance-shaped.
  return rest
    .split("/")
    .map((seg) =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        seg,
      ) || /^\d+$/.test(seg)
        ? "[id]"
        : seg,
    )
    .join("/");
}

/**
 * Resolve the module scope for a request path.
 * Returns `null` when the path is not registered at all — callers treat that
 * as "unknown route", which is a fail-closed condition for the custom-role
 * fallback and a test failure for mutating routes.
 */
export function moduleScopeForPath(pathname: string): RouteModuleScope | null {
  const path = normalizeApiPath(pathname);
  if (path === null) return null;
  for (const [prefix, scope] of SORTED) {
    if (path === prefix || path.startsWith(prefix + "/")) return scope;
  }
  return null;
}

/** Convenience for route handlers: guard by the registry entry of `req`. */
export async function requireModuleForRequest(
  req: Request,
  orgId: string,
): Promise<Response | null> {
  const scope = moduleScopeForPath(new URL(req.url).pathname);
  if (!scope || scope === "platform") return null;
  return requireModule(scope, orgId, req.method);
}

// ════════════════════════════════════════════════════════════════════
// S02-10 — Role floor for mutating routes
// ════════════════════════════════════════════════════════════════════
//
// `withAuth()` without a role argument skipped the role block completely, so
// that a `viewer` — in the role model explicitly the read-only role — could
// delete ISMS assessments, change the risk propagation graph and create
// audit findings.
//
// Two levels:
//   1. `MUTATING_ROLE_REGISTRY` — functionally narrow role lists for the paths
//      named explicitly in the audit report.
//   2. `DEFAULT_MUTATING_ROLES` — the floor for everything else: every role
//      EXCEPT the pure read roles. Deliberately broad, because too narrow a
//      central default would lock out legitimate business users; it does,
//      however, close exactly the gap the finding describes.
//
// Explicit arguments to `withAuth(...)` always take precedence.

import type { UserRole } from "@grc/shared";
import { USER_ROLES } from "@grc/shared";

/** Roles that may only read. */
export const READ_ONLY_ROLES: readonly UserRole[] = ["viewer"];

export const DEFAULT_MUTATING_ROLES: readonly UserRole[] = USER_ROLES.filter(
  (r) => !READ_ONLY_ROLES.includes(r),
);

export const MUTATING_ROLE_REGISTRY: ReadonlyArray<
  readonly [string, readonly UserRole[]]
> = [
  // S02-06 — audit sign-off anchored in the hash chain
  [
    "/audit-mgmt/audits/[id]/sign-off",
    ["admin", "auditor", "external_auditor", "compliance_officer"],
  ],
  [
    "/audit-mgmt",
    [
      "admin",
      "auditor",
      "external_auditor",
      "risk_manager",
      "compliance_officer",
    ],
  ],
  // S02-10 — ISMS assessments, incidents, SoA
  [
    "/isms",
    [
      "admin",
      "ciso",
      "risk_manager",
      "control_owner",
      "security_analyst",
      "compliance_officer",
    ],
  ],
  // S02-10 — risk propagation graph
  ["/erm/propagation", ["admin", "risk_manager"]],
  ["/erm/predictions", ["admin", "risk_manager"]],
  ["/esg/materiality", ["admin", "esg_manager", "esg_contributor"]],
  // S02-07 — bulk export (the endpoint itself belongs to WP8, see WP3.md)
  ["/export/bulk", ["admin", "dpo", "compliance_officer"]],
  ["/compliance/simulator", ["admin", "risk_manager", "compliance_officer"]],
] as const;

const SORTED_ROLES = [...MUTATING_ROLE_REGISTRY].sort(
  (a, b) => b[0].split("/").length - a[0].split("/").length,
);

/** Effective role requirement for a mutating request without explicit roles. */
export function mutatingRolesForPath(pathname: string): readonly UserRole[] {
  const path = normalizeApiPath(pathname);
  if (path !== null) {
    for (const [prefix, roles] of SORTED_ROLES) {
      if (path === prefix || path.startsWith(prefix + "/")) return roles;
    }
  }
  return DEFAULT_MUTATING_ROLES;
}

// ════════════════════════════════════════════════════════════════════
// S02-03 — platform-wide configuration
// ════════════════════════════════════════════════════════════════════
//
// `feature_gate`, `subscription_plan`, `plugin`, `data_region` and
// `framework_mapping` have no `org_id`, no RLS and no policy; their write
// endpoints were protected only by `withAuth("admin")` — and `admin` is a
// role granted PER ORGANISATION. A tenant admin could therefore change the
// feature, billing and data sovereignty configuration of ALL tenants; for
// `framework_mapping` even `risk_manager` was enough.
//
// Write access to these paths now requires a platform admin
// (table `platform_admin`, migration 0411). The role can only be granted at
// the DB prompt — there is deliberately no API path for it.
export const PLATFORM_SCOPED_WRITE_PREFIXES: readonly string[] = [
  "/feature-gates",
  "/subscriptions/plans",
  "/plugins",
  "/data-sovereignty/regions",
  "/framework-mappings",
  "/template-packs",
  "/catalogs",
  // [OP-474] `xbrl_taxonomy` and `xbrl_tag` are reference data without
  // org_id, shared by every tenant.
  "/xbrl/taxonomies",
];

// [OP-520] Tenant-scoped sub-paths below a platform-scoped prefix. The
// `/plugins` prefix exists for the global `plugin` registry, but
// `plugin_installation`, `plugin_setting` and `plugin_execution_log` carry
// `org_id` and an RLS policy (migrations 0141 to 0143): installing,
// configuring and uninstalling a plugin is an organisation admin's decision
// and must not demand a platform administrator.
//
// [OP-522] `/plugins/log-retention` sets how long this organisation keeps
// its plugin execution log (organization.settings): an organisation admin's
// decision as well.
const TENANT_SCOPED_WRITE_EXCEPTIONS: readonly string[] = [
  "/plugins/installations",
  "/plugins/log-retention",
];

export function requiresPlatformAdmin(
  pathname: string,
  method: string,
): boolean {
  if (["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())) return false;
  const path = normalizeApiPath(pathname);
  if (path === null) return false;
  if (
    TENANT_SCOPED_WRITE_EXCEPTIONS.some(
      (p) => path === p || path.startsWith(p + "/"),
    )
  ) {
    return false;
  }
  return PLATFORM_SCOPED_WRITE_PREFIXES.some(
    (p) => path === p || path.startsWith(p + "/"),
  );
}
