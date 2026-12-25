// [OP-403] The built-in checks of continuous auditing.
//
// A rule of type "builtin" names its check in dataSource.check_type. The
// runner refused every such rule since Welle 6a (it had recorded "passed"
// without checking). These are the checks the worker now executes; a rule
// naming another one is refused when it is created.

import { USER_ROLES } from "./types/platform";
import { checkOutboundUrl } from "./url-safety";

export const BUILTIN_AUDIT_CHECKS = [
  // Users holding two roles of a conflicting pair in the same organisation.
  // condition.conflicting_roles: [roleA, roleB] or [[a, b], [c, d], ...]
  "segregation_of_duties",
  // Users with the third-line role "auditor" who also hold a first-line role
  // (process_owner, control_owner): Three Lines independence.
  "lines_of_defense_independence",
  // Active controls without a completed test within condition.max_age_days
  // (default 365).
  "stale_control_tests",
] as const;

type BuiltinAuditCheck = (typeof BUILTIN_AUDIT_CHECKS)[number];

/** Normalises conflicting_roles to a list of pairs, or null if malformed. */
export function conflictingRolePairs(
  value: unknown,
): Array<[string, string]> | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const pairs: unknown[] = Array.isArray(value[0]) ? value : [value];
  const out: Array<[string, string]> = [];
  for (const p of pairs) {
    if (
      !Array.isArray(p) ||
      p.length !== 2 ||
      typeof p[0] !== "string" ||
      typeof p[1] !== "string" ||
      p[0] === p[1]
    ) {
      return null;
    }
    out.push([p[0], p[1]]);
  }
  return out;
}

/** Null when the rule definition is executable, else the reason it is not. */
export function validateBuiltinAuditRule(
  dataSource: Record<string, unknown>,
  condition: Record<string, unknown>,
): string | null {
  const checkType = dataSource.check_type;
  if (
    typeof checkType !== "string" ||
    !(BUILTIN_AUDIT_CHECKS as readonly string[]).includes(checkType)
  ) {
    return `dataSource.check_type must be one of: ${BUILTIN_AUDIT_CHECKS.join(", ")}`;
  }
  const check = checkType as BuiltinAuditCheck;
  if (check === "segregation_of_duties") {
    const pairs = conflictingRolePairs(condition.conflicting_roles);
    if (!pairs) {
      return "condition.conflicting_roles must be a pair of different roles, or a list of such pairs";
    }
    const unknown = pairs
      .flat()
      .filter((r) => !(USER_ROLES as readonly string[]).includes(r));
    if (unknown.length > 0) {
      return `Unknown role(s) in condition.conflicting_roles: ${[...new Set(unknown)].join(", ")}`;
    }
  }
  if (check === "stale_control_tests" && condition.max_age_days !== undefined) {
    const d = Number(condition.max_age_days);
    if (!Number.isInteger(d) || d < 1 || d > 3650) {
      return "condition.max_age_days must be a whole number of days between 1 and 3650";
    }
  }
  return null;
}

// [OP-426] Rules of type "api_check" call one HTTPS endpoint and compare the
// answer with the rule's condition. The definition is validated here (pure,
// usable in routes); the request itself runs in the worker through
// `@grc/shared/lib/continuous-audit-api-check`, behind the SSRF guard.
//
// dataSource: { url: "https://…", method?: "GET" | "HEAD" }
// condition:  { expected_status?: number[]   (default: any 2xx),
//               max_response_ms?: number     (1–60000),
//               body_contains?: string       (GET only, ≤ 500 characters) }
//
// No request headers are accepted, so a rule never stores a credential;
// endpoints that need authentication cannot be checked this way.
const API_CHECK_METHODS = ["GET", "HEAD"] as const;

export function validateApiCheckRule(
  dataSource: Record<string, unknown>,
  condition: Record<string, unknown>,
): string | null {
  const url = dataSource.url;
  if (typeof url !== "string" || url.length > 2000) {
    return "dataSource.url must be an https URL of at most 2000 characters";
  }
  const literal = checkOutboundUrl(url, {
    requireHttps: true,
    purpose: "continuous audit API checks",
  });
  if (!literal.ok) return `dataSource.url: ${literal.reason}`;
  const method = dataSource.method ?? "GET";
  if (!(API_CHECK_METHODS as readonly unknown[]).includes(method)) {
    return `dataSource.method must be one of: ${API_CHECK_METHODS.join(", ")}`;
  }
  if (dataSource.headers !== undefined) {
    return "dataSource.headers is not supported: a rule must not store credentials";
  }
  const expected = condition.expected_status;
  if (expected !== undefined) {
    if (
      !Array.isArray(expected) ||
      expected.length === 0 ||
      expected.length > 20 ||
      !expected.every((s) => Number.isInteger(s) && s >= 100 && s <= 599)
    ) {
      return "condition.expected_status must be a list of 1 to 20 HTTP status codes";
    }
  }
  const maxMs = condition.max_response_ms;
  if (
    maxMs !== undefined &&
    (!Number.isInteger(maxMs) ||
      (maxMs as number) < 1 ||
      (maxMs as number) > 60_000)
  ) {
    return "condition.max_response_ms must be a whole number between 1 and 60000";
  }
  const contains = condition.body_contains;
  if (contains !== undefined) {
    if (
      typeof contains !== "string" ||
      contains === "" ||
      contains.length > 500
    ) {
      return "condition.body_contains must be a non-empty string of at most 500 characters";
    }
    if (method === "HEAD") {
      return "condition.body_contains needs method GET: a HEAD answer has no body";
    }
  }
  return null;
}
