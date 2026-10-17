import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { createTestDb, requireRow } from "../helpers";
import {
  createRegistrationRequest,
  verifyRegistration,
  listRegistrations,
  approveRegistration,
  rejectRegistration,
} from "../../../auth/src/registration";

// The wrappers talk through `db` from @grc/db, which reads DATABASE_URL on
// import. This client is only for setup, cleanup and the one status nudge the
// wrappers deliberately cannot do.
const admin = createTestDb();
const suffix = Date.now();
const addr = (n: string) => `op318-wrap-${n}-${suffix}@example.test`;

let adminUserId: string;
let plainUserId: string;

beforeAll(async () => {
  const a = await admin.client`
    INSERT INTO "user" (email, name)
    VALUES (${addr("decider")}, 'Deciding Admin') RETURNING id`;
  adminUserId = requireRow(a, "decider").id as string;
  await admin.client`INSERT INTO platform_admin (user_id) VALUES (${adminUserId})`;
  const p = await admin.client`
    INSERT INTO "user" (email, name)
    VALUES (${addr("plain")}, 'Plain User') RETURNING id`;
  plainUserId = requireRow(p, "plain").id as string;
});

afterAll(async () => {
  const orgs = await admin.client`
    SELECT org_id FROM registration_request
     WHERE email LIKE ${"%-" + String(suffix) + "@example.test"}
       AND org_id IS NOT NULL`;
  for (const row of orgs) {
    await admin.client`DELETE FROM module_config WHERE org_id = ${row["org_id"]}`;
    await admin.client`
      DELETE FROM user_organization_role WHERE org_id = ${row["org_id"]}`;
    // The organisation stays: audit_log is append-only and references it.
  }
  await admin.client.unsafe(
    `DELETE FROM registration_request WHERE email LIKE '%-${suffix}@example.test'`,
  );
  await admin.client`DELETE FROM platform_admin WHERE user_id = ${adminUserId}`;
  try {
    await admin.client.unsafe(
      `DELETE FROM "user" WHERE email LIKE '%-${suffix}@example.test'`,
    );
  } catch {
    /* approved users are retained by the audit trail */
  }
  await admin.client.end({ timeout: 5 });
});

describe("OP-318 - registration wrappers", () => {
  it("creates, lists with camelCase fields, and refuses a duplicate", async () => {
    const email = addr("create");
    const id = await createRegistrationRequest({
      email,
      fullName: "Wrapper Tester",
      company: "Wrapper Company",
      locale: "de",
    });
    expect(id).not.toBeNull();

    const pending = await listRegistrations("pending_verification");
    const row = pending.find((r) => r.email === email);
    expect(row).toBeDefined();
    expect(row?.fullName).toBe("Wrapper Tester");
    expect(row?.company).toBe("Wrapper Company");
    expect(row?.status).toBe("pending_verification");
    // [OP-326] The language the applicant used comes back out again. This is
    // the whole point of the column: `approve` and `resend` are pressed by a
    // reviewer, and this is where they learn whose language to write in.
    expect(row?.locale).toBe("de");

    expect(
      await createRegistrationRequest({
        email,
        fullName: "Wrapper Tester",
        company: "Wrapper Company",
        locale: "de",
      }),
    ).toBeNull();
  });

  it("returns null when approving something unverified", async () => {
    const id = await createRegistrationRequest({
      email: addr("unverified"),
      fullName: "Unverified Tester",
      company: "Unverified Company",
      locale: "de",
    });
    expect(await approveRegistration(id as string, adminUserId)).toBeNull();
  });

  it("returns the created ids when approving a verified request", async () => {
    const email = addr("approved");
    const id = await createRegistrationRequest({
      email,
      fullName: "Approved Tester",
      company: "Wrapper Approved Company",
      locale: "de",
    });
    await admin.client`
      UPDATE registration_request SET status = 'verified' WHERE id = ${id}`;

    const approved = await approveRegistration(id as string, adminUserId);
    expect(approved?.email).toBe(email);
    expect(approved?.fullName).toBe("Approved Tester");
    expect(approved?.userId).toMatch(/^[0-9a-f-]{36}$/);
    expect(approved?.orgId).toMatch(/^[0-9a-f-]{36}$/);
    // [OP-326] Returned with the account it just created, so the approval
    // mail needs no second query to find the recipient's language.
    expect(approved?.locale).toBe("de");
  });

  it("defaults the locale and refuses a malformed tag", async () => {
    // [OP-326 / OP-341] Two rules of migration 0495, each checked where it
    // actually lives -- in the database, not in a TypeScript guard that a
    // second caller could bypass.
    //
    // The default is the platform's (`en`), so a request created without a
    // language is answered in the language the page serves when it knows
    // nothing either. And the CHECK is on the SHAPE of a language tag, not on
    // a list of values: a value list would be one migration per language,
    // which is the opposite of being able to speak nearly any of them.
    const email = addr("shape");
    const direct = await admin.client`
      INSERT INTO registration_request (email, full_name, company)
      VALUES (${email}, 'Shape Tester', 'Shape Company') RETURNING locale`;
    expect(requireRow(direct, "shape").locale).toBe("en");

    await expect(
      admin.client`
        UPDATE registration_request SET locale = 'deutsch' WHERE email = ${email}`,
    ).rejects.toThrow();

    // A region variant is a well-formed tag and must pass. The platform ships
    // no `de-AT` catalogue -- resolving that is `negotiateLocale`'s job at the
    // point of use, not a reason for the database to refuse the row.
    await admin.client`
      UPDATE registration_request SET locale = 'de-AT' WHERE email = ${email}`;
    const after = await admin.client`
      SELECT locale FROM registration_request WHERE email = ${email}`;
    expect(requireRow(after, "shape").locale).toBe("de-AT");
  });

  it("returns null for an unknown verification token", async () => {
    expect(await verifyRegistration("f".repeat(64))).toBeNull();
  });

  it("reports false when rejecting an already decided request", async () => {
    const id = await createRegistrationRequest({
      email: addr("twice"),
      fullName: "Twice Tester",
      company: "Twice Company",
      locale: "de",
    });
    expect(await rejectRegistration(id as string, adminUserId, "no")).toBe(
      true,
    );
    expect(await rejectRegistration(id as string, adminUserId, "no")).toBe(
      false,
    );
  });

  it("refuses a decider who is not an active platform administrator", async () => {
    const id = await createRegistrationRequest({
      email: addr("refused"),
      fullName: "Refused Tester",
      company: "Refused Company",
      locale: "de",
    });
    await admin.client`
      UPDATE registration_request SET status = 'verified' WHERE id = ${id}`;
    await expect(
      approveRegistration(id as string, plainUserId),
    ).rejects.toThrow();
    await expect(
      rejectRegistration(id as string, randomUUID(), "no"),
    ).rejects.toThrow();
    const rows = await admin.client`
      SELECT status FROM registration_request WHERE id = ${id}`;
    expect(rows[0]?.["status"]).toBe("verified");
  });
});
