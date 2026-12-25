// #WP3-S02-05 — Resolution of anonymous access tokens under the runtime role
// grc_app
//
// Finding S02-05 (High, reproduced in SQL): every anonymous token endpoint
// (invite acceptance, SCIM, vendor DD portal, HinSchG mailbox, iCal feed,
// branding CSS) reads its access table WITHOUT an org context — there cannot
// be one, because the organisation only follows FROM the token. Under
// `grc_app` (rolsuper=f, rolbypassrls=f) the FORCE RLS policies filter every
// one of these queries down to 0 rows. A valid token was indistinguishable
// from an invalid one; invitations could never be accepted, and departed
// employees could never be deprovisioned via SCIM.
//
// Approach (deliberately two-stage, see migration 0412):
//   1. EXACTLY the token resolution runs through a narrowly scoped
//      SECURITY DEFINER function with a fixed `search_path`. It returns only
//      the fields needed to determine the org context.
//   2. The caller then establishes a normal, org-bound RLS context via
//      `withAnonymousTokenContext()`. ALL further queries of the handler run
//      fully under RLS again.
//
// What does NOT happen here: no RLS policy is changed, no
// `app.bypass_rls`, no superuser connection. The policy-side alternative has
// been handed over to WP2 in /work/audit/remediation/WP3.md.

import { createHash } from "crypto";
import { db, withOrgReadContext } from "@grc/db";
import { sql } from "drizzle-orm";

/** SHA-256 hex — the same function SCIM tokens already use. */
export function hashOpaqueToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

type Row = Record<string, unknown>;

async function callResolver(
  fnCall: ReturnType<typeof sql>,
): Promise<Row | null> {
  const result = (await db.execute(fnCall)) as unknown as Row[];
  const rows = Array.isArray(result)
    ? result
    : ((result as { rows?: Row[] }).rows ?? []);
  // [OP-065] `rows[0]` exists when the array is non-empty; `?? null` says
  // the same as the length check and matches the return type.
  return rows[0] ?? null;
}

export interface ResolvedScimToken {
  id: string;
  orgId: string;
  isActive: boolean;
  expiresAt: Date | null;
  revokedAt: Date | null;
}

export async function resolveScimTokenHash(
  tokenHash: string,
): Promise<ResolvedScimToken | null> {
  const row = await callResolver(
    sql`SELECT * FROM public.auth_resolve_scim_token(${tokenHash})`,
  );
  if (!row) return null;
  return {
    id: String(row.id),
    orgId: String(row.org_id),
    isActive: row.is_active === true,
    expiresAt: row.expires_at ? new Date(row.expires_at as string) : null,
    revokedAt: row.revoked_at ? new Date(row.revoked_at as string) : null,
  };
}

export async function touchScimToken(tokenId: string): Promise<void> {
  try {
    await db.execute(sql`SELECT public.auth_touch_scim_token(${tokenId})`);
  } catch (err) {
    // #WP3-S02-15: the previous bare UPDATE without try/catch could abort
    // authentication with a 500 AFTER a successful token check. A failed
    // timestamp must not be an auth error.
    console.warn(
      "[scim] last_used_at update failed:",
      err instanceof Error ? err.message : err,
    );
  }
}

export async function resolveDdSessionTokenHash(
  tokenHash: string,
): Promise<{ id: string; orgId: string } | null> {
  const row = await callResolver(
    sql`SELECT * FROM public.auth_resolve_dd_session_token(${tokenHash})`,
  );
  return row ? { id: String(row.id), orgId: String(row.org_id) } : null;
}

export async function resolveWbMailboxToken(token: string): Promise<{
  id: string;
  reportId: string;
  orgId: string;
  expiresAt: Date;
} | null> {
  const row = await callResolver(
    sql`SELECT * FROM public.auth_resolve_wb_mailbox_token(${token})`,
  );
  if (!row) return null;
  return {
    id: String(row.id),
    reportId: String(row.report_id),
    orgId: String(row.org_id),
    expiresAt: new Date(row.expires_at as string),
  };
}

interface ResolvedBiShareToken {
  id: string;
  orgId: string;
  reportId: string;
  /** bcrypt hash, or null when the link has no password. */
  passwordHash: string | null;
  expiresAt: Date | null;
  isActive: boolean;
}

/**
 * [OP-357] Share link of a BI report (migration 0544). Returns the row
 * whatever its state; the caller decides between inactive, expired and
 * password-protected.
 */
export async function resolveBiShareToken(
  token: string,
): Promise<ResolvedBiShareToken | null> {
  const row = await callResolver(
    sql`SELECT * FROM public.auth_resolve_bi_share_token(${token})`,
  );
  if (!row) return null;
  return {
    id: String(row.id),
    orgId: String(row.org_id),
    reportId: String(row.report_id),
    passwordHash: row.password_hash ? String(row.password_hash) : null,
    expiresAt: row.expires_at ? new Date(row.expires_at as string) : null,
    isActive: row.is_active === true,
  };
}

export async function resolveOrgByCode(orgCode: string): Promise<{
  id: string;
  name: string;
  shortName: string | null;
} | null> {
  const row = await callResolver(
    sql`SELECT * FROM public.auth_resolve_org_by_code(${orgCode})`,
  );
  if (!row) return null;
  return {
    id: String(row.id),
    name: String(row.name),
    shortName: row.short_name ? String(row.short_name) : null,
  };
}

export async function resolveIcalTokenHash(
  tokenHash: string,
): Promise<{ userId: string; orgId: string } | null> {
  const row = await callResolver(
    sql`SELECT * FROM public.auth_resolve_ical_token(${tokenHash})`,
  );
  return row
    ? { userId: String(row.user_id), orgId: String(row.org_id) }
    : null;
}

/**
 * Durable, cross-instance SAML replay protection (S02-23).
 * @returns true if the assertion ID was NEW; false on a replay.
 */
export async function consumeSamlAssertionId(
  assertionId: string,
  orgId: string,
  expiresAt: Date,
): Promise<boolean> {
  const row = await callResolver(
    sql`SELECT public.auth_consume_saml_assertion(${assertionId}, ${orgId}::uuid, ${expiresAt.toISOString()}::timestamptz) AS fresh`,
  );
  return row?.fresh === true;
}

/**
 * Establish a normal, org-scoped RLS context for the remainder of an anonymous
 * token request. Everything inside runs under full RLS on a dedicated,
 * connection-pinned context.
 *
 * #WP3-S02-08: this replaces the pattern
 * `db.execute(sql\`SELECT set_config('app.current_org_id', X, false)\`)`, which
 * wrote a SESSION-level GUC onto a shared base-pool connection and leaked that
 * org context into every later, context-free query on the same connection.
 */
export async function withAnonymousTokenContext<T>(
  orgId: string,
  fn: (
    scopedDb: Parameters<Parameters<typeof withOrgReadContext>[1]>[0],
  ) => Promise<T>,
  opts?: { userId?: string | null },
): Promise<T> {
  return withOrgReadContext(orgId, fn, opts);
}
