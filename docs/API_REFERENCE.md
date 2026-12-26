<!-- GENERATED FILE — DO NOT EDIT BY HAND.
     Produced by scripts/generate-api-reference.mjs from the route tree under
     apps/web/src/app/api/. Regenerate with:

         node scripts/generate-api-reference.mjs

     [ARCTOS-FULL-2026-08-31 / WP12 · S14-15] The previous version of this file
     was hand-maintained. It documented 297 of 1.357 route paths (22 %) while
     presenting itself as the complete API reference, listed two endpoints that
     do not exist (one of them the audit-log integrity check) and two methods
     the routes do not export, and marked endpoints "(paginated)" that read no
     pagination parameter. Generating it is the only fix that does not drift
     again. -->

# ARCTOS API Reference

**Generated:** 2026-12-26 · **Source:** `apps/web/src/app/api/**/route.ts`

Base URL: `/api/v1`. Authentication is session-based (Auth.js); roles are
checked per organisation context.

## Coverage

| Metric | Value |
|---|---:|
| Route files | 1587 |
| Method/path operations | 2349 |
| Routes with an auth gate (`withAuth`) | 1526 |
| Routes with a module gate (`requireModule`) | 1075 |
| Routes reading a pagination parameter | 29 |
| Routes emitting RFC 7807 `problem+json` | 1502 |
| Routes outside `/api/v1` | 2 |

Every row below is derived from a file that exists; a path that is not listed
does not exist. `—` in a column means the route does not use that mechanism —
it is not a gap in this document.

**Columns**

- **Auth** — the roles passed to `withAuth(...)`. `session` = any
  authenticated user. `—` = no `withAuth` call (public, or token-authenticated;
  the public allowlist is `PUBLIC_EXACT_PATHS`/`PUBLIC_PREFIXES`/`PUBLIC_PATTERNS`
  in `packages/auth/src/rbac.ts`).
- **Module** — the `requireModule` gate key.
- **Pagination** — the query parameters the handler actually reads
  (S14-18). Four spellings are in use across the codebase; the canonical
  contract is documented in `docs/ADR-020-api-versioning.md`.
- **Errors** — `problem+json` where the route (or its `withErrorHandler`
  wrapper) emits RFC 7807 per ADR-021, `legacy {error}` otherwise (S14-16).


## Outside `/api/v1`

> ADR-020 states "All REST endpoints live under `/api/v1/**`".
> These 2 do not, and the ADR names no exception (S14-17 / D10).

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| *(none exported)* | `/api/auth/:nextauth*` | — | — | — | — |  |
| GET | `/api/health` | — | — | — | — |  |

## Academy

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/academy/certificates` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/academy/courses` | session | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/academy/courses/:id` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/academy/dashboard` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/academy/enrollments` | session | — | — | problem+json (wrapper) |  |
| PATCH | `/api/v1/academy/enrollments/:id/progress` | session | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/academy/enrollments/bulk` | admin | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/academy/lessons` | session | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/academy/lessons/:id` | session | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/academy/quiz-attempts` | session | — | — | problem+json (wrapper) |  |

## Access Log

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/access-log` | admin, auditor | — | — | problem+json (wrapper) |  |

## Admin

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/admin/abac/audit` | admin | — | limit, offset | problem+json (wrapper) |  |
| GET, POST | `/api/v1/admin/abac/policies` | admin | — | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/admin/abac/policies/:id` | admin | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/admin/abac/test` | admin | — | — | problem+json (wrapper) |  |
| GET, POST, PUT, DELETE | `/api/v1/admin/api-keys` | — | — | — | — |  |
| GET, PUT | `/api/v1/admin/branding` | session | — | — | problem+json (wrapper) | GET/PUT /api/v1/admin/branding |
| GET, POST, DELETE | `/api/v1/admin/calendar/holidays` | session | — | — | problem+json (wrapper) | GET/POST/DELETE /api/v1/admin/calendar/holidays |
| GET | `/api/v1/admin/connectors` | admin | — | — | problem+json (wrapper) | #NIGHT-036: /admin/connectors discovery — connector configs are scattered across /api/v1/{cloud-connectors,ide |
| GET, POST | `/api/v1/admin/custom-fields` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/admin/custom-fields/:entityType` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/admin/integrations` | session | — | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/admin/languages` | session | — | — | problem+json (wrapper) | Sprint 21: Organization Language Configuration API GET /api/v1/admin/languages — get org language config |
| GET | `/api/v1/admin/license` | session | — | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/admin/org-hierarchy` | admin | — | — | problem+json (wrapper) |  |
| GET, POST, PUT, DELETE | `/api/v1/admin/organizations` | — | — | — | problem+json | #NIGHT-036: /api/v1/admin/organizations 308-redirect to the canonical /api/v1/organizations. |
| POST | `/api/v1/admin/performance/cache-invalidate` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/admin/performance/cache-stats` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/admin/performance/slow-queries` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/admin/rls-audit` | admin | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/admin/roles` | admin | — | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/admin/roles/:id` | admin | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/admin/roles/:id/users` | admin | — | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/admin/roles/:id/users/:userId` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/admin/scim/logs` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/admin/scim/stats` | admin | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/admin/scim/tokens` | admin | — | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/admin/scim/tokens/:id` | admin | — | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/admin/settings` | session | — | — | problem+json (wrapper) | GET/PUT /api/v1/admin/settings |
| GET, POST, PUT, DELETE | `/api/v1/admin/sso` | admin | — | — | problem+json (wrapper) |  |
| GET, POST, PUT, DELETE | `/api/v1/admin/sso-providers` | — | — | — | — |  |
| POST | `/api/v1/admin/sso/discover` | admin | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/admin/sso/metadata` | admin | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/admin/sso/test` | admin | — | — | problem+json (wrapper) |  |
| GET, POST, PUT, DELETE | `/api/v1/admin/users` | — | — | — | problem+json | #NIGHT-036: /api/v1/admin/users 308-redirect to the canonical /api/v1/users — the latter is reachable by every |

## Agents

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/agents` | admin | — | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/agents/:id` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/agents/:id/log` | admin | — | limit, offset | problem+json (wrapper) |  |
| POST | `/api/v1/agents/:id/run` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/agents/dashboard` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/agents/recommendations` | admin | — | limit, offset | problem+json (wrapper) |  |
| PUT | `/api/v1/agents/recommendations/:id` | admin | — | — | problem+json (wrapper) |  |

## Ai

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| POST | `/api/v1/ai/control-suggestions` | admin, risk_manager, control_owner | ics | — | problem+json (wrapper) | AI-generated control suggestions for a risk |
| POST | `/api/v1/ai/draft-policy` | admin, risk_manager, control_owner, dpo, process_owner, ciso | dms | — | problem+json (wrapper) | AI-Assist #1: POST /api/v1/ai/draft-policy |
| POST | `/api/v1/ai/explain-gap` | admin, ciso, risk_manager, control_owner, auditor | isms | — | problem+json (wrapper) | AI-Assist #3: POST /api/v1/ai/explain-gap |
| GET | `/api/v1/ai/features` | session | — | — | problem+json (wrapper) | self-classification of the AI functions (EU AI Act) |
| GET, PUT | `/api/v1/ai/policy` | admin, dpo, ciso, compliance_officer | — | — | problem+json (wrapper) | GET/PUT /api/v1/ai/policy — the organisation's AI egress policy |
| GET | `/api/v1/ai/providers` | admin | — | — | problem+json (wrapper) | [ARCTOS-FULL-2026-08-31 / WP6 · S05-02, S05-03] The catalogue now names, for every provider, the processing ju |
| POST | `/api/v1/ai/rcm-gap-analysis` | admin, risk_manager | erm | — | problem+json (wrapper) | AI-driven RCM gap analysis |
| POST | `/api/v1/ai/root-cause-patterns` | admin, risk_manager, auditor | audit | — | problem+json (wrapper) | AI pattern detection across findings |
| GET | `/api/v1/ai/router/health` | session | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/ai/suggest-controls` | admin, risk_manager, control_owner | erm | — | problem+json (wrapper) | AI-Assist #2: POST /api/v1/ai/suggest-controls |
| POST | `/api/v1/ai/test-plan` | admin, risk_manager, auditor, control_owner | ics | — | problem+json (wrapper) | AI-generated test plan for a control |
| GET | `/api/v1/ai/usage` | admin | — | — | problem+json (wrapper) |  |

## Ai Act

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/ai-act/annual-report/:year` | admin, risk_manager, auditor | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/ai-act/annual-report/:year/pdf` | admin, risk_manager, auditor | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/ai-act/authority` | admin, risk_manager, dpo, auditor, viewer | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/ai-act/conformity-assessments` | admin, risk_manager, dpo | isms | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/ai-act/conformity-assessments/:id` | admin, risk_manager, dpo, auditor, viewer | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/ai-act/corrective-actions` | admin, risk_manager, dpo, auditor, viewer | isms | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/ai-act/corrective-actions/:id` | admin, risk_manager, dpo, auditor, viewer | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/ai-act/dashboard` | admin, risk_manager, dpo, auditor, viewer | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/ai-act/framework-mappings` | admin, risk_manager, dpo | isms | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/ai-act/framework-mappings/:id` | admin, risk_manager, dpo, auditor, viewer | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/ai-act/frias` | admin, risk_manager, dpo | isms | limit, page | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/ai-act/frias/:id` | admin, risk_manager, dpo, auditor, viewer | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/ai-act/frias/:id/quality-check` | admin, risk_manager, dpo | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/ai-act/gpai` | admin, risk_manager, dpo, auditor, viewer | isms | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/ai-act/gpai/:id` | admin, risk_manager, dpo, auditor, viewer | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/ai-act/gpai/:id/classify-risk` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/ai-act/gpai/:id/obligations-check` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/ai-act/incidents` | admin, risk_manager, dpo, auditor, viewer | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/ai-act/incidents-monitor` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/ai-act/incidents-monitor/pdf` | session | isms | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/ai-act/incidents/:id` | admin, risk_manager, dpo, auditor, viewer | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/ai-act/incidents/:id/overdue-check` | session | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/ai-act/incidents/classify-deadline` | admin, risk_manager, dpo | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/ai-act/oversight-logs` | admin, risk_manager, dpo, control_owner | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/ai-act/penalties` | admin, risk_manager, dpo, auditor, viewer | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/ai-act/prohibited` | admin, risk_manager, dpo, auditor, viewer | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/ai-act/qms` | admin, risk_manager, dpo, auditor, viewer | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/ai-act/qms/:id/gap-analysis` | session | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/ai-act/systems` | admin, risk_manager, dpo | isms | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/ai-act/systems/:id` | admin, risk_manager, dpo, auditor, viewer | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/ai-act/systems/:id/annex-iv-check` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/ai-act/systems/:id/ce-marking-gate` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/ai-act/systems/:id/classify` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/ai-act/systems/:id/conformity-checklist` | admin, risk_manager, auditor | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/ai-act/systems/:id/data-governance-check` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/ai-act/systems/:id/declaration-of-conformity` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/ai-act/systems/:id/deployer-compliance` | admin, risk_manager, dpo | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/ai-act/systems/:id/fria-required` | admin, risk_manager, dpo | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/ai-act/systems/:id/logging-check` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/ai-act/systems/:id/oversight-check` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/ai-act/systems/:id/post-market-plan-check` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/ai-act/systems/:id/select-procedure` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/ai-act/systems/:id/substantial-change-check` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/ai-act/systems/:id/transition-stage` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/ai-act/systems/:id/transparency-check` | admin, risk_manager, dpo | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/ai-act/transparency-entries` | admin, risk_manager, dpo | isms | limit, page | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/ai-act/transparency-entries/:id` | admin, risk_manager, dpo, auditor, viewer | isms | — | problem+json (wrapper) |  |

## Api Keys

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/api-keys` | admin | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/api-keys/:id` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/api-keys/scopes` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/api-keys/usage` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/api-keys/usage/stats` | admin | — | — | problem+json (wrapper) |  |

## Approvals

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/approvals` | admin | — | — | problem+json |  |
| GET, PATCH, DELETE | `/api/v1/approvals/:id` | admin | — | — | problem+json |  |
| GET, POST | `/api/v1/approvals/requests` | session | — | — | problem+json |  |
| GET | `/api/v1/approvals/requests/:id` | session | — | — | problem+json |  |
| POST | `/api/v1/approvals/requests/:id/cancel` | session | — | — | problem+json |  |
| POST | `/api/v1/approvals/requests/:id/decide` | session | — | — | problem+json |  |

## Asset Classification Overrides

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/asset-classification-overrides` | session | — | — | problem+json (wrapper) |  |
| GET, DELETE | `/api/v1/asset-classification-overrides/:id` | session | — | — | legacy `{error}` | single read DELETE /api/v1/asset-classification-overrides/[id]   — operator |
| POST | `/api/v1/asset-classification-overrides/:id/approve` | admin, risk_manager, ciso | — | — | legacy `{error}` |  |
| POST | `/api/v1/asset-classification-overrides/:id/reject` | admin, risk_manager, ciso | — | — | legacy `{error}` |  |

## Assets

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/assets` | admin | — | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/assets/:id` | session | — | — | problem+json (wrapper) |  |
| PUT | `/api/v1/assets/:id/attack-surface` | admin, ciso, risk_manager | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/assets/:id/classification-override` | admin, risk_manager, ciso, control_owner | — | — | legacy `{error}` |  |
| GET, POST, DELETE | `/api/v1/assets/:id/connections` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/assets/:id/effective-cia` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/assets/:id/effective-classification` | session | — | — | legacy `{error}` |  |
| GET | `/api/v1/assets/:id/transitions` | session | isms | — | legacy `{error}` |  |
| GET | `/api/v1/assets/:id/work-items` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/assets/hierarchy` | session | — | — | problem+json (wrapper) |  |

## Assurance

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/assurance/scores` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/assurance/scores/:module` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/assurance/trend` | admin, risk_manager | — | — | problem+json (wrapper) |  |

## Audit

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/audit/dashboard/sla-compliance` | session | audit | — | problem+json (wrapper) | [OP-346] Data source of the catalogue widget `kpi_audit_sla` (migration 0030). The catalogue named this path a |
| GET, POST | `/api/v1/audit/samples` | session | audit | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/audit/samples/:id` | session | audit | — | legacy `{error}` |  |
| POST | `/api/v1/audit/samples/:id/draw` | admin, auditor, risk_manager, compliance_officer | audit | — | legacy `{error}` |  |
| POST | `/api/v1/audit/samples/:id/reset` | admin, auditor, risk_manager, compliance_officer | audit | — | legacy `{error}` |  |
| POST | `/api/v1/audit/samples/:id/results` | admin, auditor, risk_manager, compliance_officer | audit | — | legacy `{error}` |  |
| POST | `/api/v1/audit/samples/calculate` | session | audit | — | problem+json (wrapper) |  |

