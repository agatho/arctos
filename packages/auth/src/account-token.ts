import type { SupportedLocale } from "@grc/shared/locales";
import { randomBytes, createHash } from "node:crypto";
import {
  db,
  ssoConfig,
  userOrganizationRole,
  withOrgReadContext,
  withUserReadContext,
} from "@grc/db";
import { and, eq, isNull, sql } from "drizzle-orm";

export type AccountTokenPurpose =
  "email_verify" | "password_set" | "password_reset";

// Seconds. A reset token is the most attractive to steal and the cheapest to
// re-request, so it is the shortest; password_set matches the 7-day
// invitation expiry so an invitation and its credential link die together.
export const ACCOUNT_TOKEN_TTL: Record<AccountTokenPurpose, number> = {
  email_verify: 24 * 3600,
  password_set: 7 * 24 * 3600,
  password_reset: 3600,
};

/**
 * The raw secret goes in the mail; only the hash is stored. Same SHA-256
 * posture as scim_token and user.ical_token_hash.
 */
export function generateAccountToken(): { raw: string; hash: string } {
  const raw = randomBytes(32).toString("base64url");
  return { raw, hash: createHash("sha256").update(raw).digest("hex") };
}

export function hashAccountToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

interface IssueAccountTokenInput {
  purpose: AccountTokenPurpose;
  email: string;
  tokenHash: string;
  ttlSeconds: number;
  userId?: string | null;
  invitationId?: string | null;
}

/** NULL from the function means the per-address cap was hit. */
export async function issueAccountToken(
  input: IssueAccountTokenInput,
): Promise<string | null> {
  const rows = (await db.execute(sql`
    SELECT auth_issue_account_token(
      ${input.purpose}::account_token_purpose,
      ${input.email},
      ${input.tokenHash},
      ${input.ttlSeconds},
      ${input.userId ?? null}::uuid,
      ${input.invitationId ?? null}::uuid
    ) AS id
  `)) as unknown as { id: string | null }[];
  return rows[0]?.id ?? null;
}

interface ConsumedToken {
  id: string;
  userId: string | null;
  email: string;
  invitationId: string | null;
}

export async function consumeAccountToken(
  purpose: AccountTokenPurpose,
  tokenHash: string,
): Promise<ConsumedToken | null> {
  const rows = (await db.execute(sql`
    SELECT id, user_id, email, invitation_id
      FROM auth_consume_account_token(
        ${purpose}::account_token_purpose, ${tokenHash}
      )
  `)) as unknown as {
    id: string;
    user_id: string | null;
    email: string;
    invitation_id: string | null;
  }[];
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    email: row.email,
    invitationId: row.invitation_id,
  };
}

export async function setPassword(
  userId: string,
  passwordHash: string,
): Promise<void> {
  await db.execute(
    sql`SELECT auth_set_password(${userId}::uuid, ${passwordHash})`,
  );
}

interface AcceptedInvitation {
  userId: string;
  orgId: string;
  /**
   * false when the address already had a credential, which was KEPT. The
   * invitation proves control of the mailbox, not of the account, so
   * overwriting would turn any invitation into a password reset. Callers must
   * not tell the invitee their chosen password was set when this is false
   * (OP-285, migration 0489).
   */
  passwordSet: boolean;
}

export async function acceptInvitation(
  invitationId: string,
  name: string,
  passwordHash: string,
): Promise<AcceptedInvitation | null> {
  const rows = (await db.execute(sql`
    SELECT user_id, org_id, password_set
      FROM auth_accept_invitation(
        ${invitationId}::uuid, ${name}, ${passwordHash}
      )
  `)) as unknown as {
    user_id: string;
    org_id: string;
    password_set: boolean;
  }[];
  const row = rows[0];
  return row
    ? { userId: row.user_id, orgId: row.org_id, passwordSet: row.password_set }
    : null;
}

interface EnqueueAccountMailInput {
  // [OP-318] Project C added the three keys B left in the SQL allowlist and
  // the registry. Keep this union and GENERIC_TEMPLATES in step:
  // template-coverage.test.ts scans type unions too and fails on a key no
  // renderer knows.
  templateKey:
    | "user_invited"
    | "account_password_reset"
    | "account_verify_email"
    | "account_pending_approval"
    | "account_registration_approved";
  to: string;
  data: Record<string, unknown>;
  locale: SupportedLocale;
  idempotencyKey: string;
}

export async function enqueueAccountMail(
  input: EnqueueAccountMailInput,
): Promise<string | null> {
  const rows = (await db.execute(sql`
    SELECT auth_enqueue_account_mail(
      ${input.templateKey}, ${input.to},
      ${JSON.stringify(input.data)}::jsonb,
      ${input.locale}, ${input.idempotencyKey}
    ) AS id
  `)) as unknown as { id: string | null }[];
  return rows[0]?.id ?? null;
}

interface ResetCandidate {
  id: string;
  email: string;
  isActive: boolean;
  language: string;
  /** True when ANY of the user's orgs has active, enforced SSO. */
  ssoEnforced: boolean;
  /** True when the user holds the admin role in at least one org. */
  isAdmin: boolean;
}

/**
 * Answers the questions /forgot-password needs and nothing else.
 *
 * Three reads, each through the door its table actually has:
 *  - `user` is FORCE RLS and a public route has no app.current_user_id, so it
 *    goes through auth_lookup_user_by_email (migration 0455, SECURITY DEFINER);
 *  - user_organization_role is read under withUserReadContext, exactly as
 *    loadRoles does;
 *  - sso_config is org-scoped, so each org is read under withOrgReadContext.
 *    A plain `db` read here matches no policy under grc_app and returns zero
 *    rows without an error, which would make every account look non-SSO.
 *
 * The SSO predicate mirrors checkSsoEnforcement in providers.ts:
 * enforce_sso AND is_active AND deleted_at IS NULL.
 */
export async function lookupUserForReset(
  email: string,
): Promise<ResetCandidate | null> {
  const rows = (await db.execute(sql`
    SELECT id, email, is_active, language
      FROM auth_lookup_user_by_email(${email.trim().toLowerCase()})
  `)) as unknown as {
    id: string;
    email: string;
    is_active: boolean;
    language: string;
  }[];
  const row = rows[0];
  if (!row) return null;

  const roles = await withUserReadContext(row.id, (tx) =>
    tx
      .select({
        orgId: userOrganizationRole.orgId,
        role: userOrganizationRole.role,
      })
      .from(userOrganizationRole)
      .where(
        and(
          eq(userOrganizationRole.userId, row.id),
          isNull(userOrganizationRole.deletedAt),
        ),
      ),
  );

  const orgIds = [...new Set(roles.map((r) => r.orgId))];
  let ssoEnforced = false;
  for (const orgId of orgIds) {
    const enforcing = await withOrgReadContext(orgId, (tx) =>
      tx
        .select({ id: ssoConfig.id })
        .from(ssoConfig)
        .where(
          and(
            eq(ssoConfig.orgId, orgId),
            eq(ssoConfig.enforceSSO, true),
            eq(ssoConfig.isActive, true),
            isNull(ssoConfig.deletedAt),
          ),
        )
        .limit(1),
    );
    if (enforcing.length > 0) {
      ssoEnforced = true;
      break;
    }
  }

  return {
    id: row.id,
    email: row.email,
    isActive: row.is_active,
    language: row.language,
    ssoEnforced,
    isAdmin: roles.some((r) => r.role === "admin"),
  };
}
