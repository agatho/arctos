import { z } from "zod";

/**
 * [OP-318] The five states of a self-service registration request.
 *
 * They were written out three times — the Postgres `registration_status` enum
 * in migration 0493, a TypeScript union in `packages/auth/src/registration.ts`,
 * and a `z.enum([...])` in `apps/web/.../api/v1/registrations/route.ts`. A
 * sixth state would have had to be added in all three, and nothing would have
 * complained if it reached only two: the filter would simply have rejected a
 * state the database happily stores.
 *
 * This package is the home for it rather than `@grc/auth`, for two reasons.
 * It is where the conventions put validation constants, and both consumers
 * already depend on it — whereas a route importing a plain constant from
 * `@grc/auth` forces every test that mocks that module to re-declare the
 * constant, which is the duplication again, one layer down.
 *
 * The migration remains the only other copy, and it is the authority: these
 * strings are the enum labels. `packages/db/tests/rls/registration-request.test.ts`
 * is where a divergence from the database surfaces.
 */
// Not exported: the two things below are what consumers need, and an export
// nothing imports is what `scripts/audit-dead-exports.mjs` counts. Export it
// the day something actually iterates the states.
const REGISTRATION_STATUSES = [
  "pending_verification",
  "verified",
  "approved",
  "rejected",
  "expired",
] as const;

/** The state of one request. Used in `packages/auth/src/registration.ts`. */
export type RegistrationStatus = (typeof REGISTRATION_STATUSES)[number];

/** The validator for a `?status=` filter. Used by the list route. */
export const registrationStatusSchema = z.enum(REGISTRATION_STATUSES);