## Audit Log

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/audit-log` | admin, auditor, dpo | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/audit-log/anchor` | admin, auditor | — | limit | problem+json (wrapper) |  |
| POST | `/api/v1/audit-log/anchor/upgrade` | admin, auditor | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/audit-log/archive` | admin, auditor | — | — | problem+json |  |
| GET | `/api/v1/audit-log/integrity` | admin, auditor, ciso, compliance_officer | — | — | problem+json |  |
| GET | `/api/v1/audit-log/integrity/continuity` | admin, auditor, ciso, compliance_officer | — | — | problem+json | Wave-24-C1 |

## Audit Mgmt

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/audit-mgmt/analytics/imports` | session | audit | — | problem+json (wrapper) |  |
| POST | `/api/v1/audit-mgmt/analytics/imports/:id/analyze` | session | audit | — | problem+json (wrapper) |  |
| GET | `/api/v1/audit-mgmt/analytics/imports/:id/results` | session | audit | — | problem+json (wrapper) |  |
| POST | `/api/v1/audit-mgmt/analytics/results/:id/create-finding` | admin, auditor | audit | — | problem+json (wrapper) |  |
| GET | `/api/v1/audit-mgmt/analytics/templates` | session | audit | — | problem+json (wrapper) |  |
| GET | `/api/v1/audit-mgmt/audit-impact-kris` | session | audit | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/audit-mgmt/auditor-profiles` | admin, auditor, risk_manager | audit | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/audit-mgmt/auditor-profiles/:id` | admin, auditor, risk_manager | audit | — | problem+json (wrapper) |  |
| GET | `/api/v1/audit-mgmt/auditors` | session | audit | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/audit-mgmt/audits` | admin, auditor, risk_manager | audit | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/audit-mgmt/audits/:id` | session | audit | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/audit-mgmt/audits/:id/activities` | admin, auditor | audit | — | problem+json (wrapper) |  |
| GET | `/api/v1/audit-mgmt/audits/:id/activities/schema` | session | audit | — | legacy `{error}` | Wave-24-D5 |
| POST | `/api/v1/audit-mgmt/audits/:id/ai/generate-checklist` | admin, auditor, compliance_officer | audit | — | problem+json (wrapper) | Audit Overhaul Phase 3: AI checklist generator from framework + scope. [ARCTOS-FULL-2026-08-31 / WP6 · S05-06, |
| POST | `/api/v1/audit-mgmt/audits/:id/ai/suggest-findings` | admin, auditor, compliance_officer | audit | — | problem+json (wrapper) | Audit Overhaul Phase 3: AI finding-suggester from nonconforming checklist items. |
| POST | `/api/v1/audit-mgmt/audits/:id/audit-pack` | admin, auditor, compliance_officer, quality_manager | audit | — | problem+json (wrapper) | Audit Overhaul Phase 2: per-audit ZIP audit-pack. |
| POST | `/api/v1/audit-mgmt/audits/:id/bulk-create-findings` | admin, auditor | audit | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/audit-mgmt/audits/:id/checklists` | admin, auditor | audit | — | problem+json (wrapper) |  |
| GET, DELETE | `/api/v1/audit-mgmt/audits/:id/checklists/:checklistId` | session | audit | — | problem+json (wrapper) |  |
| POST | `/api/v1/audit-mgmt/audits/:id/checklists/:checklistId/duplicate` | admin, auditor | audit | — | problem+json (wrapper) |  |
| GET | `/api/v1/audit-mgmt/audits/:id/checklists/:checklistId/export` | session | audit | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/audit-mgmt/audits/:id/checklists/:checklistId/items` | session | audit | — | problem+json (wrapper) |  |
| PUT | `/api/v1/audit-mgmt/audits/:id/checklists/:checklistId/items/:itemId` | admin, auditor | audit | — | problem+json (wrapper) |  |
| POST | `/api/v1/audit-mgmt/audits/:id/checklists/:checklistId/items/:itemId/create-finding` | admin, auditor | audit | — | problem+json (wrapper) |  |
| POST | `/api/v1/audit-mgmt/audits/:id/checklists/generate` | admin, auditor | audit | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/audit-mgmt/audits/:id/checklists/import` | admin, auditor | audit | — | problem+json (wrapper) |  |
| GET | `/api/v1/audit-mgmt/audits/:id/closure-readiness` | session | audit | — | problem+json (wrapper) |  |
| GET | `/api/v1/audit-mgmt/audits/:id/racm` | session | audit | — | problem+json (wrapper) | Audit Overhaul Phase 2: Audit-scope RACM view. |
| GET | `/api/v1/audit-mgmt/audits/:id/report` | session | audit | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/audit-mgmt/audits/:id/resources` | admin, auditor, risk_manager | audit | — | problem+json (wrapper) | auditors allocated to an audit POST /api/v1/audit-mgmt/audits/[id]/resources — allocate an auditor |
| GET | `/api/v1/audit-mgmt/audits/:id/scope-aggregation` | session | audit | — | problem+json (wrapper) | Audit Overhaul Phase 2: Scope-aggregation — what does this audit touch. Returns findings grouped by linked pro |
| GET, POST | `/api/v1/audit-mgmt/audits/:id/sign-off` | session | audit | — | problem+json (wrapper) | Audit Overhaul Phase 1: hash-chain anchored sign-off per audit. |
| PUT | `/api/v1/audit-mgmt/audits/:id/status` | admin, auditor, risk_manager | audit | — | legacy `{error}` |  |
| GET | `/api/v1/audit-mgmt/audits/:id/transitions` | session | audit | — | legacy `{error}` |  |
| GET | `/api/v1/audit-mgmt/audits/:id/transitions/blockers` | session | audit | — | problem+json (wrapper) | Audit Overhaul Phase 1: discovery — what gates block the next transition? |
| GET | `/api/v1/audit-mgmt/continuous-exceptions` | admin, auditor, risk_manager | audit | — | problem+json (wrapper) |  |
| POST | `/api/v1/audit-mgmt/continuous-exceptions/:id/acknowledge` | admin, auditor | audit | — | problem+json (wrapper) |  |
| POST | `/api/v1/audit-mgmt/continuous-exceptions/:id/escalate` | admin, auditor | audit | — | problem+json (wrapper) |  |
| POST | `/api/v1/audit-mgmt/continuous-exceptions/:id/false-positive` | admin, auditor | audit | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/audit-mgmt/continuous-rules` | admin, auditor, risk_manager | audit | — | problem+json (wrapper) |  |
| PATCH | `/api/v1/audit-mgmt/continuous-rules/:id` | admin, auditor | audit | — | problem+json (wrapper) |  |
| GET | `/api/v1/audit-mgmt/continuous-rules/:id/results` | admin, auditor, risk_manager | audit | — | problem+json (wrapper) |  |
| GET | `/api/v1/audit-mgmt/dashboard` | session | audit | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/audit-mgmt/plans` | admin, auditor, risk_manager | audit | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/audit-mgmt/plans/:id` | session | audit | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/audit-mgmt/plans/:id/items` | admin, auditor, risk_manager | audit | — | problem+json (wrapper) |  |
| PUT | `/api/v1/audit-mgmt/plans/:id/status` | admin, auditor, risk_manager | audit | — | problem+json (wrapper) |  |
| GET | `/api/v1/audit-mgmt/plans/suggest` | admin, auditor, risk_manager | audit | limit | problem+json (wrapper) |  |
| GET, POST | `/api/v1/audit-mgmt/qa-review` | admin, auditor | audit | — | problem+json (wrapper) |  |
| PATCH | `/api/v1/audit-mgmt/qa-review/:id/checklist` | admin, auditor | audit | — | problem+json (wrapper) |  |
| POST | `/api/v1/audit-mgmt/qa-review/:id/complete` | admin, auditor | audit | — | problem+json (wrapper) |  |
| GET | `/api/v1/audit-mgmt/resource-planning` | admin, auditor, risk_manager | audit | — | problem+json (wrapper) |  |
| GET | `/api/v1/audit-mgmt/templates` | admin, auditor | audit | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/audit-mgmt/time-entries` | admin, auditor | audit | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/audit-mgmt/universe` | admin, auditor, risk_manager | audit | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/audit-mgmt/universe/:id` | session | audit | — | problem+json (wrapper) |  |
| GET | `/api/v1/audit-mgmt/universe/coverage` | session | audit | — | problem+json (wrapper) | #WAVE6-CROSS-03: GET /api/v1/audit-mgmt/universe/coverage was 500 because the path landed on /universe/[id]/ro |
| GET, POST | `/api/v1/audit-mgmt/working-papers` | admin, auditor, risk_manager | audit | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/audit-mgmt/working-papers/:id` | admin, auditor, risk_manager | audit | — | problem+json (wrapper) |  |
| POST | `/api/v1/audit-mgmt/working-papers/:id/review-notes` | admin, auditor | audit | — | problem+json (wrapper) |  |
| POST | `/api/v1/audit-mgmt/working-papers/:id/transition` | admin, auditor | audit | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/audit-mgmt/working-papers/folders` | admin, auditor, risk_manager | audit | — | problem+json (wrapper) | folders of an audit POST /api/v1/audit-mgmt/working-papers/folders?auditId=... — create a folder |
| PATCH | `/api/v1/audit-mgmt/wp-review-notes/:id` | admin, auditor | audit | — | problem+json (wrapper) |  |
| POST | `/api/v1/audit-mgmt/wp-review-notes/:id/replies` | admin, auditor | audit | — | problem+json (wrapper) |  |

## Auth

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| POST | `/api/v1/auth/admin-login` | — | — | — | problem+json |  |
| POST | `/api/v1/auth/change-password` | — | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/auth/forgot-password` | — | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/auth/register` | — | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/auth/reset-password` | — | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/auth/set-password` | — | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/auth/sso/config` | — | — | — | problem+json |  |
| GET | `/api/v1/auth/sso/oidc/callback` | — | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/auth/sso/oidc/login` | — | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/auth/sso/saml/callback` | — | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/auth/sso/saml/login` | — | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/auth/switch-org` | — | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/auth/verify-email` | — | — | — | problem+json |  |

