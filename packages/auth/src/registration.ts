import { db } from "@grc/db";
import type { RegistrationStatus } from "@grc/shared";
import type { SupportedLocale } from "@grc/shared/locales";
import { sql } from "drizzle-orm";

/**
 * `RegistrationStatus` comes from `@grc/shared` and is not re-exported here:
 * the five state names used to exist in three copies (the Postgres enum in
 * migration 0493, a union in this file, and a `z.enum([...])` in the list
 * route), and one home for them is the point. `RegistrationRow` is not
 * exported either — nothing outside this module names it, and an export
 * nothing imports is what `scripts/audit-dead-exports.mjs` counts. Callers
 * still get both types through the signatures below, structurally.
 */
interface RegistrationRow {
  id: string;
  status: RegistrationStatus;
  email: string;
  fullName: string;
  company: string;
  note: string | null;
  /**
   * The applicant's language as the row carries it. `string`, not
   * `SupportedLocale`: a row outlives any particular locale set, and a
   * request stored before a language was removed still has to be readable.
   * Callers resolve it with `negotiateLocale` at the point of use (OP-341).
   */
  locale: string;
  orgId: string | null;
  userId: string | null;
  decidedAt: string | null;
  rejectReason: string | null;
  createdAt: string;
}

interface CreateRegistrationInput {
  email: string;
  fullName: string;
  company: string;
  note?: string | null;
  /**
   * [OP-326] Required, not optional with a default. The column has a default
   * (`en`), and leaving the choice to it would mean a request whose language
   * is nobody's decision -- which is the defect this closes. A caller that
   * genuinely knows nothing passes `DEFAULT_LOCALE` and says so.
   */
  locale: SupportedLocale;
}

/**
 * NULL means refused, and the caller must not say which refusal it was: the
 * address already has an account, a request is already open, or a field was
 * blank. /register answers the same in every case.
 */
export async function createRegistrationRequest(
  input: CreateRegistrationInput,
): Promise<string | null> {
  const rows = (await db.execute(sql`
    SELECT auth_create_registration_request(
      ${input.email}, ${input.fullName}, ${input.company},
      ${input.note ?? null}, ${input.locale}
    ) AS id
  `)) as unknown as { id: string | null }[];
  return rows[0]?.id ?? null;
}

export async function verifyRegistration(
  tokenHash: string,
): Promise<{ requestId: string; email: string } | null> {
  const rows = (await db.execute(sql`
    SELECT request_id, email FROM auth_verify_registration(${tokenHash})
  `)) as unknown as { request_id: string; email: string }[];
  const row = rows[0];
  return row ? { requestId: row.request_id, email: row.email } : null;
}

export async function listRegistrations(
  status?: RegistrationStatus,
): Promise<RegistrationRow[]> {
  const rows = (await db.execute(sql`
    SELECT id, status, email, full_name, company, note, locale, org_id,
           user_id, decided_at, reject_reason, created_at
      FROM auth_list_registrations(
        ${status ?? null}::registration_status
      )
  `)) as unknown as {
    id: string;
    status: RegistrationStatus;
    email: string;
    full_name: string;
    company: string;
    note: string | null;
    locale: string;
    org_id: string | null;
    user_id: string | null;
    decided_at: string | null;
    reject_reason: string | null;
    created_at: string;
  }[];
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    email: r.email,
    fullName: r.full_name,
    company: r.company,
    note: r.note,
    locale: r.locale,
    orgId: r.org_id,
    userId: r.user_id,
    decidedAt: r.decided_at,
    rejectReason: r.reject_reason,
    createdAt: r.created_at,
  }));
}

/**
 * Throws if `decidedBy` is not an active platform administrator; returns null
 * when the request is not in the verified state.
 */
export async function approveRegistration(
  requestId: string,
  decidedBy: string,
): Promise<{
  userId: string;
  orgId: string;
  email: string;
  fullName: string;
  locale: string;
} | null> {
  const rows = (await db.execute(sql`
    SELECT user_id, org_id, email, full_name, locale
      FROM auth_approve_registration(${requestId}::uuid, ${decidedBy}::uuid)
  `)) as unknown as {
    user_id: string;
    org_id: string;
    email: string;
    full_name: string;
    locale: string;
  }[];
  const row = rows[0];
  return row
    ? {
        userId: row.user_id,
        orgId: row.org_id,
        email: row.email,
        fullName: row.full_name,
        // [OP-326] Comes back with the account so that the approval mail can
        // be written in the applicant's language without a second query.
        locale: row.locale,
      }
    : null;
}

/**
 * Throws if `decidedBy` is not an active platform administrator; returns
 * false when the request was already decided.
 */
export async function rejectRegistration(
  requestId: string,
  decidedBy: string,
  reason: string | null,
): Promise<boolean> {
  const rows = (await db.execute(sql`
    SELECT auth_reject_registration(
      ${requestId}::uuid, ${decidedBy}::uuid, ${reason}
    ) AS ok
  `)) as unknown as { ok: boolean }[];
  return rows[0]?.ok === true;
}
