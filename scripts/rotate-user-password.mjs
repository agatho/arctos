#!/usr/bin/env node
// Operator script: set one user's password from the shell.
//
// Usage:
//   ARCTOS_NEW_PASSWORD='...' node scripts/rotate-user-password.mjs <email>
//   printf '%s' '...' | node scripts/rotate-user-password.mjs <email>
//
// The password is read from ARCTOS_NEW_PASSWORD or from standard input and
// never from an argument: an argument is visible in the process list and ends
// up in the shell history.
//
// The credential is written through `auth_set_password` (migration 0487), the
// same function the application uses. Besides the hash it clears the lockout
// and `must_change_password` and moves `sessions_valid_from`, so every session
// opened with the old password dies. A plain UPDATE of `password_hash` would
// leave those sessions alive.
//
// DATABASE_URL has to name a role that can read `"user"` without a session
// context (the table is FORCE RLS), i.e. the owner connection the migrations
// use. TLS follows the `sslmode` of that URL.

import { hash } from "bcryptjs";
import postgres from "postgres";

const USAGE =
  "usage: ARCTOS_NEW_PASSWORD=... node scripts/rotate-user-password.mjs <email>";

const args = process.argv.slice(2);
if (args.length !== 1) {
  console.error(USAGE);
  if (args.length > 1) {
    console.error(
      "the password is not accepted as an argument; pass it in ARCTOS_NEW_PASSWORD or on standard input",
    );
  }
  process.exit(2);
}
const email = args[0];

async function readStdin() {
  if (process.stdin.isTTY) return "";
  let data = "";
  for await (const chunk of process.stdin) data += chunk;
  return data.replace(/\r?\n$/, "");
}

const password = process.env.ARCTOS_NEW_PASSWORD || (await readStdin());
if (!password) {
  console.error(USAGE);
  process.exit(2);
}
if (password.length < 12) {
  console.error("password must be at least 12 characters");
  process.exit(2);
}

const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) {
  console.error("DATABASE_URL is required");
  process.exit(2);
}

const sql = postgres(dbUrl, { max: 1 });

let exitCode = 0;
try {
  const hashed = await hash(password, 12);
  const users = await sql`SELECT id, email FROM "user" WHERE email = ${email}`;
  if (users.length !== 1) {
    console.error(
      users.length === 0
        ? `no user found for email=${email}`
        : `${users.length} users match email=${email}; nothing changed`,
    );
    exitCode = 1;
  } else {
    await sql`SELECT auth_set_password(${users[0].id}::uuid, ${hashed})`;
    console.log(
      `rotated password for ${users[0].email} (id=${users[0].id}); existing sessions are invalidated`,
    );
  }
} finally {
  await sql.end();
}
process.exit(exitCode);