## Automation

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/automation/dashboard` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/automation/entity-fields` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/automation/executions` | admin | — | — | problem+json |  |
| GET, POST | `/api/v1/automation/rules` | admin | — | — | problem+json |  |
| GET, PUT, DELETE | `/api/v1/automation/rules/:id` | admin | — | — | problem+json (wrapper) |  |
| PUT | `/api/v1/automation/rules/:id/activate` | admin | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/automation/rules/:id/test` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/automation/templates` | admin | — | — | problem+json |  |

## Bcms

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/bcms/bia` | admin, risk_manager, bcm_manager | bcms | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/bcms/bia/:id` | session | bcms | — | problem+json (wrapper) |  |
| POST | `/api/v1/bcms/bia/:id/finalize` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| GET | `/api/v1/bcms/bia/:id/gate-check` | session | bcms | — | problem+json (wrapper) |  |
| POST | `/api/v1/bcms/bia/:id/generate-process-impacts` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| GET | `/api/v1/bcms/bia/:id/heatmap` | session | bcms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/bcms/bia/:id/impacts` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| GET | `/api/v1/bcms/bia/:id/impacts/heatmap` | session | bcms | — | problem+json (wrapper) |  |
| POST | `/api/v1/bcms/bia/:id/start` | admin, risk_manager | bcms | — | legacy `{error}` |  |
| GET, POST | `/api/v1/bcms/bia/:id/suppliers` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| GET | `/api/v1/bcms/bia/:id/transitions` | session | bcms | — | legacy `{error}` |  |
| GET | `/api/v1/bcms/bia/export` | session | bcms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/bcms/contact-trees` | session | bcms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/bcms/contact-trees/:treeId/nodes` | session | bcms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/bcms/crisis` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/bcms/crisis/:id` | session | bcms | — | legacy `{error}` |  |
| POST | `/api/v1/bcms/crisis/:id/activate` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| GET | `/api/v1/bcms/crisis/:id/dora-timer` | session | bcms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/bcms/crisis/:id/log` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/bcms/crisis/:id/notify` | admin, risk_manager | bcms | — | problem+json (wrapper) | alert a contact tree for a crisis GET  /api/v1/bcms/crisis/[id]/notify — the crisis communication log |
| POST | `/api/v1/bcms/crisis/:id/resolve` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/bcms/crisis/:id/team` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/bcms/crisis/:id/team/:memberId` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| POST | `/api/v1/bcms/crisis/:id/transition` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| GET | `/api/v1/bcms/crisis/dashboard` | — | — | — | problem+json | #NIGHT-031: GET /api/v1/bcms/crisis/dashboard was crashing with 500 because the request was being routed to th |
| GET | `/api/v1/bcms/dashboard` | session | bcms | — | problem+json (wrapper) |  |
| GET | `/api/v1/bcms/dashboards` | admin, risk_manager, control_owner, process_owner, auditor, viewer | bcms | — | problem+json (wrapper) |  |
| POST | `/api/v1/bcms/erm-sync` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| GET | `/api/v1/bcms/exercise-scenarios` | session | bcms | — | problem+json (wrapper) | [OP-397] GET /api/v1/bcms/exercise-scenarios — the platform-wide scenario templates (bc_exercise_scenario has  |
| GET, POST | `/api/v1/bcms/exercises` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/bcms/exercises/:id` | session | bcms | — | legacy `{error}` |  |
| POST | `/api/v1/bcms/exercises/:id/complete` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/bcms/exercises/:id/findings` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| GET | `/api/v1/bcms/exercises/:id/gate-check` | session | bcms | — | problem+json (wrapper) |  |
| GET, POST, PATCH | `/api/v1/bcms/exercises/:id/injects` | admin, risk_manager | bcms | — | problem+json (wrapper) | [OP-397] Injects of an exercise run against a scenario template. |
| GET, POST | `/api/v1/bcms/exercises/:id/lessons` | session | bcms | — | problem+json (wrapper) |  |
| GET | `/api/v1/bcms/exercises/:id/report` | session | bcms | — | problem+json (wrapper) |  |
| POST | `/api/v1/bcms/exercises/:id/transition` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| GET | `/api/v1/bcms/exercises/:id/transitions` | session | bcms | — | legacy `{error}` |  |
| GET | `/api/v1/bcms/exercises/upcoming` | session | bcms | limit | problem+json (wrapper) | #NIGHT-032: GET /api/v1/bcms/exercises/upcoming crashed because the path was caught by the dynamic [id] handle |
| GET, POST | `/api/v1/bcms/plans` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/bcms/plans/:id` | session | bcms | — | problem+json (wrapper) |  |
| GET | `/api/v1/bcms/plans/:id/gate-check` | session | bcms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/bcms/plans/:id/procedures` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| PUT, DELETE | `/api/v1/bcms/plans/:id/procedures/:procId` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/bcms/plans/:id/resources` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| PUT | `/api/v1/bcms/plans/:id/status` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| POST | `/api/v1/bcms/plans/:id/transition` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| GET | `/api/v1/bcms/readiness-monitor` | session | bcms | — | problem+json (wrapper) |  |
| GET | `/api/v1/bcms/readiness-monitor/pdf` | session | bcms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/bcms/recovery-procedures` | session | bcms | — | problem+json (wrapper) |  |
| GET | `/api/v1/bcms/resilience/score` | session | bcms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/bcms/strategies` | admin, risk_manager | bcms | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/bcms/strategies/:id` | session | bcms | — | problem+json (wrapper) |  |

## Bi Reports

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/bi-reports` | session | reporting | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/bi-reports/:id` | session | reporting | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/bi-reports/brand-config` | session | reporting | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/bi-reports/data-sources` | session | reporting | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/bi-reports/data-sources/:id` | session | reporting | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/bi-reports/executions` | session | reporting | — | problem+json (wrapper) |  |
| GET | `/api/v1/bi-reports/executions/:id` | session | reporting | — | problem+json (wrapper) |  |
| GET | `/api/v1/bi-reports/executions/:id/download` | session | reporting | — | problem+json (wrapper) | the file of a completed run |
| GET, POST | `/api/v1/bi-reports/queries` | session | reporting | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/bi-reports/queries/:id` | session | reporting | — | problem+json (wrapper) |  |
| POST | `/api/v1/bi-reports/queries/execute` | admin, risk_manager | reporting | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/bi-reports/scheduled` | session | reporting | — | problem+json (wrapper) |  |
| PATCH, DELETE | `/api/v1/bi-reports/scheduled/:id` | admin, risk_manager | reporting | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/bi-reports/shares` | session | reporting | — | problem+json (wrapper) |  |
| PATCH, DELETE | `/api/v1/bi-reports/shares/:id` | admin, risk_manager | reporting | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/bi-reports/widgets` | session | reporting | — | problem+json (wrapper) |  |
| PATCH, DELETE | `/api/v1/bi-reports/widgets/:id` | admin, risk_manager | reporting | — | problem+json (wrapper) |  |

## Billing

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/billing/invoices` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/billing/invoices/:id` | admin | — | — | problem+json (wrapper) |  |

## Bpm

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/bpm/kpis` | admin, process_owner, risk_manager | bpm | — | problem+json (wrapper) |  |
| POST | `/api/v1/bpm/kpis/measurements` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/bpm/kpis/overview` | admin, process_owner, risk_manager | bpm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/bpm/maturity` | admin, process_owner, risk_manager | bpm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/bpm/mining` | admin, process_owner, risk_manager | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/bpm/mining/:id/analysis` | admin, process_owner, risk_manager | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/bpm/my-homepage` | admin, risk_manager, control_owner, process_owner, auditor, viewer | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/bpm/my-processes` | session | bpm | — | problem+json (wrapper) | Process-Portal (Endanwender): "Meine Prozesse". |
| GET | `/api/v1/bpm/my-processes/:id` | session | bpm | — | problem+json (wrapper) | Process-Portal (Endanwender): read-only detail of a PUBLISHED process. |
| GET, POST, PUT, DELETE | `/api/v1/bpm/templates` | admin, process_owner, risk_manager, viewer | bpm | — | problem+json (wrapper) |  |
| POST | `/api/v1/bpm/templates/:id/adopt` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/bpm/vsm` | admin, process_owner, risk_manager | bpm | — | problem+json (wrapper) |  |

## Branding

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/branding/css/:orgId` | — | — | — | problem+json |  |

## Budget

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/budget` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/budget/:year` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| POST, PUT | `/api/v1/budget/:year/approve` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/budget/:year/dashboard` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/budget/:year/forecast` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| GET, POST, PUT | `/api/v1/budget/:year/lines` | admin, risk_manager | — | — | problem+json |  |
| POST | `/api/v1/budget/:year/submit` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/budget/:year/vs-actual` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/budget/burn-rate` | admin, risk_manager, auditor | — | — | problem+json (wrapper) | [OP-346] Data source of the catalogue widget `special_budget_burnrate` (migration 0030). The catalogue named t |
| GET | `/api/v1/budget/costs` | admin, risk_manager, auditor | — | — | problem+json |  |
| GET | `/api/v1/budget/executive-report/:year` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/budget/report/:year` | admin, risk_manager, auditor | — | — | problem+json |  |
| GET | `/api/v1/budget/report/:year/export` | admin, risk_manager, auditor | — | — | problem+json |  |
| POST | `/api/v1/budget/report/:year/send` | admin, risk_manager | — | — | problem+json |  |
| GET | `/api/v1/budget/roi` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/budget/roi/scenario` | admin, risk_manager | — | — | problem+json |  |
| GET, POST | `/api/v1/budget/time` | session | — | — | problem+json |  |
| PATCH, DELETE | `/api/v1/budget/time/:id` | session | — | — | problem+json |  |
| GET | `/api/v1/budget/time/department-analysis` | admin, risk_manager, auditor | — | — | problem+json |  |
| GET | `/api/v1/budget/usage` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |

## Budgets

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/budgets` | session | — | — | problem+json (wrapper) |  |

## Calendar

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/calendar` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/calendar/capacity-heatmap` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/calendar/events` | session | — | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/calendar/events/:id` | session | — | — | problem+json (wrapper) |  |
| POST, DELETE | `/api/v1/calendar/events/:id/completions` | session | — | — | problem+json (wrapper) | [OP-501] Completion of a single occurrence of a compliance calendar event. |
| GET | `/api/v1/calendar/ical/:token` | session | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/calendar/ical/generate-token` | session | — | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/calendar/ical/revoke-token` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/calendar/templates` | session | — | — | problem+json (wrapper) | [OP-501] GET /api/v1/calendar/templates — the compliance calendar templates (platform catalog c1040000-…, migr |
| POST | `/api/v1/calendar/templates/apply` | session | — | — | problem+json (wrapper) | [OP-501] POST /api/v1/calendar/templates/apply — "create from template". |
| GET | `/api/v1/calendar/upcoming` | session | — | limit | problem+json (wrapper) |  |

## Catalog References

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST, DELETE | `/api/v1/catalog-references` | session | — | — | problem+json (wrapper) |  |

## Catalogs

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/catalogs` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/catalogs/active-entries` | session | — | limit | problem+json (wrapper) | Returns catalog entries from catalogs activated for the current org. |
| GET | `/api/v1/catalogs/controls` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/catalogs/controls/:catalogId/entries` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/catalogs/controls/:catalogId/entries/:entryId` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/catalogs/lifecycle-roadmap` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/catalogs/mappings` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/catalogs/objects` | session | — | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/catalogs/objects/:id` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/catalogs/objects/:id/lifecycle-phases` | session | — | — | problem+json (wrapper) |  |
| PUT, DELETE | `/api/v1/catalogs/objects/:id/lifecycle-phases/:phaseId` | admin, risk_manager, control_owner, process_owner | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/catalogs/presets` | admin, risk_manager, auditor, viewer | — | — | problem+json (wrapper) | list available compliance-package presets POST /api/v1/catalogs/presets/activate — activate all catalogs of a  |
| GET | `/api/v1/catalogs/risks` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/catalogs/risks/:catalogId/entries` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/catalogs/risks/:catalogId/entries/:entryId` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/catalogs/where-used/:entryId` | session | — | limit, offset | problem+json (wrapper) |  |

## Cert Wizard

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/cert-wizard/assessments` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/cert-wizard/assessments/:id` | admin, risk_manager, auditor, viewer | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/cert-wizard/dashboard` | admin, risk_manager, auditor, viewer | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/cert-wizard/evidence-packages` | admin, risk_manager, auditor | audit | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/cert-wizard/evidence-packages/:id` | admin, risk_manager, auditor, viewer | audit | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/cert-wizard/mock-audits` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/cert-wizard/mock-audits/:id` | admin, risk_manager, auditor, viewer | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/cert-wizard/templates` | admin, risk_manager, auditor, viewer | — | — | problem+json (wrapper) | list available templates (one per active control catalog) POST /api/v1/cert-wizard/templates/instantiate     — |

## Cloud Connectors

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/cloud-connectors/dashboard` | session | ics | — | problem+json |  |
| GET, POST | `/api/v1/cloud-connectors/executions` | admin, risk_manager, control_owner | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/cloud-connectors/snapshots` | session | ics | — | problem+json |  |
| GET, POST | `/api/v1/cloud-connectors/suites` | admin, risk_manager | ics | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/cloud-connectors/suites/:id` | session | ics | — | problem+json (wrapper) |  |

## Community

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/community/contributions` | session | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/community/contributions/:id` | session | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/community/contributions/:id/review` | admin | — | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/community/edition-config` | session | — | — | problem+json (wrapper) |  |

## Compliance

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/compliance` | — | — | — | — | #NIGHT-014: /api/v1/compliance root returned 404 — only sub-routes exist. |
| GET | `/api/v1/compliance/calendar` | session | reporting | — | problem+json (wrapper) |  |
| GET | `/api/v1/compliance/cci` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/compliance/cci/configuration` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/compliance/cci/departments` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/compliance/cci/export` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/compliance/cci/factors` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/compliance/cci/history` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/compliance/coverage` | session | ics | — | problem+json (wrapper) | Cross-framework coverage rollup. |
| GET | `/api/v1/compliance/frameworks` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/compliance/frameworks/:code` | session | — | limit, offset | legacy `{error}` |  |
| GET | `/api/v1/compliance/score` | session | ics | — | problem+json (wrapper) | single-number compliance posture (0-100). |
| GET | `/api/v1/compliance/simulator/compare` | session | ics | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/compliance/simulator/simulations` | session | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/compliance/simulator/simulations/:id` | session | ics | — | problem+json (wrapper) |  |

## Connectors

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/connectors` | admin, risk_manager, control_owner | ics | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/connectors/:id` | session | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/connectors/:id/artifacts` | session | ics | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/connectors/:id/credentials` | admin | ics | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/connectors/:id/health` | session | ics | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/connectors/:id/schedules` | admin, risk_manager | ics | — | problem+json (wrapper) |  |
| PATCH, DELETE | `/api/v1/connectors/:id/schedules/:scheduleId` | admin, risk_manager | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/connectors/:id/test-results` | session | ics | — | problem+json (wrapper) |  |
| POST | `/api/v1/connectors/:id/test-run` | admin, risk_manager, control_owner | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/connectors/dashboard` | session | ics | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/connectors/freshness-config` | admin, risk_manager, control_owner | ics | — | problem+json (wrapper) |  |
| PATCH, DELETE | `/api/v1/connectors/freshness-config/:id` | admin, risk_manager, control_owner | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/connectors/test-definitions` | session | ics | — | problem+json (wrapper) |  |

## Content Requests

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/content-requests` | session | — | — | problem+json |  |
| GET, PATCH | `/api/v1/content-requests/:id` | session | — | — | problem+json |  |
| POST | `/api/v1/content-requests/:id/decline` | session | — | — | problem+json |  |
| POST | `/api/v1/content-requests/:id/remind` | session | — | — | problem+json |  |
| POST | `/api/v1/content-requests/:id/respond` | session | — | — | problem+json |  |
| GET | `/api/v1/content-requests/stats` | session | — | — | problem+json (wrapper) |  |

## Contracts

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/contracts` | admin, risk_manager, process_owner, contract_manager, vendor_manager | contract | — | problem+json |  |
| GET, PUT, DELETE | `/api/v1/contracts/:id` | session | contract | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/contracts/:id/amendments` | admin, risk_manager | contract | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/contracts/:id/obligations` | admin, risk_manager, process_owner | contract | — | problem+json (wrapper) |  |
| PUT | `/api/v1/contracts/:id/obligations/:obligationId` | admin, risk_manager, process_owner, control_owner | contract | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/contracts/:id/sla` | admin, risk_manager, process_owner | contract | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/contracts/:id/sla/:slaId/measurements` | admin, risk_manager, process_owner, control_owner | contract | — | problem+json (wrapper) |  |
| PUT | `/api/v1/contracts/:id/status` | admin, risk_manager, process_owner | contract | — | problem+json (wrapper) |  |
| GET | `/api/v1/contracts/:id/transitions` | session | contract | — | legacy `{error}` |  |
| GET | `/api/v1/contracts/dashboard` | session | contract | — | problem+json (wrapper) |  |
| GET | `/api/v1/contracts/expiring` | session | contract | — | problem+json (wrapper) | [OP-346] Data source of the catalogue widget `table_expiring_contracts` (migration 0030). The catalogue named  |

## Control Test Campaigns

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/control-test-campaigns` | admin, risk_manager, auditor | ics | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/control-test-campaigns/:id` | session | ics | — | problem+json (wrapper) |  |
| PUT | `/api/v1/control-test-campaigns/:id/status` | admin, risk_manager, auditor | ics | — | problem+json (wrapper) |  |

## Control Testing

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/control-testing/checklists` | admin, control_owner, auditor | — | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/control-testing/checklists/:id` | admin, control_owner, auditor, risk_manager | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/control-testing/checklists/generate` | admin, control_owner, auditor | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/control-testing/dashboard` | admin, control_owner, auditor, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/control-testing/executions` | admin, control_owner, auditor, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/control-testing/executions/:id` | admin, control_owner, auditor, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/control-testing/learning` | admin, control_owner, auditor | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/control-testing/scripts` | admin, control_owner, auditor | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/control-testing/scripts/:id` | admin, control_owner, auditor, risk_manager | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/control-testing/scripts/:id/execute` | admin, control_owner, auditor | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/control-testing/scripts/generate` | admin, control_owner, auditor | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/control-testing/test-plan-templates` | admin, risk_manager, auditor, control_owner, viewer | — | — | problem+json (wrapper) | list available templates GET  /api/v1/control-testing/test-plan-templates?framework=...   — filter by framewor |

## Control Tests

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/control-tests` | session | ics | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/control-tests/:id` | session | ics | — | problem+json (wrapper) |  |

## Controls

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/controls` | admin, risk_manager, control_owner | ics | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/controls/:id` | session | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/controls/:id/audit-impact` | session | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/controls/:id/ces` | session | ics | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/controls/:id/comments` | session | ics | — | — |  |
| GET | `/api/v1/controls/:id/documents` | session | ics | — | — |  |
| GET | `/api/v1/controls/:id/evidence` | session | ics | — | — | #WAVE6-CROSS-02: evidence attachments for this control. evidence is polymorphic via (entityType, entityId). |
| GET | `/api/v1/controls/:id/findings` | session | ics | — | — | #WAVE6-CROSS-02: findings opened against this control. finding.controlId is a direct FK so no link table neede |
| GET | `/api/v1/controls/:id/history` | session | ics | — | — |  |
| GET, POST | `/api/v1/controls/:id/risk-links` | session | ics | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/controls/:id/risk-links/:linkId` | admin, risk_manager, control_owner | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/controls/:id/risks` | session | ics | — | — | #WAVE6-CROSS-02: which risks does this control mitigate? Joins risk_control + risk. Reverse direction of /risk |
| PUT | `/api/v1/controls/:id/status` | admin, risk_manager, control_owner | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/controls/:id/tests` | session | ics | — | — | #WAVE6-CROSS-02: control test runs (ToD/ToE) for this control. |
| GET | `/api/v1/controls/:id/transitions` | session | ics | — | legacy `{error}` |  |
| POST | `/api/v1/controls/bulk` | admin, control_owner, process_owner | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/controls/effectiveness` | session | ics | — | problem+json (wrapper) | #WAVE6-CROSS-04: GET /api/v1/controls/effectiveness was 500 — caught by /controls/[id]/route.ts with id="effec |
| GET | `/api/v1/controls/findings-summary` | session | ics | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/controls/monitoring/rules` | session | ics | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/controls/monitoring/rules/:id` | session | ics | — | legacy `{error}` |  |
| PUT | `/api/v1/controls/monitoring/rules/:id/status` | admin, risk_manager, control_owner, ciso | ics | — | legacy `{error}` |  |
| GET | `/api/v1/controls/rcm` | session | ics | — | problem+json (wrapper) |  |

## Copilot

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/copilot/conversations` | admin, risk_manager, control_owner, process_owner, auditor, dpo, viewer | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/copilot/conversations/:id` | admin, risk_manager, control_owner, process_owner, auditor, dpo, viewer | — | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/copilot/conversations/:id/actions` | admin, risk_manager, control_owner, process_owner, auditor, dpo, viewer | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/copilot/conversations/:id/messages` | admin, risk_manager, control_owner, process_owner, auditor, dpo, viewer | — | — | problem+json | [ARCTOS-FULL-2026-08-31 / WP6 · S05-17, S05-21, S05-06, S05-09, S05-12] |
| POST | `/api/v1/copilot/messages/:id/feedback` | admin, risk_manager, control_owner, process_owner, auditor, dpo, viewer | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/copilot/rag` | admin | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/copilot/templates` | admin | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/copilot/templates/:id` | admin, risk_manager, control_owner, process_owner, auditor, dpo, viewer | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/copilot/usage` | admin | — | — | problem+json (wrapper) |  |

## Costs

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/costs` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/costs/by-area` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/costs/by-category` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/costs/by-department` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |

## Cross

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/cross/executive-dashboard` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/cross/findings` | session | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/cross/risk-sync` | admin, risk_manager | erm | — | problem+json (wrapper) |  |

## Dashboard

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/dashboard/audit-kpis` | session | audit | — | problem+json (wrapper) | Audit Overhaul: dashboard KPI tiles for the Audit module. |
| GET | `/api/v1/dashboard/audit-quick-stats` | session | audit | — | problem+json (wrapper) |  |
| GET | `/api/v1/dashboard/bpm-kpis` | session | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 2: Dashboard KPI tiles for the BPM module. |
| GET | `/api/v1/dashboard/dpms-kpis` | session | dpms | — | problem+json (wrapper) | DPMS Overhaul: dashboard KPI tiles. |
| GET | `/api/v1/dashboard/tprm-kpis` | session | tprm | — | problem+json (wrapper) | TPRM Overhaul: dashboard KPI tiles. |

## Dashboards

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/dashboards` | session | — | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/dashboards/:id` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/dashboards/:id/data` | session | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/dashboards/:id/duplicate` | session | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/dashboards/:id/export-pdf` | session | — | — | problem+json (wrapper) |  |
| PUT | `/api/v1/dashboards/:id/favorite` | session | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/dashboards/:id/widgets` | session | — | — | problem+json (wrapper) |  |
| PUT, DELETE | `/api/v1/dashboards/:id/widgets/:widgetId` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/dashboards/widget-definitions` | session | — | — | problem+json (wrapper) |  |

## Data Links

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/data-links` | admin | — | — | problem+json |  |
| PATCH, DELETE | `/api/v1/data-links/:id` | admin | — | — | problem+json |  |
| POST | `/api/v1/data-links/:id/check` | admin | — | — | problem+json |  |
| POST | `/api/v1/data-links/check` | admin | — | — | problem+json (wrapper) |  |

## Data Quality

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/data-quality/rules` | admin | — | — | problem+json |  |
| PATCH, DELETE | `/api/v1/data-quality/rules/:id` | admin | — | — | problem+json |  |
| POST | `/api/v1/data-quality/rules/:id/run` | admin | — | — | problem+json |  |
| POST | `/api/v1/data-quality/run` | admin | — | — | problem+json (wrapper) |  |

## Data Sovereignty

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/data-sovereignty/audit-log` | admin | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/data-sovereignty/regions` | session | — | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/data-sovereignty/regions/:id` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/data-sovereignty/replications` | session | — | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/data-sovereignty/replications/:id` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/data-sovereignty/residency-rules` | session | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/data-sovereignty/residency-rules/:id` | session | — | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/data-sovereignty/tenant-config` | session | — | — | problem+json (wrapper) |  |

## Dd Sessions

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/dd-sessions/:id` | session | tprm | — | problem+json (wrapper) |  |
| POST | `/api/v1/dd-sessions/:id/accept` | admin, risk_manager, vendor_manager | tprm | — | problem+json (wrapper) |  |
| GET | `/api/v1/dd-sessions/:id/evidence/:evidenceId` | admin, risk_manager, vendor_manager, compliance_officer, auditor, ciso | tprm | — | problem+json (wrapper) |  |
| GET | `/api/v1/dd-sessions/:id/export-pdf` | admin, risk_manager, vendor_manager, compliance_officer, auditor, ciso | tprm | — | problem+json (wrapper) |  |
| PUT | `/api/v1/dd-sessions/:id/extend` | admin, risk_manager | tprm | — | problem+json (wrapper) |  |
| POST | `/api/v1/dd-sessions/:id/reissue-link` | admin, risk_manager | tprm | — | problem+json (wrapper) |  |
| POST | `/api/v1/dd-sessions/:id/request-clarification` | admin, risk_manager, vendor_manager | tprm | — | problem+json (wrapper) |  |
| GET | `/api/v1/dd-sessions/:id/results` | session | tprm | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/dd-sessions/:id/revoke` | admin, risk_manager | tprm | — | problem+json (wrapper) |  |

## Developer Apps

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/developer-apps` | admin | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/developer-apps/:id` | admin | — | — | problem+json (wrapper) |  |

## Devops Connectors

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/devops-connectors/configs` | admin, risk_manager | ics | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/devops-connectors/configs/:id` | session | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/devops-connectors/dashboard` | session | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/devops-connectors/infra-checks` | session | ics | — | problem+json |  |
| POST | `/api/v1/devops-connectors/scan` | admin, risk_manager | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/devops-connectors/test-results` | session | ics | — | problem+json |  |

## Dmn

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/dmn` | admin, process_owner | bpm | limit, offset | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/dmn/:id` | admin, process_owner, viewer | bpm | — | problem+json (wrapper) |  |
| POST | `/api/v1/dmn/:id/batch-test` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| POST | `/api/v1/dmn/:id/evaluate` | admin, process_owner, viewer | bpm | — | problem+json (wrapper) |  |

## Dms

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/dms/documents` | — | — | — | — | /api/v1/dms/documents — Canonical DMS path (Wave-21-B5) |

## Documents

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/documents` | admin, risk_manager, control_owner, dpo, process_owner | dms | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/documents/:id` | session | dms | — | problem+json (wrapper) |  |
| POST | `/api/v1/documents/:id/acknowledge` | session | dms | — | problem+json (wrapper) |  |
| GET | `/api/v1/documents/:id/acknowledgment-status` | session | dms | — | problem+json (wrapper) |  |
| GET | `/api/v1/documents/:id/acknowledgments` | session | dms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/documents/:id/approval-steps` | session | dms | — | problem+json (wrapper) |  |
| POST | `/api/v1/documents/:id/approval-steps/:stepId/decide` | admin, risk_manager, control_owner, dpo, process_owner | dms | — | problem+json (wrapper) |  |
| GET | `/api/v1/documents/:id/download` | session | dms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/documents/:id/entity-links` | session | dms | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/documents/:id/entity-links/:linkId` | admin, risk_manager, control_owner, dpo, process_owner, auditor | dms | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/documents/:id/erase` | admin | dms | — | problem+json (wrapper) |  |
| GET | `/api/v1/documents/:id/files` | session | dms | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/documents/:id/files/:fileId` | admin, risk_manager, control_owner, dpo, process_owner | dms | — | problem+json (wrapper) |  |
| GET | `/api/v1/documents/:id/files/:fileId/download` | session | dms | — | problem+json (wrapper) |  |
| POST | `/api/v1/documents/:id/send-reminder` | admin, risk_manager, dpo | dms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/documents/:id/signature-requests` | admin, risk_manager, control_owner, dpo, process_owner | dms | — | problem+json (wrapper) | W21-DMS-MULTISIGN-01: Multi-signer signature requests per document. |
| PUT | `/api/v1/documents/:id/status` | admin, risk_manager, dpo, process_owner | dms | — | problem+json (wrapper) |  |
| POST | `/api/v1/documents/:id/upload` | admin, risk_manager, control_owner, dpo, process_owner | dms | — | problem+json (wrapper) |  |
| GET | `/api/v1/documents/:id/verify-integrity` | session | dms | — | problem+json (wrapper) |  |
| GET | `/api/v1/documents/:id/versions` | session | dms | — | problem+json (wrapper) |  |
| GET | `/api/v1/documents/:id/versions/:versionId` | session | dms | — | problem+json (wrapper) |  |
| POST | `/api/v1/documents/:id/versions/:versionId/restore` | admin, risk_manager, control_owner, dpo, process_owner | dms | — | problem+json (wrapper) |  |
| GET | `/api/v1/documents/:id/versions/at` | session | dms | — | problem+json (wrapper) |  |
| GET | `/api/v1/documents/compliance` | session | dms | — | problem+json (wrapper) |  |
| GET | `/api/v1/documents/link-targets` | admin, risk_manager, control_owner, dpo, process_owner, auditor | dms | — | problem+json (wrapper) |  |
| GET | `/api/v1/documents/my-pending-signatures` | session | dms | — | problem+json | W21-DMS-MULTISIGN-01: "My pending signatures" — every open signer slot of the current user across all pending  |

## Dora

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/dora/critical-vendors` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/dora/dashboard` | admin, risk_manager, auditor, viewer | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/dora/ict-incidents` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/dora/ict-incidents/:id` | admin, risk_manager, auditor, viewer | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/dora/ict-providers` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/dora/ict-providers/:id` | admin, risk_manager, auditor, viewer | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/dora/ict-risks` | admin, risk_manager | erm | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/dora/ict-risks/:id` | admin, risk_manager, auditor, viewer | erm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/dora/information-sharing` | admin, risk_manager | — | limit, page | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/dora/information-sharing/:id` | admin, risk_manager, auditor, viewer | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/dora/nis2-cross-refs` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/dora/nis2-cross-refs/:id` | admin, risk_manager, auditor, viewer | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/dora/tlpt-plans` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/dora/tlpt-plans/:id` | admin, risk_manager, auditor, viewer | — | — | problem+json (wrapper) |  |

## Dpms

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/dpms/annual-report/:year` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| GET | `/api/v1/dpms/annual-report/:year/pdf` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| POST | `/api/v1/dpms/audit-log-tombstone` | admin, dpo | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/dpms/breaches` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/dpms/breaches/:id` | session | dpms | — | problem+json (wrapper) |  |
| POST | `/api/v1/dpms/breaches/:id/close` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| GET | `/api/v1/dpms/breaches/:id/deadline` | session | dpms | — | problem+json (wrapper) |  |
| POST | `/api/v1/dpms/breaches/:id/dpa-notify` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| POST | `/api/v1/dpms/breaches/:id/transition` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| POST | `/api/v1/dpms/consent-records` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| GET | `/api/v1/dpms/consent-records/search` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/dpms/consent-types` | session | dpms | — | problem+json (wrapper) |  |
| GET | `/api/v1/dpms/country-risk-profiles` | session | dpms | — | problem+json (wrapper) |  |
| GET | `/api/v1/dpms/dashboard` | session | dpms | — | problem+json (wrapper) |  |
| GET | `/api/v1/dpms/dashboard/dsr-sla` | session | dpms | — | problem+json (wrapper) | [OP-346] Data source of the catalogue widget `kpi_dsr_sla` (migration 0030). The catalogue named this path and |
| GET | `/api/v1/dpms/data-breach/:id/72h-status` | session | dpms | — | problem+json (wrapper) | DPMS Overhaul: GDPR Art. 33 72h notification deadline tracker. |
| POST | `/api/v1/dpms/data-breach/:id/notification-pack` | admin, dpo, compliance_officer | dpms | — | problem+json (wrapper) | DPMS Overhaul: Authority-ready breach notification pack (ZIP). POST /api/v1/dpms/data-breach/[id]/notification |
| GET | `/api/v1/dpms/deadline-monitor` | session | dpms | — | problem+json (wrapper) |  |
| GET | `/api/v1/dpms/deadline-monitor/pdf` | session | dpms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/dpms/deletion-requests` | session | dpms | — | problem+json (wrapper) |  |
| POST | `/api/v1/dpms/deletion-requests/:id/transition` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/dpms/dpia` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/dpms/dpia/:id` | session | dpms | — | problem+json (wrapper) |  |
| POST | `/api/v1/dpms/dpia/:id/ai/draft-measures` | admin, dpo | dpms | — | problem+json (wrapper) | DPMS Overhaul: AI-draft mitigation measures for identified DPIA risks. |
| GET | `/api/v1/dpms/dpia/:id/export-pdf` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/dpms/dpia/:id/measures` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/dpms/dpia/:id/risks` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| PATCH | `/api/v1/dpms/dpia/:id/risks/:riskId/numeric-score` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| POST | `/api/v1/dpms/dpia/:id/sign-off` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| POST | `/api/v1/dpms/dpia/:id/transition` | admin, dpo, risk_manager | dpms | — | problem+json (wrapper) |  |
| GET | `/api/v1/dpms/dpia/:id/transitions` | session | dpms | — | legacy `{error}` |  |
| GET | `/api/v1/dpms/dpia/:id/transitions/blockers` | session | dpms | — | problem+json (wrapper) | DPMS Overhaul: discovery — what gates block the next DPIA transition? |
| GET, POST | `/api/v1/dpms/dsr` | admin, dpo | dpms | — | problem+json |  |
| GET, PUT | `/api/v1/dpms/dsr/:id` | session | dpms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/dpms/dsr/:id/activity` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| POST | `/api/v1/dpms/dsr/:id/close` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/dpms/dsr/:id/collect` | admin, dpo | dpms | — | legacy `{error}` | Art. 15 / Art. 20: gather the data                                       held on the requesting person |
| GET | `/api/v1/dpms/dsr/:id/deadline` | session | dpms | — | problem+json (wrapper) |  |
| POST | `/api/v1/dpms/dsr/:id/erase` | admin, dpo | dpms | — | legacy `{error}` | Art. 17: carry out erasure |
| POST | `/api/v1/dpms/dsr/:id/process` | admin, dpo | dpms | — | legacy `{error}` |  |
| POST | `/api/v1/dpms/dsr/:id/respond` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| POST | `/api/v1/dpms/dsr/:id/transition` | admin, dpo | dpms | — | problem+json |  |
| GET | `/api/v1/dpms/dsr/:id/transitions` | session | dpms | — | legacy `{error}` |  |
| POST | `/api/v1/dpms/dsr/:id/verify` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| GET | `/api/v1/dpms/dsr/sla-status` | session | dpms | — | problem+json (wrapper) | DPMS Overhaul: DSR SLA status (Art. 12(3) — 30 days). |
| GET, POST | `/api/v1/dpms/erm-sync` | admin, dpo, risk_manager | dpms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/dpms/pbd-assessments` | session | dpms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/dpms/processor-agreements` | session | dpms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/dpms/retention-schedules` | session | dpms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/dpms/ropa` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/dpms/ropa/:id` | session | dpms | — | problem+json (wrapper) |  |
| POST | `/api/v1/dpms/ropa/:id/ai/draft-fields` | admin, dpo | dpms | — | problem+json (wrapper) | DPMS Overhaul: AI-draft missing ROPA fields. |
| POST | `/api/v1/dpms/ropa/:id/dpia-check` | admin, dpo, risk_manager | dpms | — | problem+json (wrapper) |  |
| POST | `/api/v1/dpms/ropa/:id/review` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| POST | `/api/v1/dpms/ropa/:id/transition` | admin, dpo, risk_manager | dpms | — | problem+json (wrapper) |  |
| GET | `/api/v1/dpms/ropa/export` | session | dpms | — | problem+json |  |
| POST | `/api/v1/dpms/ropa/from-process` | admin, dpo, process_owner, risk_manager | dpms | — | problem+json (wrapper) |  |
| GET | `/api/v1/dpms/templates` | session | dpms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/dpms/tia` | admin, dpo | dpms | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/dpms/tia/:id` | session | dpms | — | problem+json (wrapper) |  |
| GET, POST, PUT, DELETE | `/api/v1/dpms/transfer-impact-assessments` | — | — | — | — | #NIGHT-013: /api/v1/dpms/transfer-impact-assessments → 308 to /tia. Wave 4 added the UI redirect (page.tsx); t |

## Eam

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, PUT | `/api/v1/eam/ai/config` | admin | eam | — | problem+json (wrapper) | [ARCTOS-FULL-2026-08-31 / WP6 · S05-13] — see _shared/config.ts. |
| GET | `/api/v1/eam/ai/config/status` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) | [ARCTOS-FULL-2026-08-31 / WP6 · S05-13] — decryption through the shared helper instead of `Buffer.from(..., "b |
| POST | `/api/v1/eam/ai/config/validate` | admin | eam | — | problem+json (wrapper) | [ARCTOS-FULL-2026-08-31 / WP6 · S05-13] "Validation" meant: `valid = !!decrypted.apiKey && length > 10`. That |
| POST | `/api/v1/eam/ai/generate-description` | admin, risk_manager | eam | — | problem+json (wrapper) | Generate description for entity |
| POST | `/api/v1/eam/ai/generate-suggestions` | admin, risk_manager | eam | — | problem+json (wrapper) | [ARCTOS-FULL-2026-08-31 / WP6 · S05-13.4, S05-06, S05-09, S05-10, S05-12] |
| GET, PUT | `/api/v1/eam/ai/prompts` | admin | eam | — | problem+json (wrapper) |  |
| POST | `/api/v1/eam/ai/translate` | admin, risk_manager | eam | — | problem+json (wrapper) | [ARCTOS-FULL-2026-08-31 / WP6 · S05-13.4, S05-06, S05-09, S05-10, S05-12] |
| GET, POST, PUT, PATCH, DELETE | `/api/v1/eam/applications` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | limit | problem+json |  |
| GET, PUT | `/api/v1/eam/applications/:id/portfolio` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/applications/approaching-eol` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| POST | `/api/v1/eam/applications/import` | admin | eam | — | problem+json (wrapper) | CSV import of the application portfolio. |
| GET | `/api/v1/eam/applications/lifecycle-timeline` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/applications/portfolio-quadrant` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/eam/archimate` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) | [OP-395] ArchiMate Open Exchange Format for the EAM module. |
| PUT | `/api/v1/eam/assessment` | admin, risk_manager | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/assessment-history` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/bi-export` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json |  |
| GET, POST, DELETE | `/api/v1/eam/bpmn-placements` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| POST | `/api/v1/eam/bulk-assessment` | admin, risk_manager | eam | — | problem+json (wrapper) |  |
| GET, POST, PUT, DELETE | `/api/v1/eam/business-contexts` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/eam/capabilities` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| PUT | `/api/v1/eam/capabilities/:id` | admin | eam | — | problem+json (wrapper) |  |
| PUT | `/api/v1/eam/capabilities/assessment` | admin, risk_manager | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/capabilities/lifecycle-view` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/catalog` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | page, pageSize | problem+json (wrapper) |  |
| GET, POST | `/api/v1/eam/change-requests` | admin | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/change-requests/:id` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| POST | `/api/v1/eam/change-requests/:id/decide` | admin | eam | — | problem+json (wrapper) |  |
| POST | `/api/v1/eam/change-requests/:id/submit` | admin | eam | — | problem+json (wrapper) |  |
| POST | `/api/v1/eam/change-requests/:id/vote` | admin | eam | — | problem+json (wrapper) |  |
| POST | `/api/v1/eam/chat` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/cloud/catalog` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/context-diagram` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET, POST, PUT, DELETE | `/api/v1/eam/contexts` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/eam/contexts/attributes` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/contexts/compare` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| POST | `/api/v1/eam/contexts/promote` | admin | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/dashboards/business-alignment` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/dashboards/cost-management` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/dashboards/cost-management/treemap-apps` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/dashboards/cost-management/treemap-infra` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/dashboards/cost-management/trend` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/dashboards/portfolio-optimization` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/dashboards/portfolio-optimization/health` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/dashboards/portfolio-optimization/six-r-overview` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/dashboards/portfolio-optimization/table` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | limit | problem+json (wrapper) |  |
| GET | `/api/v1/eam/dashboards/risk-management` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/dashboards/risk-management/per-app` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/dashboards/technical-alignment` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/dashboards/vulnerability-monitor` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/dashboards/vulnerability-monitor/overlay` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/eam/data-flows` | admin | eam | limit | problem+json (wrapper) |  |
| GET | `/api/v1/eam/data-flows/cross-border` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/data-flows/personal-data` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/eam/data-objects` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| POST, PUT | `/api/v1/eam/data-objects/crud-mappings` | admin, risk_manager | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/data-objects/crud-matrix` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/data-objects/lineage` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/dependencies` | session | eam | — | problem+json (wrapper) | architecture-element dependency rollup. |
| GET | `/api/v1/eam/dependency-chain/:id` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/diagram` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/diagrams/data-objects` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/diagrams/it-components` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/eam/elements` | admin | eam | limit, offset | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/eam/elements/:id` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| POST | `/api/v1/eam/governance/bulk` | admin | eam | — | problem+json (wrapper) |  |
| POST | `/api/v1/eam/governance/publish` | admin, risk_manager | eam | — | problem+json (wrapper) |  |
| PUT | `/api/v1/eam/governance/roles` | admin | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/health-score` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/health-score/trend` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/eam/homepage` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/insight-grid` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET, POST, DELETE | `/api/v1/eam/keywords` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET, POST, PUT, DELETE | `/api/v1/eam/org-units` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/org-units/application-matrix` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| POST | `/api/v1/eam/relationships` | admin | eam | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/eam/relationships/:id` | admin | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/roadmap` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/eam/rules` | admin | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/spof` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/suggestions` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/eam/technologies` | admin | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/technologies/hold-with-usage` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/technologies/radar` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |
| GET | `/api/v1/eam/violations` | admin, risk_manager, ciso, process_owner, auditor, viewer | eam | — | problem+json (wrapper) |  |

## Entity Documents

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST, DELETE | `/api/v1/entity-documents` | session | — | — | problem+json (wrapper) |  |

## Erm

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, PUT | `/api/v1/erm/bowtie/:riskId` | session | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/erm/dashboard/heatmap` | session | erm | — | problem+json (wrapper) | [OP-346] Data source of the catalogue widget `special_risk_heatmap` (migration 0030). The catalogue named this |
| GET | `/api/v1/erm/dashboard/kri-trend` | session | erm | — | problem+json (wrapper) | [OP-346] Data source of the catalogue widget `chart_kri_trend` (migration 0030). The catalogue named this path |
| GET | `/api/v1/erm/dashboard/risk-count` | session | erm | — | problem+json (wrapper) | [OP-346] Data source of the catalogue widget `kpi_risk_count` (migration 0030). The catalogue named this path  |
| GET | `/api/v1/erm/dashboard/risk-distribution` | session | erm | — | problem+json (wrapper) | [OP-346] Data source of the catalogue widget `chart_risk_distribution` (migration 0030). The catalogue named t |
| GET | `/api/v1/erm/dashboard/top-risks` | session | erm | — | problem+json (wrapper) | [OP-346] Data source of the catalogue widget `table_top_risks` (migration 0030). The catalogue named this path |
| GET | `/api/v1/erm/dashboards` | admin, risk_manager, control_owner, process_owner, auditor, viewer | erm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/erm/emerging-risks` | session | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/erm/fair/aggregate` | admin, risk_manager, auditor, viewer | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/erm/fair/compare` | admin, risk_manager, auditor, viewer | erm | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/erm/fair/methodology` | admin, risk_manager, auditor, viewer | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/erm/fair/top-risks` | admin, risk_manager, auditor, viewer | erm | limit | problem+json (wrapper) |  |
| GET, POST | `/api/v1/erm/interconnections` | session | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/erm/kpi-cards` | admin, risk_manager, control_owner, process_owner, auditor, viewer | erm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/erm/management-summary` | admin, risk_manager, auditor, ciso, compliance_officer, process_owner, control_owner | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/erm/maturity` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/erm/my-todos` | admin, risk_manager, control_owner, process_owner | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/erm/predictions` | session | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/erm/predictions/:riskId` | session | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/erm/predictions/model-info` | session | erm | — | problem+json (wrapper) |  |
| POST | `/api/v1/erm/predictions/train` | admin, risk_manager | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/erm/propagation/heatmap` | session | erm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/erm/propagation/relationships` | session | erm | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/erm/propagation/relationships/:id` | session | erm | — | problem+json (wrapper) |  |
| POST | `/api/v1/erm/propagation/simulate` | session | erm | — | problem+json (wrapper) |  |
| POST | `/api/v1/erm/residual/recompute` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/erm/risk-appetite` | admin, risk_manager, auditor | erm | — | problem+json (wrapper) |  |
| PUT, DELETE | `/api/v1/erm/risk-appetite/:id` | admin | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/erm/risk-appetite/breaches` | admin, risk_manager, auditor | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/erm/risk-appetite/dashboard` | admin, risk_manager, auditor | erm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/erm/risk-events` | session | erm | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/erm/risks/:id/fair` | admin, risk_manager, auditor, viewer | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/erm/risks/:id/fair/results` | admin, risk_manager, auditor, viewer | erm | — | problem+json (wrapper) |  |
| POST | `/api/v1/erm/risks/:id/fair/simulate` | admin, risk_manager | erm | — | problem+json |  |

## Esg

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/esg/carbon` | admin, risk_manager, esg_manager, esg_contributor, process_owner | esg | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/esg/carbon/sources` | admin, risk_manager, esg_manager, esg_contributor, process_owner | esg | — | problem+json (wrapper) |  |
| PATCH | `/api/v1/esg/carbon/sources/:id` | admin, risk_manager, esg_manager, esg_contributor | esg | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/esg/climate-scenarios` | admin, risk_manager, esg_manager, esg_contributor, auditor, viewer | esg | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/esg/climate-scenarios/:id` | admin, risk_manager, esg_manager, esg_contributor, auditor, viewer | esg | — | problem+json (wrapper) |  |
| GET | `/api/v1/esg/collection/assignments` | session | esg | — | problem+json (wrapper) |  |
| POST | `/api/v1/esg/collection/assignments/:id/review` | session | esg | — | problem+json (wrapper) |  |
| POST | `/api/v1/esg/collection/assignments/:id/submit` | session | esg | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/esg/collection/campaigns` | session | esg | — | problem+json (wrapper) |  |
| GET | `/api/v1/esg/dashboard` | session | esg | — | problem+json (wrapper) |  |
| GET | `/api/v1/esg/datapoints` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/esg/emissions` | session | esg | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/esg/emissions/:id` | admin, risk_manager, esg_manager | esg | — | problem+json (wrapper) |  |
| GET | `/api/v1/esg/erm-stats` | session | esg | — | problem+json |  |
| GET, POST | `/api/v1/esg/erm-sync` | admin, risk_manager, esg_manager, esg_contributor | esg | — | problem+json |  |
| GET, POST | `/api/v1/esg/materiality` | admin, risk_manager, esg_manager, esg_contributor, process_owner | esg | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/esg/materiality/:year` | session | esg | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/esg/materiality/:year/engagements` | session | esg | — | problem+json (wrapper) |  |
| PATCH, DELETE | `/api/v1/esg/materiality/:year/engagements/:id` | session | esg | — | problem+json (wrapper) |  |
| PUT | `/api/v1/esg/materiality/:year/finalize` | admin, risk_manager, esg_manager | esg | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/esg/materiality/:year/iro` | session | esg | — | problem+json (wrapper) |  |
| PATCH, DELETE | `/api/v1/esg/materiality/:year/iro/:id` | session | esg | — | problem+json (wrapper) |  |
| GET | `/api/v1/esg/materiality/:year/matrix` | session | esg | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/esg/materiality/:year/thresholds` | session | esg | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/esg/materiality/:year/topics` | admin, risk_manager, esg_manager, esg_contributor | esg | — | problem+json (wrapper) |  |
| POST | `/api/v1/esg/materiality/:year/vote` | session | esg | — | problem+json (wrapper) |  |
| GET | `/api/v1/esg/materiality/topics/:id/votes` | session | esg | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/esg/measurements` | admin, risk_manager, esg_manager, esg_contributor, control_owner | esg | — | problem+json (wrapper) |  |
| PUT | `/api/v1/esg/measurements/:id/verify` | admin, risk_manager, esg_manager, auditor | esg | — | problem+json (wrapper) |  |
| POST | `/api/v1/esg/measurements/bulk` | admin, risk_manager, esg_manager, esg_contributor | esg | — | problem+json (wrapper) |  |
| GET | `/api/v1/esg/measurements/schema` | session | esg | — | problem+json (wrapper) | Wave-24-D6 |
| GET, POST | `/api/v1/esg/metrics` | admin, risk_manager, esg_manager, esg_contributor | esg | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/esg/metrics/:id` | session | esg | — | problem+json (wrapper) |  |
| POST | `/api/v1/esg/report/:year/approve` | admin, esg_manager | esg | — | problem+json (wrapper) |  |
| GET | `/api/v1/esg/report/:year/completeness` | session | esg | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/esg/report/:year/export` | admin, risk_manager, esg_manager | esg | — | problem+json (wrapper) |  |
| GET | `/api/v1/esg/report/:year/gaps` | session | esg | — | problem+json (wrapper) |  |
| POST | `/api/v1/esg/report/:year/publish` | admin, esg_manager | esg | — | problem+json (wrapper) |  |
| POST | `/api/v1/esg/report/:year/revert` | admin, esg_manager | esg | — | problem+json (wrapper) |  |
| POST | `/api/v1/esg/report/:year/submit` | admin, esg_manager, esg_contributor, risk_manager | esg | — | problem+json (wrapper) |  |
| GET | `/api/v1/esg/scope-emissions/:year` | session | esg | — | problem+json (wrapper) |  |
| GET | `/api/v1/esg/supply-chain/hotspots` | admin, risk_manager, esg_manager, esg_contributor, process_owner | esg | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/esg/targets` | admin, risk_manager, esg_manager, esg_contributor | esg | — | problem+json (wrapper) |  |
| GET | `/api/v1/esg/targets/:id/progress` | session | esg | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/esg/taxonomy` | session | esg | — | problem+json (wrapper) |  |

## Events

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/events` | admin | — | — | problem+json (wrapper) |  |

## Evidence

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/evidence` | session | ics | — | problem+json (wrapper) |  |
| GET, DELETE | `/api/v1/evidence/:id` | session | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/evidence/:id/download` | session | ics | — | problem+json (wrapper) |  |

## Evidence Requests

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/evidence-requests` | session | ics | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/evidence-requests/:id` | session | ics | — | legacy `{error}` |  |
| POST | `/api/v1/evidence-requests/:id/remind` | admin, auditor, risk_manager, control_owner, compliance_officer, ciso | ics | — | legacy `{error}` |  |
| POST | `/api/v1/evidence-requests/:id/transition` | session | ics | — | legacy `{error}` |  |

## Evidence Review

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/evidence-review/dashboard` | admin, control_owner, auditor, risk_manager | ics | — | problem+json (wrapper) |  |
| PATCH | `/api/v1/evidence-review/gaps/:id` | admin, control_owner, auditor | ics | — | problem+json (wrapper) |  |
| POST | `/api/v1/evidence-review/gaps/batch` | admin, control_owner, auditor | ics | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/evidence-review/jobs` | admin, control_owner, auditor | ics | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/evidence-review/jobs/:id` | admin, control_owner, auditor, risk_manager | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/evidence-review/jobs/:id/gaps` | admin, control_owner, auditor, risk_manager | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/evidence-review/jobs/:id/results` | admin, control_owner, auditor, risk_manager | ics | — | problem+json (wrapper) |  |

## Exception Reports

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/exception-reports` | session | audit | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/exception-reports/:id` | session | audit | — | legacy `{error}` |  |
| POST | `/api/v1/exception-reports/:id/reopen` | admin, auditor, risk_manager | audit | — | legacy `{error}` |  |
| POST | `/api/v1/exception-reports/:id/resolve` | admin, auditor, risk_manager, control_owner, compliance_officer, ciso | audit | — | legacy `{error}` |  |

## Executive

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/executive/dashboard` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/executive/trend` | admin, risk_manager | — | — | problem+json (wrapper) |  |

## Export

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/export/:entityType` | session | — | — | problem+json |  |
| POST | `/api/v1/export/bulk` | session | — | — | problem+json | Multi-entity export |
| GET, POST | `/api/v1/export/schedules` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/export/schedules/:id` | admin, risk_manager | — | — | problem+json (wrapper) |  |

## External Audit

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/external-audit/activity` | admin, auditor, compliance_officer | audit | — | problem+json (wrapper) | [OP-401] GET /api/v1/external-audit/activity — what external auditors read, newest first. For admin, internal  |
| GET | `/api/v1/external-audit/auditors` | admin, auditor, compliance_officer | audit | — | problem+json (wrapper) | [OP-401] GET /api/v1/external-audit/auditors — the external auditors of the organisation, to share records wit |
| GET | `/api/v1/external-audit/shared/:entityType/:entityId` | external_auditor | audit | — | problem+json (wrapper) | [OP-401] GET /api/v1/external-audit/shared/[entityType]/[entityId] — the external auditor reads one record sha |
| GET, POST | `/api/v1/external-audit/shares` | external_auditor | audit | — | problem+json (wrapper) | [OP-401] Records shared with external auditors. |
| POST | `/api/v1/external-audit/shares/:id/revoke` | admin, auditor, compliance_officer | audit | — | problem+json (wrapper) | [OP-401] POST /api/v1/external-audit/shares/[id]/revoke — ends a share; the external auditor loses access at o |

## Feature Gates

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/feature-gates` | admin | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/feature-gates/:id` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/feature-gates/check` | session | — | — | problem+json (wrapper) |  |

## Financial Reporting

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/financial-reporting/board-reports` | session | reporting | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/financial-reporting/board-reports/:id` | session | reporting | — | problem+json (wrapper) |  |
| POST | `/api/v1/financial-reporting/board-reports/:id/status` | admin, risk_manager, compliance_officer | reporting | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/financial-reporting/consolidation-groups` | session | reporting | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/financial-reporting/consolidation-groups/:id` | session | reporting | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/financial-reporting/consolidation-groups/:id/entries` | session | reporting | — | problem+json (wrapper) |  |
| PATCH, DELETE | `/api/v1/financial-reporting/consolidation-groups/:id/entries/:entryId` | admin, risk_manager, compliance_officer | reporting | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/financial-reporting/esef-filings` | session | reporting | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/financial-reporting/esef-filings/:id` | session | reporting | — | problem+json (wrapper) |  |
| POST | `/api/v1/financial-reporting/esef-filings/:id/status` | admin, risk_manager, compliance_officer | reporting | — | problem+json (wrapper) |  |
| POST | `/api/v1/financial-reporting/esef-filings/:id/validate` | admin, risk_manager, compliance_officer | reporting | — | problem+json (wrapper) |  |

## Findings

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/findings` | admin, auditor, risk_manager, control_owner, process_owner, ciso | ics | — | problem+json |  |
| GET, PUT, PATCH, DELETE | `/api/v1/findings/:id` | session | ics | — | problem+json (wrapper) |  |
| PUT | `/api/v1/findings/:id/status` | admin, risk_manager, auditor, control_owner, process_owner, ciso | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/findings/:id/status-history` | session | ics | — | legacy `{error}` |  |
| POST | `/api/v1/findings/:id/sync-treatment` | admin, risk_manager | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/findings/:id/transitions` | session | ics | — | legacy `{error}` |  |
| GET | `/api/v1/findings/analytics/aging` | session | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/findings/analytics/sla` | session | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/findings/analytics/ttr` | session | ics | — | problem+json (wrapper) |  |
| POST | `/api/v1/findings/bulk` | admin, auditor, risk_manager, control_owner, process_owner, ciso | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/findings/export` | session | ics | — | problem+json (wrapper) |  |

## Framework Mappings

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/framework-mappings` | admin, risk_manager | ics | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/framework-mappings/:id` | session | ics | — | problem+json (wrapper) |  |
| POST | `/api/v1/framework-mappings/cross-framework-gap` | admin, risk_manager, auditor, viewer | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/framework-mappings/dashboard` | session | ics | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/framework-mappings/gap-analysis` | admin, risk_manager | ics | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/framework-mappings/rules` | admin, risk_manager | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/framework-mappings/snapshots` | session | ics | — | problem+json |  |

## Graph

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/graph/dependencies/hubs` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/graph/dependencies/matrix` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/graph/impact` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/graph/orphans` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/graph/search` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/graph/stats` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/graph/subgraph` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/graph/what-if` | admin, risk_manager | — | — | problem+json (wrapper) |  |

## Grc

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/grc/my-todos` | admin, risk_manager, control_owner, process_owner, auditor, dpo | — | — | problem+json (wrapper) |  |

## Health

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/health` | — | — | — | legacy `{error}` |  |
| GET | `/api/v1/health/schema-drift` | admin | — | — | problem+json (wrapper) |  |

## Horizon Scanner

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/horizon-scanner/calendar` | admin, dpo, risk_manager | — | — | problem+json (wrapper) |  |
| PATCH | `/api/v1/horizon-scanner/calendar/:id` | admin, dpo, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/horizon-scanner/dashboard` | admin, dpo, risk_manager, auditor, viewer | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/horizon-scanner/impact-assessments` | admin, dpo, risk_manager | — | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/horizon-scanner/impact-assessments/:id` | admin, dpo, risk_manager, auditor, viewer | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/horizon-scanner/items` | admin, dpo, risk_manager, auditor, viewer | — | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/horizon-scanner/items/:id` | admin, dpo, risk_manager, auditor, viewer | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/horizon-scanner/sources` | admin, dpo | — | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/horizon-scanner/sources/:id` | admin, dpo, risk_manager, auditor, viewer | — | — | problem+json (wrapper) |  |

## Ics

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/ics/ccm/connectors` | session | ics | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/ics/ccm/connectors/:id` | session | ics | — | problem+json (wrapper) |  |
| POST | `/api/v1/ics/ccm/connectors/:id/run` | session | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/ics/ccm/dashboard` | session | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/ics/ccm/evidence` | session | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/ics/ces/heatmap` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/ics/ces/overview` | session | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/ics/ces/recompute` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/ics/ces/trend` | session | ics | — | problem+json (wrapper) | [OP-346] Data source of the catalogue widget `chart_ces_trend` (migration 0030). The catalogue named this path |
| GET | `/api/v1/ics/control-library` | session | ics | — | problem+json (wrapper) |  |
| POST | `/api/v1/ics/control-library/adopt` | admin, control_owner | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/ics/dashboard/open-findings` | session | ics | — | problem+json (wrapper) | [OP-346] Data source of the catalogue widget `kpi_open_findings` (migration 0030). The catalogue named this pa |
| GET, POST, PATCH | `/api/v1/ics/deficiencies` | session | ics | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/ics/finding-sla` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/ics/findings/analytics/aging` | session | ics | — | problem+json (wrapper) | [OP-346] Data source of the catalogue widget `chart_finding_aging` (migration 0030). The catalogue named this  |
| GET | `/api/v1/ics/findings/recent` | session | ics | — | problem+json (wrapper) | [OP-346] Data source of the catalogue widget `table_recent_findings` (migration 0030). The catalogue named thi |
| GET | `/api/v1/ics/sox/overview` | session | ics | — | problem+json (wrapper) |  |
| PUT | `/api/v1/ics/sox/scoping` | admin, risk_manager | ics | — | problem+json (wrapper) |  |
| POST | `/api/v1/ics/sox/scoping/status` | admin | ics | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/ics/sox/walkthroughs` | session | ics | — | problem+json (wrapper) |  |
| POST | `/api/v1/ics/sox/walkthroughs/:id/review` | admin, control_owner, auditor | ics | — | problem+json (wrapper) |  |

## Identity

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/identity` | — | — | — | — | #NIGHT-036: GET /api/v1/identity discovery root. The QA agent tested several "/identity/*" paths that don't ex |
| GET, POST, PUT, DELETE | `/api/v1/identity/api-keys` | — | — | — | — |  |
| GET, POST, PUT, DELETE | `/api/v1/identity/scim-configs` | — | — | — | — |  |
| GET, POST, PUT, DELETE | `/api/v1/identity/sso-providers` | — | — | — | — |  |

## Identity Connectors

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/identity-connectors/configs` | admin, risk_manager | ics | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/identity-connectors/configs/:id` | session | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/identity-connectors/dashboard` | session | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/identity-connectors/saas-checks` | session | ics | — | problem+json |  |
| POST | `/api/v1/identity-connectors/sync` | admin, risk_manager | ics | — | problem+json (wrapper) |  |
| GET | `/api/v1/identity-connectors/test-results` | session | ics | — | problem+json |  |

## Import

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/import` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/import/:jobId` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/import/:jobId/execute` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/import/:jobId/log` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/import/:jobId/map-columns` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/import/:jobId/validate` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/import/mappings` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET, DELETE | `/api/v1/import/mappings/:entityType` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/import/templates/:entityType` | session | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/import/upload` | admin, risk_manager | — | — | problem+json (wrapper) |  |

## Import Jobs

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/import-jobs` | admin | — | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/import-jobs/:id` | admin | — | — | problem+json (wrapper) |  |

## Invitations

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST, PATCH | `/api/v1/invitations` | admin | — | — | problem+json (wrapper) |  |

## Isms

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/isms/assessments` | session | isms | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/isms/assessments/:id` | session | isms | — | problem+json (wrapper) |  |
| PATCH | `/api/v1/isms/assessments/:id/bulk-evaluations` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/assessments/:id/completion` | admin, risk_manager, control_owner, process_owner, auditor, viewer | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/assessments/:id/eval-gate-check` | session | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/isms/assessments/:id/evaluations` | session | isms | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/isms/assessments/:id/evaluations/:evalId` | session | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/isms/assessments/:id/finalize` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/isms/assessments/:id/generate-evaluations` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/isms/assessments/:id/initialize-soa` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/assessments/:id/progress` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/assessments/:id/report` | session | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/isms/assessments/:id/risk-assessment/generate-scenarios` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/isms/assessments/:id/risk-evaluations` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/assessments/:id/risk-gate-check` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/assessments/:id/soa-gate-check` | session | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/isms/assessments/:id/transition` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/isms/assessments/setup-wizard` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/assets/:id/audit-summary` | admin, risk_manager, control_owner, process_owner, auditor, viewer | isms | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/isms/assets/:id/classification` | session | isms | — | problem+json (wrapper) |  |
| GET, POST, DELETE | `/api/v1/isms/assets/:id/cpe` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/assets/:id/recommended-risks` | admin, risk_manager, control_owner, process_owner, auditor, viewer | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/assets/classification-overview` | session | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/isms/attack-paths` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/attack-paths/:batchId` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/attack-paths/:batchId/recommendations` | session | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/isms/attack-paths/compare` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/cap-monitor` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/cap-monitor/pdf` | session | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/isms/certification/ai-priority` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/certification/gaps` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/certification/readiness` | session | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/isms/certification/snapshots` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/certification/timeline` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/cve` | session | isms | — | problem+json (wrapper) | #NIGHT-005: /api/v1/isms/cve root returned 404 — sub-routes (dashboard, feed, matches) exist but no aggregated |
| GET | `/api/v1/isms/cve/dashboard` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/cve/feed` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/cve/matches` | session | isms | — | problem+json (wrapper) |  |
| PUT | `/api/v1/isms/cve/matches/:id/acknowledge` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/isms/cve/matches/:id/convert` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/isms/cve/matches/bulk` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/dashboard` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/dashboard/incidents-monthly` | session | isms | — | problem+json (wrapper) | [OP-346] Data source of the catalogue widget `chart_incident_monthly` (migration 0030). The catalogue named th |
| GET | `/api/v1/isms/dashboards` | admin, risk_manager, control_owner, process_owner, auditor, viewer | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/isms/incidents` | session | isms | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/isms/incidents/:id` | session | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/isms/incidents/:id/notify-authority` | admin, dpo, risk_manager | isms | — | legacy `{error}` |  |
| GET, POST | `/api/v1/isms/incidents/:id/playbook` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/incidents/:id/playbook-suggestions` | session | isms | — | problem+json (wrapper) |  |
| PUT | `/api/v1/isms/incidents/:id/playbook/abort` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| PUT | `/api/v1/isms/incidents/:id/playbook/advance-phase` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/isms/incidents/:id/rating` | admin, risk_manager, control_owner | isms | — | problem+json (wrapper) |  |
| PUT | `/api/v1/isms/incidents/:id/status` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/isms/incidents/:id/timeline` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/incidents/:id/transitions` | session | isms | — | legacy `{error}` |  |
| POST | `/api/v1/isms/incidents/correlate` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/incidents/correlations` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/incidents/mitre-heatmap` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/incidents/patterns` | session | isms | — | problem+json (wrapper) |  |
| GET, POST, PUT, DELETE | `/api/v1/isms/management-reviews` | — | — | — | problem+json | #NIGHT-005: legacy plural slug. The canonical API lives at /api/v1/isms/reviews. Return a 308 with Location so |
| POST | `/api/v1/isms/maturity/ai-roadmap` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/maturity/gap-analysis` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/maturity/heatmap` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/maturity/radar` | session | isms | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/isms/maturity/roadmap` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/nis2` | — | — | — | — | #NIGHT-005: /api/v1/isms/nis2 root returned 404 — only sub-routes (status, reports, readiness-score, reporting |
| GET | `/api/v1/isms/nis2/readiness-score` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/nis2/reporting-tracker` | session | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/isms/nis2/reports` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/isms/nis2/reports/:id` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/nis2/status` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/nis2/status/:reqId` | session | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/isms/nonconformities` | session | isms | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/isms/nonconformities/:id` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/nonconformities/:id/transitions` | session | isms | — | legacy `{error}` |  |
| GET | `/api/v1/isms/posture` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/posture/domains` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/posture/trend` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/isms/reviews` | session | isms | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/isms/reviews/:id` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/reviews/:id/dashboard` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/reviews/:id/export/pdf` | session | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/isms/reviews/:id/items` | session | isms | — | problem+json (wrapper) | GET/POST /api/v1/isms/reviews/[id]/items |
| PUT, DELETE | `/api/v1/isms/reviews/:id/items/:itemId` | session | isms | — | problem+json (wrapper) | PUT/DELETE /api/v1/isms/reviews/[id]/items/[itemId] |
| GET, POST | `/api/v1/isms/risk-scenarios` | session | isms | — | problem+json (wrapper) |  |
| GET, DELETE | `/api/v1/isms/risk-scenarios/:id` | session | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/isms/soa` | session | isms | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/isms/soa/:id` | session | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/isms/soa/ai-gap-analysis` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| PUT | `/api/v1/isms/soa/ai-gap-analysis/:id` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/isms/soa/bulk` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/soa/diff` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/soa/export` | session | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/isms/soa/populate` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/isms/threats` | session | isms | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/isms/threats/:id` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/threats/:id/transitions` | session | isms | — | legacy `{error}` |  |
| GET | `/api/v1/isms/threats/dashboard` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/threats/feed` | session | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/isms/threats/feeds` | session | isms | — | problem+json (wrapper) |  |
| PUT, DELETE | `/api/v1/isms/threats/feeds/:id` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/threats/heatmap` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/threats/top` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/threats/trends` | session | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/isms/vulnerabilities` | session | isms | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/isms/vulnerabilities/:id` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/isms/vulnerabilities/:id/transitions` | session | isms | — | legacy `{error}` |  |

## Kris

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/kris` | admin, risk_manager | erm | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/kris/:id` | session | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/kris/:id/history` | session | erm | — | legacy `{error}` |  |
| GET, POST | `/api/v1/kris/:id/measurements` | admin, risk_manager, control_owner | erm | — | problem+json (wrapper) |  |
| POST | `/api/v1/kris/:id/measurements/batch` | admin, risk_manager, control_owner | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/kris/export` | admin, risk_manager | erm | — | problem+json (wrapper) |  |

## Lksg

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/lksg` | session | tprm | — | problem+json (wrapper) |  |
| GET, POST, PUT | `/api/v1/lksg/:vendorId/assessment` | admin, risk_manager, dpo | tprm | — | problem+json (wrapper) |  |

## Marketplace

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/marketplace` | — | — | — | — | #NIGHT-014: /api/v1/marketplace root returned 404 — only sub-routes exist. |
| GET, POST | `/api/v1/marketplace/categories` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/marketplace/installations` | session | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/marketplace/installations/:id` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/marketplace/listings` | session | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/marketplace/listings/:id` | session | — | — | problem+json (wrapper) |  |
| PATCH | `/api/v1/marketplace/listings/:id/status` | admin | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/marketplace/publishers` | session | — | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/marketplace/publishers/:id` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/marketplace/reviews` | session | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/marketplace/reviews/:id/respond` | admin | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/marketplace/security-scans` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/marketplace/versions` | session | — | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/marketplace/versions/:id` | session | — | — | problem+json (wrapper) |  |
| PATCH | `/api/v1/marketplace/versions/:id/status` | admin | — | — | problem+json (wrapper) |  |

## Maturity

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/maturity/assessments` | session | isms | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/maturity/assessments/:id` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/maturity/benchmarks/pool` | session | isms | — | problem+json (wrapper) |  |
| POST | `/api/v1/maturity/benchmarks/submit` | admin, risk_manager | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/maturity/models` | session | isms | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/maturity/models/:id` | session | isms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/maturity/roadmap` | session | isms | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/maturity/roadmap/:id` | session | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/maturity/scorecard` | session | isms | — | problem+json (wrapper) |  |

## Messaging

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/messaging/integrations` | admin | — | — | problem+json |  |
| PATCH, DELETE | `/api/v1/messaging/integrations/:id` | admin | — | — | problem+json |  |
| POST | `/api/v1/messaging/integrations/:id/test` | admin | — | — | problem+json |  |

## Meta

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/meta/build` | session | — | — | problem+json |  |

## Mobile

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/mobile/devices` | session | — | — | problem+json (wrapper) |  |
| PATCH, DELETE | `/api/v1/mobile/devices/:id` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/mobile/push` | admin | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/mobile/push/:id/read` | session | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/mobile/scan` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/mobile/sync` | session | — | — | problem+json (wrapper) |  |

## Notifications

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/notifications` | session | — | — | problem+json (wrapper) |  |
| PUT | `/api/v1/notifications/:id/read` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/notifications/deliveries` | admin | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/notifications/deliveries/:id/cancel` | admin | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/notifications/deliveries/:id/retry` | admin | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/notifications/mark-all-read` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/notifications/scheduled` | admin | — | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/notifications/scheduled/:id` | admin | — | — | problem+json (wrapper) |  |

## Onboarding

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/onboarding` | admin | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/onboarding/:sessionId/skip` | admin | — | — | problem+json (wrapper) |  |
| PATCH | `/api/v1/onboarding/:sessionId/steps/:stepNumber` | admin | — | — | problem+json (wrapper) |  |

## Organizations

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/organizations` | admin | — | — | problem+json |  |
| GET, PUT, DELETE | `/api/v1/organizations/:id` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/organizations/:id/active-catalogs` | session | — | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/organizations/:id/active-catalogs/:catalogId` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/organizations/:id/bpmn-validation-config` | session | bpm | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/organizations/:id/branding` | session | — | — | problem+json (wrapper) |  |
| POST, DELETE | `/api/v1/organizations/:id/branding/favicon` | admin | — | — | problem+json (wrapper) |  |
| POST, DELETE | `/api/v1/organizations/:id/branding/logo` | admin | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/organizations/:id/contacts` | session | — | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/organizations/:id/contacts/:contactId` | session | — | — | problem+json (wrapper) |  |
| PUT | `/api/v1/organizations/:id/dashboard-layout/default` | admin | — | — | problem+json (wrapper) |  |
| PUT | `/api/v1/organizations/:id/dpo` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/organizations/:id/modules` | session | — | — | problem+json (wrapper) | List all module configs for an org All roles can read; module_config JOIN module_definition, sorted by nav_ord |
| PUT | `/api/v1/organizations/:id/modules/:key` | admin | — | — | problem+json (wrapper) | Enable/disable/configure a module Admin only. Validates dependencies on enable, cascade check on disable. |
| GET, PUT | `/api/v1/organizations/:id/risk-appetite` | session | erm | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/organizations/:id/risk-methodology` | session | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/organizations/dpos` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/organizations/tree` | admin | — | — | problem+json (wrapper) |  |

## Platform

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/platform/module-definitions` | — | — | — | problem+json (wrapper) | List all module definitions Any authenticated user can access; no org context needed. |
| GET | `/api/v1/platform/work-item-types` | — | — | — | problem+json (wrapper) | All work item type definitions Auth-only (no org context needed). Sorted by nav_order. |

## Playbooks

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/playbooks` | session | isms | — | problem+json |  |
| GET, PUT, DELETE | `/api/v1/playbooks/:id` | session | isms | — | problem+json (wrapper) |  |

## Playground

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| POST | `/api/v1/playground/execute` | admin | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/playground/snippets` | admin | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/playground/snippets/:id` | admin | — | — | problem+json (wrapper) |  |

## Plugins

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/plugins` | admin | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/plugins/:id` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/plugins/hooks` | admin | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/plugins/installations` | admin | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/plugins/installations/:id` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/plugins/installations/:id/logs` | admin | — | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/plugins/installations/:id/settings` | admin | — | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/plugins/log-retention` | admin | — | — | problem+json (wrapper) | GET/PUT /api/v1/plugins/log-retention |
| GET | `/api/v1/plugins/marketplace` | session | — | — | problem+json (wrapper) |  |

## Policies

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/policies/attestation/campaigns` | session | dms | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/policies/attestation/campaigns/:id` | session | dms | — | problem+json (wrapper) |  |
| GET | `/api/v1/policies/attestation/campaigns/:id/export` | admin, risk_manager, dpo, compliance_officer, auditor, ciso | dms | — | problem+json (wrapper) |  |
| POST | `/api/v1/policies/attestation/campaigns/:id/status` | admin, risk_manager, dpo, compliance_officer | dms | — | problem+json (wrapper) |  |
| GET | `/api/v1/policies/attestation/my-responses` | session | dms | — | problem+json (wrapper) |  |
| POST | `/api/v1/policies/attestation/my-responses/:id` | session | dms | — | problem+json (wrapper) |  |
| GET | `/api/v1/policies/compliance-dashboard` | admin, risk_manager, dpo, auditor | dms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/policies/distributions` | admin, risk_manager, dpo | dms | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/policies/distributions/:id` | admin, risk_manager, dpo, auditor | dms | — | problem+json (wrapper) |  |
| POST | `/api/v1/policies/distributions/:id/activate` | admin, risk_manager, dpo | dms | — | problem+json (wrapper) |  |
| POST | `/api/v1/policies/distributions/:id/close` | admin, risk_manager, dpo | dms | — | problem+json (wrapper) |  |
| GET | `/api/v1/policies/distributions/:id/compliance` | admin, risk_manager, dpo, auditor | dms | — | problem+json (wrapper) |  |
| GET | `/api/v1/policies/distributions/:id/export-pdf` | admin, risk_manager, dpo, auditor | dms | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/policies/distributions/:id/overdue` | admin, risk_manager, dpo, auditor | dms | — | problem+json (wrapper) |  |
| GET | `/api/v1/policies/my-pending` | session | dms | — | problem+json (wrapper) |  |
| GET | `/api/v1/policies/my-pending/:distId` | session | dms | — | problem+json (wrapper) |  |
| POST | `/api/v1/policies/my-pending/:distId/acknowledge` | session | dms | — | problem+json (wrapper) |  |

## Portal

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| POST | `/api/v1/portal/bi-share/:token` | — | — | — | problem+json (wrapper) | the report behind a share link |
| GET | `/api/v1/portal/dd/:token` | — | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/portal/dd/:token/evidence` | — | — | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/portal/dd/:token/evidence/:evidenceId` | — | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/portal/dd/:token/pdf` | — | — | — | problem+json (wrapper) |  |
| PUT | `/api/v1/portal/dd/:token/responses` | — | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/portal/dd/:token/submit` | — | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/portal/dd/:token/summary` | — | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/portal/mailbox/:token` | — | — | — | problem+json (wrapper) | Case status + decrypted messages POST /api/v1/portal/mailbox/:token — Whistleblower reply |
| POST | `/api/v1/portal/mailbox/:token/evidence` | — | — | — | problem+json (wrapper) | Upload additional evidence (whistleblower) |
| GET, POST | `/api/v1/portal/report/:orgCode` | — | — | — | problem+json (wrapper) | Submit whistleblower report (public, no auth) GET  /api/v1/portal/report/:orgCode — Load org info for report f |

## Portals

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/portals/audit-trail` | admin | — | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/portals/branding` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/portals/configs` | session | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/portals/configs/:id` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/portals/evidence` | session | — | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/portals/questionnaires/:id` | session | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/portals/questionnaires/:id/review` | admin | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/portals/sessions` | session | — | — | problem+json (wrapper) |  |
| GET, DELETE | `/api/v1/portals/sessions/:id` | session | — | — | problem+json (wrapper) |  |

## Predictive Risk

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/predictive-risk/anomalies` | admin, risk_manager, auditor | erm | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/predictive-risk/anomalies/:id` | admin, risk_manager, auditor | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/predictive-risk/correlations` | admin, risk_manager | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/predictive-risk/dashboard` | admin, risk_manager, auditor | erm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/predictive-risk/models` | admin, risk_manager | erm | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/predictive-risk/models/:id` | admin, risk_manager, auditor | erm | — | problem+json (wrapper) |  |
| POST | `/api/v1/predictive-risk/models/:id/predict` | admin, risk_manager | erm | — | problem+json (wrapper) |  |
| POST | `/api/v1/predictive-risk/models/:id/train` | admin, risk_manager | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/predictive-risk/predictions` | admin, risk_manager, auditor | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/predictive-risk/radar` | admin, risk_manager, auditor | erm | — | problem+json (wrapper) |  |

## Processes

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/processes` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/processes/:id` | session | bpm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/processes/:id/acknowledge` | session | bpm | — | problem+json (wrapper) | B2.3 Release-Cycle: Kenntnisnahme (acknowledgment) of the published process version. |
| POST | `/api/v1/processes/:id/ai/map-frameworks` | admin, compliance_officer, process_owner | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 7: Suggest compliance framework mappings for a process. [ARCTOS-FULL-2026-08-31 / WP6 · S05 |
| POST | `/api/v1/processes/:id/ai/optimize-diagram` | admin, process_owner, quality_manager | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 7: diagram-optimization-hints endpoint. |
| POST | `/api/v1/processes/:id/ai/suggest-controls` | admin, process_owner, control_owner | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 7: Suggest controls for a process. [ARCTOS-FULL-2026-08-31 / WP6 · S05-06, S05-09, S05-10,  |
| POST | `/api/v1/processes/:id/ai/suggest-risks` | admin, process_owner, risk_manager | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 7: Suggest risks for a process. [ARCTOS-FULL-2026-08-31 / WP6 · S05-06, S05-09, S05-10, S05 |
| GET, POST | `/api/v1/processes/:id/approval-steps` | session | bpm | — | problem+json (wrapper) | B2.1 Release-Cycle: definable multi-stage approval chain per process version (market-leader pattern: 1 reviewe |
| POST | `/api/v1/processes/:id/approval-steps/:stepId/decide` | session | bpm | — | problem+json (wrapper) | B2.1 Release-Cycle: decide an approval step (approve / reject). |
| GET, POST | `/api/v1/processes/:id/assets` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/processes/:id/assets/:assetId` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/:id/audit-trail` | session | bpm | limit | problem+json (wrapper) | BPM Overhaul Phase 6: Audit trail for a process — combines audit_log entries across process, process_version,  |
| GET | `/api/v1/processes/:id/bia-impacts` | session | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 4: List all BIA impact records that score this process. |
| GET | `/api/v1/processes/:id/call-links` | session | bpm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/processes/:id/comments` | session | bpm | — | problem+json (wrapper) |  |
| PUT, DELETE | `/api/v1/processes/:id/comments/:commentId` | session | bpm | — | problem+json (wrapper) |  |
| PUT | `/api/v1/processes/:id/comments/:commentId/resolve` | session | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/:id/control-coverage` | session | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 2: Control coverage aggregation per process. |
| GET, POST | `/api/v1/processes/:id/controls` | admin, control_owner, process_owner | bpm | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/processes/:id/controls/:controlId` | admin, control_owner, process_owner | bpm | — | problem+json (wrapper) |  |
| POST | `/api/v1/processes/:id/controls/bulk-link` | admin, process_owner, control_owner | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 2: Bulk-link controls to a process. |
| GET, POST, DELETE | `/api/v1/processes/:id/coverage` | session | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 4: Compliance framework coverage per process. Returns all framework_mapping rows and their  |
| GET | `/api/v1/processes/:id/diagram-overlay` | admin, risk_manager, control_owner, process_owner, auditor, viewer | bpm | — | problem+json (wrapper) | `GET /api/v1/processes/:id/diagram-overlay` — the endpoint from plan §3.3.6. **One call instead of N.** The di |
| GET, PUT | `/api/v1/processes/:id/diagram-overlay/preference` | admin, risk_manager, control_owner, process_owner, auditor, viewer | bpm | — | problem+json (wrapper) | `GET\|PUT /api/v1/processes/:id/diagram-overlay/preference` — the memory of the view selection. |
| GET | `/api/v1/processes/:id/dmn-links` | admin, process_owner, viewer | bpm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/processes/:id/documents` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/processes/:id/documents/:documentId` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| POST | `/api/v1/processes/:id/documents/bulk-attach` | admin, process_owner, compliance_officer, dpo | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 2: Bulk-attach documents to a process. |
| POST | `/api/v1/processes/:id/event-logs` | admin, process_owner | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 8: Webhook-style ingestion of event log batches. |
| POST | `/api/v1/processes/:id/event-logs/upload` | admin, process_owner | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 8: CSV / XES event-log file upload. |
| GET | `/api/v1/processes/:id/export/xml` | session | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/:id/findings` | session | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 2: List all findings tied to a process (direct or via step/control). |
| GET | `/api/v1/processes/:id/framework-mappings` | session | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 4: Alias for /coverage — surfaces just the mapping rows. |
| PATCH | `/api/v1/processes/:id/health` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/:id/health-score` | session | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 8: 360° Process Health Score (0–100). |
| GET | `/api/v1/processes/:id/lanes` | admin, process_owner, risk_manager, control_owner, compliance_officer, auditor, viewer | bpm | — | problem+json (wrapper) | Lanes of a process together with their holders. |
| PATCH, DELETE | `/api/v1/processes/:id/lanes/:laneId` | admin, process_owner, compliance_officer | bpm | — | problem+json (wrapper) | maintain the holder of a lane. |
| POST | `/api/v1/processes/:id/maturity/auto-compute` | admin, quality_manager, process_owner | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 8 D3: Auto-compute process maturity from controls + findings + KPIs. |
| PATCH | `/api/v1/processes/:id/metro-layout` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/:id/mining/bottlenecks` | session | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 8 D2: Bottleneck analysis from process_conformance_result. |
| GET | `/api/v1/processes/:id/mining/rework` | session | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 8 D2: Rework loop analysis from process_conformance_result. |
| GET | `/api/v1/processes/:id/raci` | admin, risk_manager, control_owner, process_owner, auditor, viewer | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/:id/raci/export` | admin, process_owner, control_owner, risk_manager, auditor, viewer | bpm | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/processes/:id/raci/overrides` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/:id/racm` | session | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 3: Risk and Control Matrix (RACM) per process. |
| GET, POST, DELETE | `/api/v1/processes/:id/review-schedule` | session | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/:id/risk-heatmap` | session | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 2: Risk Heatmap aggregation per BPMN element. |
| GET, POST | `/api/v1/processes/:id/risks` | admin, process_owner, risk_manager | bpm | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/processes/:id/risks/:riskId` | admin, process_owner, risk_manager | bpm | — | problem+json (wrapper) |  |
| POST | `/api/v1/processes/:id/risks/bulk-link` | admin, process_owner, risk_manager | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 2: Bulk-link risks to a process. |
| GET, PUT | `/api/v1/processes/:id/ropa-profile` | session | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 4: GET/PUT GDPR Art. 30 ROPA profile per process. |
| GET | `/api/v1/processes/:id/ropa/export` | session | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 2 A2: Per-process ROPA export (CSV or PDF). |
| GET, POST | `/api/v1/processes/:id/sign-off` | process_owner, quality_manager, compliance_officer, dpo, auditor, admin, ciso, risk_manager | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 6: Sign-off endpoint with SHA-256 hash chain. |
| GET | `/api/v1/processes/:id/simulation/compare` | admin, process_owner, viewer | bpm | — | problem+json (wrapper) |  |
| POST | `/api/v1/processes/:id/simulation/cost` | admin, process_owner, quality_manager | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 8: Cost-modeling simulation endpoint. |
| GET | `/api/v1/processes/:id/simulation/results/:runId` | admin, process_owner, viewer | bpm | — | problem+json (wrapper) |  |
| POST | `/api/v1/processes/:id/simulation/run` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/processes/:id/simulation/scenarios` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/processes/:id/simulation/scenarios/:scenarioId/params` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| PUT | `/api/v1/processes/:id/status` | admin, process_owner, risk_manager, compliance_officer | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/:id/step-bia` | admin, process_owner, risk_manager, bcm_manager, compliance_officer, auditor, viewer | bpm | — | problem+json (wrapper) | continuity metrics per step. |
| PUT, DELETE | `/api/v1/processes/:id/step-bia/:stepId` | admin, process_owner, bcm_manager, compliance_officer | bpm | — | problem+json (wrapper) | DELETE /api/v1/processes/:id/step-bia/:stepId |
| GET | `/api/v1/processes/:id/step-raci` | admin, process_owner, risk_manager, control_owner, compliance_officer, auditor, viewer | bpm | — | problem+json (wrapper) | the RACI assignments of all steps. |
| PUT | `/api/v1/processes/:id/step-raci/:stepId` | admin, process_owner, compliance_officer | bpm | — | problem+json (wrapper) | replace the RACI assignments of ONE step completely. |
| GET | `/api/v1/processes/:id/step-risks` | session | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/:id/steps` | session | bpm | — | problem+json (wrapper) |  |
| PUT | `/api/v1/processes/:id/steps/:stepId` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/processes/:id/steps/:stepId/assets` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/processes/:id/steps/:stepId/assets/:assetId` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/processes/:id/steps/:stepId/controls` | admin, control_owner, process_owner | bpm | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/processes/:id/steps/:stepId/controls/:controlId` | admin, control_owner, process_owner | bpm | — | problem+json (wrapper) |  |
| PUT | `/api/v1/processes/:id/steps/:stepId/line-of-defense` | admin, process_owner, quality_manager, risk_manager | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 3: Set Three-Lines-of-Defense on a process step. |
| GET, POST | `/api/v1/processes/:id/steps/:stepId/risks` | admin, process_owner, risk_manager | bpm | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/processes/:id/steps/:stepId/risks/:riskId` | admin, process_owner, risk_manager | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/:id/three-lines-distribution` | session | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 3: Three-Lines-of-Defense distribution per process. |
| GET | `/api/v1/processes/:id/transitions` | session | bpm | — | legacy `{error}` |  |
| GET | `/api/v1/processes/:id/transitions/blockers` | session | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 3: Discovery — what gates block the next transition? |
| GET | `/api/v1/processes/:id/validate` | session | bpm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/processes/:id/versions` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/:id/versions/:versionId` | session | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/:id/versions/:versionId/xml-with-grc-attrs` | session | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 5: export a specific version's BPMN XML with current DB cross-links serialized as arctos:*  |
| GET | `/api/v1/processes/:id/versions/compare` | session | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/:id/versions/compare-detailed` | session | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 6 P6: Detailed version-compare endpoint. |
| POST | `/api/v1/processes/:id/versions/restore` | admin | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/:id/vsm` | session | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 8: GET value_stream_map rows for a process. |
| GET | `/api/v1/processes/:id/walkthrough` | admin, risk_manager, control_owner, process_owner, auditor, viewer | bpm | — | problem+json (wrapper) |  |
| POST | `/api/v1/processes/ai/generate-from-text` | admin, process_owner, quality_manager | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 7: Generate BPMN XML from a text description. |
| POST | `/api/v1/processes/audit-pack` | admin, auditor, compliance_officer, quality_manager | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 6: Audit-Pack ZIP export — published processes for an ISO 9001 / 27001 audit. Each process  |
| POST | `/api/v1/processes/bulk` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| POST | `/api/v1/processes/bulk-approve` | admin, quality_manager, compliance_officer | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 6 P6: Quality-Manager bulk-approve endpoint. |
| GET | `/api/v1/processes/cockpit` | session | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 6: Quality Manager / Compliance Officer Cockpit. |
| GET, POST | `/api/v1/processes/generate-bpmn` | admin, process_owner | bpm | — | problem+json (wrapper) | AI generate BPMN (multi-provider) |
| GET | `/api/v1/processes/governance` | admin, risk_manager, process_owner | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/governance-summary` | session | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/governance/quality` | admin, risk_manager, process_owner | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/governance/roadmap` | admin, risk_manager | bpm | — | problem+json (wrapper) |  |
| POST | `/api/v1/processes/import-bpmn-xml` | admin, process_owner | bpm | — | problem+json (wrapper) | BPM Overhaul Phase 5: dedicated standalone import endpoint. Creates a new process from a BPMN XML payload + re |
| POST | `/api/v1/processes/import-excel` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/import-excel/template` | admin, process_owner | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/map` | session | bpm | — | problem+json (wrapper) |  |
| PUT | `/api/v1/processes/map/reorder` | admin, process_owner | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/metro-layout` | admin, risk_manager, control_owner, process_owner, auditor, viewer | bpm | — | problem+json (wrapper) |  |
| GET | `/api/v1/processes/ropa-export` | session | dpms | — | problem+json (wrapper) | BPM Overhaul Phase 2 A2: Org-wide ROPA export derived from process_ropa_profile. |
| GET, POST | `/api/v1/processes/sod-rules` | admin, process_owner, risk_manager, control_owner, compliance_officer, auditor, viewer | bpm | — | problem+json (wrapper) | /api/v1/processes/sod-rules — the rule set for segregation of duties. |
| PATCH, DELETE | `/api/v1/processes/sod-rules/:ruleId` | admin, compliance_officer, risk_manager | bpm | — | problem+json (wrapper) | DELETE /api/v1/processes/sod-rules/:ruleId |
| GET | `/api/v1/processes/tree` | session | bpm | — | problem+json (wrapper) |  |

## Programmes

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST, PUT, PATCH, DELETE | `/api/v1/programmes` | — | — | — | problem+json | #NIGHT-008/-016/-014: /api/v1/programmes root returned 404 because there is no flat "programme" entity — only  |
| GET, POST | `/api/v1/programmes/journeys` | session | programme | — | problem+json (wrapper) | POST /api/v1/programmes/journeys |
| GET, PATCH, DELETE | `/api/v1/programmes/journeys/:id` | session | programme | — | problem+json (wrapper) | PATCH  /api/v1/programmes/journeys/[id] |
| POST | `/api/v1/programmes/journeys/:id/approval` | session | programme | — | problem+json (wrapper) |  |
| GET | `/api/v1/programmes/journeys/:id/audit-pack` | session | programme | — | problem+json (wrapper) |  |
| GET | `/api/v1/programmes/journeys/:id/blockers` | session | programme | — | problem+json (wrapper) | Returns all steps with a blocking status or due mandatory conditions. |
| GET | `/api/v1/programmes/journeys/:id/budget` | session | programme | — | problem+json (wrapper) |  |
| GET | `/api/v1/programmes/journeys/:id/dashboard` | session | programme | — | problem+json (wrapper) | Aggregated data for the cockpit UI. |
| GET | `/api/v1/programmes/journeys/:id/events` | session | programme | limit, offset | problem+json (wrapper) | Append-only event log of a journey (paginated). |
| GET | `/api/v1/programmes/journeys/:id/maturity` | session | — | — | legacy `{error}` |  |
| GET | `/api/v1/programmes/journeys/:id/next-actions` | session | programme | limit | problem+json (wrapper) | Returns the prioritised next actions for the journey. |
| GET | `/api/v1/programmes/journeys/:id/predictive` | session | programme | — | problem+json |  |
| GET, POST | `/api/v1/programmes/journeys/:id/steps` | session | programme | — | problem+json (wrapper) | Liste aller Schritte POST /api/v1/programmes/journeys/[id]/steps  — Custom-Step hinzufügen (Org-Anpassung) |
| GET, PATCH | `/api/v1/programmes/journeys/:id/steps/:stepId` | session | programme | — | problem+json (wrapper) | PATCH /api/v1/programmes/journeys/[id]/steps/[stepId] |
| POST, DELETE | `/api/v1/programmes/journeys/:id/steps/:stepId/evidence` | admin, risk_manager, control_owner | programme | — | problem+json (wrapper) | DELETE /api/v1/programmes/journeys/[id]/steps/[stepId]/evidence?index=N |
| GET | `/api/v1/programmes/journeys/:id/steps/:stepId/evidence/suggest` | session | programme | — | problem+json (wrapper) |  |
| POST | `/api/v1/programmes/journeys/:id/steps/:stepId/evidence/upload` | admin, risk_manager, control_owner | programme | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/programmes/journeys/:id/steps/:stepId/links` | session | programme | — | problem+json (wrapper) | POST /api/v1/programmes/journeys/[id]/steps/[stepId]/links |
| DELETE | `/api/v1/programmes/journeys/:id/steps/:stepId/links/:linkId` | admin, risk_manager, control_owner | programme | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/programmes/journeys/:id/steps/:stepId/subtasks` | session | programme | — | problem+json (wrapper) | POST /api/v1/programmes/journeys/[id]/steps/[stepId]/subtasks |
| PATCH, DELETE | `/api/v1/programmes/journeys/:id/steps/:stepId/subtasks/:subtaskId` | admin, risk_manager, control_owner | programme | — | problem+json (wrapper) | DELETE /api/v1/programmes/journeys/[id]/steps/[stepId]/subtasks/[subtaskId] |
| PATCH | `/api/v1/programmes/journeys/:id/steps/:stepId/subtasks/bulk` | admin, risk_manager, control_owner | programme | — | problem+json (wrapper) |  |
| POST | `/api/v1/programmes/journeys/:id/steps/:stepId/transition` | admin, risk_manager, control_owner | programme | — | problem+json (wrapper) |  |
| GET | `/api/v1/programmes/journeys/:id/synthetic-audit` | session | programme | — | problem+json (wrapper) |  |
| GET | `/api/v1/programmes/journeys/:id/timeline` | session | programme | — | problem+json (wrapper) | Data for a Gantt view (phases + milestones). |
| POST | `/api/v1/programmes/journeys/:id/transition` | admin, risk_manager | programme | — | problem+json (wrapper) | Manual status transition of a journey (planned/active/archived/completed). |
| GET | `/api/v1/programmes/my-work` | session | programme | — | problem+json (wrapper) |  |
| GET | `/api/v1/programmes/portfolio` | session | programme | — | problem+json (wrapper) |  |
| POST | `/api/v1/programmes/reverse-from-finding` | admin, risk_manager, auditor | programme | — | problem+json (wrapper) |  |
| GET | `/api/v1/programmes/templates` | session | programme | — | problem+json (wrapper) | List of all published templates (filterable by msType). |
| GET | `/api/v1/programmes/templates/:id` | session | programme | — | problem+json (wrapper) | Template-Detail inkl. aller Phasen + Schritte. |
| GET | `/api/v1/programmes/users` | session | programme | — | problem+json (wrapper) |  |

## Questionnaire Templates

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/questionnaire-templates` | admin, risk_manager | tprm | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/questionnaire-templates/:id` | session | tprm | — | problem+json (wrapper) |  |
| POST | `/api/v1/questionnaire-templates/:id/archive` | admin | tprm | — | problem+json (wrapper) |  |
| POST | `/api/v1/questionnaire-templates/:id/duplicate` | admin, risk_manager | tprm | — | problem+json (wrapper) |  |
| POST | `/api/v1/questionnaire-templates/:id/publish` | admin | tprm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/questionnaire-templates/:id/sections` | admin, risk_manager | tprm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/questionnaire-templates/:id/sections/:sectionId/questions` | admin, risk_manager | tprm | — | problem+json (wrapper) |  |

## Rcsa

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/rcsa` | — | — | — | — | #NIGHT-014: /api/v1/rcsa root returned 404 — only sub-routes exist. |
| GET | `/api/v1/rcsa/assignments/:id` | session | erm | — | problem+json (wrapper) |  |
| PUT | `/api/v1/rcsa/assignments/:id/respond` | session | erm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/rcsa/campaigns` | admin, risk_manager | erm | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/rcsa/campaigns/:id` | session | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/rcsa/campaigns/:id/assignments` | session | erm | — | problem+json (wrapper) |  |
| POST | `/api/v1/rcsa/campaigns/:id/close` | admin, risk_manager | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/rcsa/campaigns/:id/completion` | admin, risk_manager | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/rcsa/campaigns/:id/discrepancies` | session | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/rcsa/campaigns/:id/export-pdf` | admin, risk_manager | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/rcsa/campaigns/:id/heatmap` | session | erm | — | problem+json (wrapper) |  |
| POST | `/api/v1/rcsa/campaigns/:id/launch` | admin, risk_manager | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/rcsa/campaigns/:id/results` | session | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/rcsa/campaigns/:id/trend` | session | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/rcsa/my-assignments` | session | erm | — | problem+json (wrapper) |  |

## References

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/references/:entityType/:entityId` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/references/:entityType/:entityId/impact` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/references/:entityType/:entityId/used-by` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/references/:entityType/:entityId/uses` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/references/stats` | session | — | — | problem+json (wrapper) |  |

## Registrations

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/registrations` | — | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/registrations/:id/approve` | — | — | — | problem+json |  |
| POST | `/api/v1/registrations/:id/reject` | — | — | — | problem+json |  |
| POST | `/api/v1/registrations/:id/resend` | — | — | — | problem+json |  |

## Regulatory

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/regulatory/feed` | session | — | limit, page | problem+json (wrapper) |  |
| GET | `/api/v1/regulatory/relevant` | session | — | — | problem+json (wrapper) |  |

## Regulatory Changes

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/regulatory-changes/calendar` | admin, dpo, risk_manager | — | — | problem+json (wrapper) |  |
| PATCH, DELETE | `/api/v1/regulatory-changes/calendar/:id` | admin, dpo, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/regulatory-changes/changes` | admin, dpo, risk_manager, auditor, control_owner | — | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/regulatory-changes/changes/:id` | admin, dpo, risk_manager, auditor, control_owner | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/regulatory-changes/changes/:id/impact` | admin, dpo, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/regulatory-changes/dashboard` | admin, dpo, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/regulatory-changes/digests` | admin, dpo | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/regulatory-changes/sources` | admin, dpo | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/regulatory-changes/sources/:id` | admin, dpo, risk_manager, auditor | — | — | problem+json (wrapper) |  |

## Reminders

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/reminders/rules` | admin | — | — | problem+json |  |
| PATCH, DELETE | `/api/v1/reminders/rules/:id` | admin | — | — | problem+json |  |

## Reports

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/reports` | — | — | — | — | #NIGHT-014: /api/v1/reports root returned 404 — only sub-routes exist. Discovery payload helps API clients fin |
| GET | `/api/v1/reports/certification-readiness` | admin, ciso, quality_manager, risk_manager, auditor | isms | — | problem+json (wrapper) |  |
| GET | `/api/v1/reports/compliance-status` | admin, ciso, quality_manager, risk_manager, auditor | reporting | — | problem+json (wrapper) |  |
| GET | `/api/v1/reports/data-sources` | session | reporting | — | problem+json (wrapper) |  |
| POST | `/api/v1/reports/generate` | session | reporting | — | problem+json (wrapper) |  |
| GET | `/api/v1/reports/history` | session | reporting | — | problem+json (wrapper) |  |
| GET | `/api/v1/reports/jobs/:id` | session | reporting | — | problem+json (wrapper) |  |
| GET | `/api/v1/reports/jobs/:id/download` | session | reporting | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/reports/narrative-templates` | session | reporting | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/reports/narrative-templates/:id` | session | reporting | — | problem+json (wrapper) |  |
| GET | `/api/v1/reports/narrative-templates/:id/instances` | session | reporting | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/reports/narrative-templates/:id/instances/:instanceId` | session | reporting | — | problem+json (wrapper) |  |
| POST | `/api/v1/reports/narrative-templates/:id/render` | admin, risk_manager, compliance_officer | reporting | — | problem+json (wrapper) |  |
| POST | `/api/v1/reports/narrative-templates/:id/status` | admin, risk_manager, compliance_officer | reporting | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/reports/placeholders` | session | reporting | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/reports/placeholders/:id` | session | reporting | — | problem+json (wrapper) |  |
| POST | `/api/v1/reports/preview` | session | reporting | — | problem+json |  |
| GET | `/api/v1/reports/risk-register` | admin, ciso, quality_manager, risk_manager, auditor | reporting | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/reports/schedules` | session | reporting | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/reports/schedules/:id` | session | reporting | — | problem+json (wrapper) |  |
| GET | `/api/v1/reports/soa` | admin, ciso, quality_manager, risk_manager, auditor | reporting | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/reports/templates` | session | reporting | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/reports/templates/:id` | session | reporting | — | problem+json (wrapper) |  |

## Retention Policies

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/retention-policies` | session | dms | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/retention-policies/:id` | session | dms | — | problem+json (wrapper) |  |

## Review Cycles

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/review-cycles` | session | — | — | problem+json |  |
| GET, PATCH, DELETE | `/api/v1/review-cycles/:id` | session | — | — | problem+json |  |
| POST | `/api/v1/review-cycles/:id/decide` | session | — | — | problem+json |  |
| POST | `/api/v1/review-cycles/:id/status` | admin | — | — | problem+json |  |

## Risk Acceptance

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, PUT | `/api/v1/risk-acceptance/authority` | admin, risk_manager, process_owner, ciso, control_owner, auditor, viewer | erm | — | problem+json (wrapper) | Risk-Acceptance Authority Matrix CRUD. |

## Risk Acceptances

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/risk-acceptances` | admin, risk_manager, process_owner, ciso, control_owner, auditor, viewer | erm | — | problem+json | org-wide risk-acceptance review list. |
| GET, PATCH | `/api/v1/risk-acceptances/:id` | admin, risk_manager, process_owner, ciso, control_owner, auditor, viewer | erm | — | problem+json (wrapper) | /api/v1/risk-acceptances/[id] — detail + limited update. |

## Risk Quantification

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/risk-quantification/appetite` | session | erm | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/risk-quantification/appetite/:id` | session | erm | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/risk-quantification/config` | session | erm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/risk-quantification/executive-summaries` | session | erm | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/risk-quantification/executive-summaries/:id` | session | erm | — | problem+json (wrapper) |  |
| POST | `/api/v1/risk-quantification/export` | admin, risk_manager | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/risk-quantification/fair-risks` | session | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/risk-quantification/scenarios` | session | erm | — | problem+json (wrapper) | list FAIR-quantified risks. |
| GET, POST | `/api/v1/risk-quantification/sensitivity` | session | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/risk-quantification/sensitivity/:id` | session | erm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/risk-quantification/var-calculations` | session | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/risk-quantification/var-calculations/:id` | session | erm | — | problem+json (wrapper) |  |

## Risk Treatment Links

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST, DELETE | `/api/v1/risk-treatment-links` | admin, risk_manager, control_owner | erm | — | problem+json (wrapper) |  |

## Risks

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/risks` | admin, risk_manager, control_owner, process_owner | erm | — | problem+json |  |
| GET, PUT, DELETE | `/api/v1/risks/:id` | session | erm | — | legacy `{error}` |  |
| GET, POST | `/api/v1/risks/:id/acceptance` | admin, risk_manager, process_owner, ciso, control_owner | erm | — | problem+json (wrapper) | Risk Acceptance API — ISO 27005 Clause 10 formal-acceptance flow. |
| PATCH | `/api/v1/risks/:id/acceptance/:acceptanceId/revoke` | admin, risk_manager, ciso | erm | — | problem+json (wrapper) |  |
| PUT | `/api/v1/risks/:id/assessment` | admin, risk_manager, control_owner, process_owner, ciso | erm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/risks/:id/asset-links` | admin, risk_manager, control_owner | erm | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/risks/:id/asset-links/:linkId` | admin, risk_manager, control_owner | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/risks/:id/assets` | session | erm | — | — | #WAVE6-CROSS-02: which assets are exposed to this risk? Joins risk_asset + asset. |
| GET | `/api/v1/risks/:id/audit-impact` | session | erm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/risks/:id/comments` | session | erm | — | — |  |
| GET | `/api/v1/risks/:id/controls` | session | erm | — | — | #WAVE6-CROSS-02: which controls mitigate this risk? Joins risk_control + control. Soft-deleted controls are fi |
| GET | `/api/v1/risks/:id/documents` | session | erm | — | — |  |
| GET | `/api/v1/risks/:id/evaluation-log` | admin, risk_manager, control_owner, process_owner, auditor, viewer | erm | — | problem+json (wrapper) |  |
| PATCH | `/api/v1/risks/:id/evaluation-phase` | admin, risk_manager, control_owner, process_owner | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/risks/:id/findings` | session | erm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/risks/:id/framework-mappings` | admin, risk_manager | erm | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/risks/:id/framework-mappings/:mappingId` | admin, risk_manager | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/risks/:id/history` | session | erm | — | — |  |
| GET, POST | `/api/v1/risks/:id/process-links` | admin, risk_manager, process_owner | erm | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/risks/:id/process-links/:linkId` | admin, risk_manager, process_owner | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/risks/:id/processes` | session | erm | — | — | #WAVE6-CROSS-02: which processes are exposed to this risk? Joins process_risk + process. process_risk.processI |
| GET | `/api/v1/risks/:id/residual-auto` | session | erm | — | problem+json (wrapper) |  |
| PUT, PATCH | `/api/v1/risks/:id/status` | admin, risk_manager, process_owner, ciso | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/risks/:id/transitions` | session | erm | — | legacy `{error}` |  |
| GET, POST | `/api/v1/risks/:id/treatments` | admin, risk_manager, control_owner, process_owner | erm | — | problem+json (wrapper) |  |
| PUT, DELETE | `/api/v1/risks/:id/treatments/:treatmentId` | admin, risk_manager, process_owner, control_owner | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/risks/audit-impact-summary` | session | erm | — | problem+json (wrapper) |  |
| POST | `/api/v1/risks/bulk` | admin, risk_manager, control_owner, process_owner | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/risks/dashboard-summary` | session | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/risks/export` | admin, risk_manager, auditor | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/risks/group-summary` | admin, risk_manager | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/risks/heatmap` | session | erm | — | problem+json (wrapper) |  |
| GET | `/api/v1/risks/treatments/budget` | session | erm | — | problem+json (wrapper) |  |

## Roi

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/roi/overview` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/roi/recompute` | admin, risk_manager | — | — | problem+json (wrapper) |  |

## Role Dashboards

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/role-dashboards/configs` | session | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/role-dashboards/configs/:id` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/role-dashboards/data/auditor` | admin, auditor | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/role-dashboards/data/board` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/role-dashboards/data/cfo` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/role-dashboards/data/ciso` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/role-dashboards/data/department-manager` | session | — | — | problem+json |  |
| GET, POST, PUT | `/api/v1/role-dashboards/preferences` | session | — | — | problem+json (wrapper) |  |

## Roni

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/roni/overview` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/roni/scenario` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/roni/vs-roi` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |

## Root Cause Analysis

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/root-cause-analysis` | session | audit | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/root-cause-analysis/:id` | session | audit | — | legacy `{error}` |  |
| POST | `/api/v1/root-cause-analysis/:id/transition` | admin, auditor, risk_manager, control_owner, compliance_officer, ciso, quality_manager | audit | — | legacy `{error}` |  |

## Scim

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/scim/v2/Groups` | — | — | — | problem+json | [OP-079 / OP-462] SCIM v2 Groups are not supported by this service provider. |
| GET, PATCH | `/api/v1/scim/v2/Groups/:id` | — | — | — | — | [OP-079 / OP-462] SCIM v2 Groups are not supported by this service provider — see `../route.ts`. The tables `u |
| GET, POST | `/api/v1/scim/v2/Users` | — | — | — | problem+json | ════════════════════════════════════════════════════════════════════ [ARCTOS-FULL-2026-08-31 · OP-083] Org con |
| GET, PUT, PATCH, DELETE | `/api/v1/scim/v2/Users/:id` | — | — | — | — | ════════════════════════════════════════════════════════════════════ [ARCTOS-FULL-2026-08-31 · OP-083] Org con |

## Search

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/search` | session | dms | limit | problem+json (wrapper) |  |

## Signature Requests

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/signature-requests/:requestId` | session | dms | — | problem+json (wrapper) | W21-DMS-MULTISIGN-01: Signature request detail (request + signer slots). |
| POST | `/api/v1/signature-requests/:requestId/cancel` | session | dms | — | problem+json (wrapper) | W21-DMS-MULTISIGN-01: Cancel a pending signature request. Only the creator or an org admin may cancel; only wh |
| GET | `/api/v1/signature-requests/:requestId/certificate` | session | dms | — | problem+json (wrapper) | W21-DMS-MULTISIGN-01: Signature certificate as PDF — the audit evidence document for a signing ceremony. |
| POST | `/api/v1/signature-requests/:requestId/decline` | session | dms | — | problem+json (wrapper) | W21-DMS-MULTISIGN-01: Decline a document signature request. |
| POST | `/api/v1/signature-requests/:requestId/sign` | session | dms | — | problem+json (wrapper) | W21-DMS-MULTISIGN-01: Sign a document signature request. |
| GET | `/api/v1/signature-requests/:requestId/verify` | session | dms | — | problem+json (wrapper) | W21-DMS-MULTISIGN-01: Verify the signature hash chain + file integrity. |

## Simulations

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/simulations/comparisons` | session | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/simulations/comparisons/:id` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/simulations/parameters` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/simulations/runs` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/simulations/runs/:id` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/simulations/scenarios` | session | — | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/simulations/scenarios/:id` | session | — | — | problem+json (wrapper) |  |

## Subscriptions

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST, DELETE | `/api/v1/subscriptions/current` | admin | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/subscriptions/plans` | session | — | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/subscriptions/plans/:id` | session | — | — | problem+json (wrapper) |  |

## Tags

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/tags` | session | — | limit | problem+json | List tag definitions for the current org POST /api/v1/tags — Create a new tag definition |

## Tasks

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/tasks` | admin, risk_manager, dpo, auditor, control_owner | — | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/tasks/:id` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/tasks/:id/comments` | session | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/tasks/:id/notify` | admin | — | — | problem+json (wrapper) |  |
| PUT | `/api/v1/tasks/:id/status` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/tasks/overdue` | session | — | — | problem+json (wrapper) | [OP-346] Data source of the catalogue widget `table_overdue_tasks` (migration 0030). The catalogue named this  |

## Tax Cms

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/tax-cms/audit-preps` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/tax-cms/audit-preps/:id` | admin, risk_manager, auditor, viewer | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/tax-cms/dashboard` | admin, risk_manager, auditor, viewer | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/tax-cms/elements` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/tax-cms/elements/:id` | admin, risk_manager, auditor, viewer | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/tax-cms/gobd-archives` | admin, risk_manager | — | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/tax-cms/gobd-archives/:id` | admin, risk_manager, auditor, viewer | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/tax-cms/icfr-controls` | admin, risk_manager | ics | — | problem+json (wrapper) |  |
| GET, PATCH | `/api/v1/tax-cms/icfr-controls/:id` | admin, risk_manager, auditor, control_owner, viewer | ics | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/tax-cms/risks` | admin, risk_manager | erm | — | problem+json (wrapper) |  |
| GET, PATCH, DELETE | `/api/v1/tax-cms/risks/:id` | admin, risk_manager, auditor, viewer | erm | — | problem+json (wrapper) |  |

## Template Packs

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/template-packs` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/template-packs/:id` | session | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/template-packs/:id/apply` | admin | — | — | problem+json (wrapper) |  |

## Time Entries

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/time-entries` | admin, risk_manager, auditor | — | — | problem+json (wrapper) |  |

## Tprm

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/tprm/concentration` | admin, risk_manager, vendor_manager, contract_manager, ciso | tprm | — | problem+json (wrapper) |  |
| GET | `/api/v1/tprm/contracts/:id/obligations-status` | session | tprm | — | problem+json (wrapper) | TPRM Overhaul: per-contract obligation status with due/overdue counts. |
| GET | `/api/v1/tprm/contracts/renewal-watch` | session | tprm | — | problem+json (wrapper) | TPRM Overhaul: contracts due for renewal in the next 90 days + overdue. |
| GET, POST | `/api/v1/tprm/erm-sync` | admin, risk_manager | tprm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/tprm/exit-plans` | ciso, auditor | tprm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/tprm/scorecards` | session | tprm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/tprm/sla-definitions` | process_owner, contract_manager, ciso, auditor | tprm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/tprm/sla-measurements` | process_owner, contract_manager, ciso, auditor | tprm | — | problem+json (wrapper) |  |
| GET | `/api/v1/tprm/sla-monitoring` | process_owner, contract_manager, ciso, auditor | tprm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/tprm/sub-processors` | dpo, ciso, auditor | tprm | — | problem+json (wrapper) |  |
| GET | `/api/v1/tprm/templates` | admin, risk_manager, process_owner | tprm | — | problem+json (wrapper) |  |
| POST | `/api/v1/tprm/vendors/:id/ai/classify` | admin, vendor_manager, compliance_officer | tprm | — | problem+json (wrapper) | TPRM Overhaul: AI vendor classification suggester. |
| POST | `/api/v1/tprm/vendors/:id/ai/draft-dd-questions` | admin, vendor_manager, compliance_officer | tprm | — | problem+json (wrapper) | TPRM Overhaul: AI due-diligence question drafter. [ARCTOS-FULL-2026-08-31 / WP6 · S05-06, S05-09, S05-10, S05- |
| GET | `/api/v1/tprm/vendors/:id/cross-module` | session | tprm | — | problem+json (wrapper) | TPRM Overhaul: cross-module aggregation per vendor. |
| POST | `/api/v1/tprm/vendors/:id/designate` | admin, vendor_manager, compliance_officer, ciso | tprm | — | problem+json (wrapper) | TPRM Overhaul: flag a vendor as DORA-critical-ICT or LkSG-tier-1. |
| POST | `/api/v1/tprm/vendors/:id/onboarding-pack` | admin, vendor_manager, compliance_officer | tprm | — | problem+json (wrapper) | TPRM Overhaul: vendor onboarding pack (ZIP). |
| GET, POST | `/api/v1/tprm/vendors/:id/sign-off` | session | tprm | — | problem+json (wrapper) | TPRM Overhaul: vendor sign-off with hash chain. |
| GET | `/api/v1/tprm/vendors/:id/transitions` | session | tprm | — | legacy `{error}` |  |
| GET | `/api/v1/tprm/vendors/:id/transitions/blockers` | session | tprm | — | problem+json (wrapper) | TPRM Overhaul: discovery — what blocks the next vendor transition? |

## Translations

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, PUT | `/api/v1/translations/:entityType/:entityId` | session | — | — | problem+json (wrapper) | Sprint 21: GET/PUT translations for a specific entity GET /api/v1/translations/:entityType/:entityId?locale=al |
| POST | `/api/v1/translations/ai-translate` | admin, risk_manager, control_owner, process_owner, dpo | — | — | problem+json (wrapper) | Sprint 21: AI Translation API POST /api/v1/translations/ai-translate |
| GET | `/api/v1/translations/export` | admin, risk_manager | — | — | problem+json (wrapper) | Sprint 21: Translation Export API GET /api/v1/translations/export?entityType=risk&source=de&target=en&format=x |
| GET | `/api/v1/translations/heatmap` | session | — | — | problem+json (wrapper) | Sprint 21: Translation Heatmap API GET /api/v1/translations/heatmap — returns completion % per entity type per |
| POST | `/api/v1/translations/import` | admin, risk_manager | — | — | problem+json (wrapper) | Sprint 21: Translation Import API POST /api/v1/translations/import — Import XLIFF or CSV translations |
| GET | `/api/v1/translations/progress` | session | — | — | problem+json (wrapper) | Sprint 21: Translation Progress API GET /api/v1/translations/progress?entityType=risk&targetLocale=en |
| GET | `/api/v1/translations/queue` | session | — | limit, page | problem+json (wrapper) | Sprint 21: Translation Queue API GET /api/v1/translations/queue?targetLocale=en&status=missing&entityType=risk |
| GET, PUT | `/api/v1/translations/status` | session | — | — | problem+json (wrapper) | Sprint 21: Translation Status API GET /api/v1/translations/status?entityType=risk&entityId=<uuid> — get all st |
| POST | `/api/v1/translations/verify` | admin, risk_manager, control_owner, process_owner, dpo | — | — | problem+json (wrapper) | Sprint 21: Verify Translation API POST /api/v1/translations/verify — Mark a draft translation as verified |

## Usage

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/usage` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/usage/summary` | admin | — | — | problem+json (wrapper) |  |

## Users

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/users` | admin, risk_manager, control_owner, process_owner, auditor, dpo | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/users/:id` | session | — | — | problem+json (wrapper) |  |
| PUT | `/api/v1/users/:id/profile` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/users/:id/roles` | session | — | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/users/:id/roles/:roleId` | admin | — | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/users/content-language` | session | — | — | problem+json (wrapper) | Sprint 21: User Content Language Preference GET /api/v1/users/content-language — get current user's content la |
| GET | `/api/v1/users/me` | session | — | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/users/me/dashboard-layout` | session | — | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/users/me/nav-preferences` | session | — | — | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/users/me/notification-preferences` | session | — | — | problem+json (wrapper) |  |

## Vendors

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/vendors` | admin, risk_manager, process_owner, vendor_manager, contract_manager | tprm | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/vendors/:id` | session | tprm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/vendors/:id/assessments` | — | — | — | — | /api/v1/vendors/[id]/assessments — Wave-24-D2 canonical alias |
| GET | `/api/v1/vendors/:id/assessments/schema` | session | tprm | — | legacy `{error}` | Wave-25-C2 |
| GET, POST | `/api/v1/vendors/:id/contacts` | admin, risk_manager, process_owner | tprm | — | problem+json (wrapper) |  |
| GET | `/api/v1/vendors/:id/dd-sessions` | session | tprm | — | problem+json (wrapper) |  |
| POST | `/api/v1/vendors/:id/dd/invite` | admin, risk_manager | tprm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/vendors/:id/due-diligence` | admin, risk_manager | tprm | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/vendors/:id/risk-assessments` | admin, risk_manager, vendor_manager, contract_manager | tprm | — | problem+json (wrapper) |  |
| GET | `/api/v1/vendors/:id/risk-profile` | session | tprm | — | legacy `{error}` | Wave-24-D3 aggregated profile |
| GET | `/api/v1/vendors/:id/transitions` | session | tprm | — | legacy `{error}` |  |
| GET | `/api/v1/vendors/dashboard` | session | tprm | — | problem+json (wrapper) |  |
| POST | `/api/v1/vendors/dd/submit` | — | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/vendors/enums` | session | — | — | problem+json (wrapper) |  |

## Webhooks

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/webhooks` | admin | — | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/webhooks/:id` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/webhooks/:id/deliveries` | admin | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/webhooks/:id/test` | admin | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/webhooks/event-types` | admin | — | — | problem+json (wrapper) |  |
| POST | `/api/v1/webhooks/resend` | — | — | — | problem+json |  |

## Whistleblowing

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/whistleblowing/audit-log` | whistleblowing_officer, ombudsperson | whistleblowing | limit, offset | problem+json (wrapper) | access log of the reporting office |
| GET, POST, PUT, PATCH, DELETE | `/api/v1/whistleblowing/cases` | whistleblowing_officer, ombudsperson | whistleblowing | — | problem+json | List cases (HinSchG officers, paginated) |
| GET | `/api/v1/whistleblowing/cases/:id` | whistleblowing_officer, ombudsperson | whistleblowing | — | problem+json (wrapper) | Case detail with decrypted content |
| PUT | `/api/v1/whistleblowing/cases/:id/acknowledge` | whistleblowing_officer, ombudsperson | whistleblowing | — | problem+json (wrapper) | Mark case as acknowledged |
| PUT | `/api/v1/whistleblowing/cases/:id/assign` | whistleblowing_officer, ombudsperson | whistleblowing | — | problem+json (wrapper) | Assign case to ombudsperson |
| POST | `/api/v1/whistleblowing/cases/:id/message` | whistleblowing_officer, ombudsperson | whistleblowing | — | problem+json (wrapper) | Ombudsperson sends encrypted message |
| PUT | `/api/v1/whistleblowing/cases/:id/resolve` | whistleblowing_officer, ombudsperson | whistleblowing | — | problem+json (wrapper) | Resolve case with category + encrypted resolution |
| GET | `/api/v1/whistleblowing/handlers` | whistleblowing_officer | whistleblowing | — | problem+json (wrapper) | [OP-399] GET /api/v1/whistleblowing/handlers — the whistleblowing officers and ombudspersons of the organisati |
| GET | `/api/v1/whistleblowing/intake` | — | — | — | — | #WAVE6-WB-01: discovery payload for the intake channel. The 405 on POST /whistleblowing/cases points callers a |
| GET | `/api/v1/whistleblowing/intake-codes` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/whistleblowing/intake/record` | whistleblowing_officer | whistleblowing | — | problem+json (wrapper) | [OP-400] POST /api/v1/whistleblowing/intake/record — the reporting office records a report it received by tele |
| POST | `/api/v1/whistleblowing/intake/submit` | — | — | — | problem+json (wrapper) | #WAVE6-WB-01: HinSchG (German whistleblower-protection law) requires an anonymous-intake channel. The 405 on P |
| GET, POST, PATCH | `/api/v1/whistleblowing/investigations` | session | whistleblowing | — | problem+json (wrapper) |  |
| GET | `/api/v1/whistleblowing/ombudsperson-activity` | whistleblowing_officer | whistleblowing | — | problem+json (wrapper) | [OP-399] GET /api/v1/whistleblowing/ombudsperson-activity — what the ombudspersons of the organisation did wit |
| GET, POST | `/api/v1/whistleblowing/ombudsperson-assignments` | whistleblowing_officer, ombudsperson | whistleblowing | — | problem+json (wrapper) | [OP-399] Case assignments of the ombudsperson. |
| POST | `/api/v1/whistleblowing/ombudsperson-assignments/:id/revoke` | whistleblowing_officer | whistleblowing | — | problem+json (wrapper) | [OP-399] POST /api/v1/whistleblowing/ombudsperson-assignments/[id]/revoke — the whistleblowing officer ends an |
| GET, POST | `/api/v1/whistleblowing/protection` | session | whistleblowing | — | problem+json (wrapper) |  |
| GET | `/api/v1/whistleblowing/statistics` | admin, whistleblowing_officer, ombudsperson | whistleblowing | — | problem+json (wrapper) | Anonymized KPIs (HinSchG officers) |

## Work Items

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/work-items` | session | — | limit | problem+json (wrapper) |  |
| GET, PUT | `/api/v1/work-items/:id` | session | — | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/work-items/:id/links` | session | — | — | problem+json (wrapper) |  |
| DELETE | `/api/v1/work-items/:id/links/:linkId` | session | — | — | problem+json (wrapper) |  |
| PUT | `/api/v1/work-items/:id/status` | session | — | — | problem+json (wrapper) |  |

## Workflow Entities

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/v1/workflow-entities` | session | — | — | problem+json (wrapper) |  |
| GET | `/api/v1/workflow-entities/:type/records` | session | — | — | problem+json (wrapper) |  |

## Xbrl

| Method | Path | Auth | Module | Pagination | Errors | Notes |
|---|---|---|---|---|---|---|
| GET, POST | `/api/v1/xbrl/tagging-instances` | session | reporting | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/xbrl/tagging-instances/:id` | session | reporting | — | problem+json (wrapper) |  |
| POST | `/api/v1/xbrl/tagging-instances/:id/status` | admin, risk_manager, compliance_officer | reporting | — | problem+json (wrapper) |  |
| GET | `/api/v1/xbrl/tags` | session | reporting | — | problem+json (wrapper) |  |
| GET, POST | `/api/v1/xbrl/taxonomies` | session | reporting | — | problem+json (wrapper) |  |
| GET, PUT, DELETE | `/api/v1/xbrl/taxonomies/:id` | session | reporting | — | problem+json (wrapper) |  |
| POST | `/api/v1/xbrl/taxonomies/:id/tags` | admin | reporting | — | problem+json (wrapper) |  |

---

_1587 routes, 2349 operations. Regenerate with `node scripts/generate-api-reference.mjs`._
