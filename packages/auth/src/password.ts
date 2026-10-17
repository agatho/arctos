import { hash, compare } from "bcryptjs";

// Cost 12, matching every existing hash site: packages/db/src/create-admin.ts
// (:65), seed.ts (:343) and seed-e2e-users.ts (:244). The plan named a fourth,
// `scripts/rotate-user-password.mjs`; it does not exist under that or any
// name, and the operator-side length check it describes is create-admin.ts:61.
//
// bcrypt truncates at 72 BYTES, not characters, which is why
// `validatePassword` in @grc/shared rejects anything longer before it reaches
// here: silently ignoring the tail of a passphrase would make two different
// passwords equivalent.
const BCRYPT_COST = 12;

export async function hashPassword(plain: string): Promise<string> {
  return hash(plain, BCRYPT_COST);
}

export async function verifyPassword(
  plain: string,
  passwordHash: string,
): Promise<boolean> {
  return compare(plain, passwordHash);
}
