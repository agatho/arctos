// [ARCTOS-FULL-2026-08-31 / Wave 4b-7 · OP-079 / OP-084]
//
// `withScimErrorHandler` is the SCIM version of `withErrorHandler`. It
// exists because the four routes under `app/api/v1/scim/v2/**` were the only
// unwrapped ones with a real database path, but `withErrorHandler` normalises
// to `application/problem+json` — and a SCIM provisioner expects
// `application/scim+json` per RFC 7644 §3.12.
//
// Measured on 2026-09-04: five of the nine SCIM handlers had no `try` at all
// (a 500 with an EMPTY body), the three with `try` returned `err.message`
// verbatim.

import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/logger", () => {
  const noop = vi.fn();
  return {
    log: {
      withContext: () => ({ error: noop, warn: noop, info: noop }),
      error: noop,
      warn: noop,
      info: noop,
    },
  };
});

import {
  withScimErrorHandler,
  scimError,
  SCIM_CONTENT_TYPE,
} from "../../lib/api-scim";
import { sanitiseDbError } from "../../lib/api-errors";

const req = () =>
  new Request("http://localhost/api/v1/scim/v2/Users/not-a-uuid", {
    headers: { "x-request-id": "scim-req-id" },
  });

describe("scimError", () => {
  it("builds an RFC 7644 error object in application/scim+json", async () => {
    const res = scimError("nope", 404);
    expect(res.headers.get("Content-Type")).toBe(SCIM_CONTENT_TYPE);
    const body = (await res.json()) as { schemas: string[]; status: string };
    expect(body.schemas).toEqual([
      "urn:ietf:params:scim:api:messages:2.0:Error",
    ]);
    // SCIM requires `status` as a STRING, not as a number.
    expect(body.status).toBe("404");
  });
});

describe("withScimErrorHandler", () => {
  it("turns an unhandled throw into a SCIM response instead of an empty 500", async () => {
    const wrapped = withScimErrorHandler(async () => {
      throw new Error("boom");
    }, "GET /scim/v2/Users");
    const res = await wrapped(req());
    expect(res.status).toBe(500);
    expect(res.headers.get("Content-Type")).toBe(SCIM_CONTENT_TYPE);
    const body = (await res.json()) as { detail: string; schemas: string[] };
    expect(body.schemas[0]).toContain("scim:api:messages:2.0:Error");
    // The requestId is the bridge to the log — the message text is not.
    expect(body.detail).toContain("scim-req-id");
    expect(body.detail).not.toContain("boom");
  });

  it("the UUID that is not one: 400 instead of 500 — and without the submitted value", async () => {
    // Verbatim what the `postgres` driver returned against `grc_v4c` on
    // 2026-09-04 when a provisioner sends its own identifier.
    const wrapped = withScimErrorHandler(async () => {
      throw Object.assign(
        new Error('invalid input syntax for type uuid: "0oa1b2c3d4EXTERNAL"'),
        { code: "22P02" },
      );
    }, "GET /scim/v2/Users/[id]");
    const res = await wrapped(req());
    expect(res.status).toBe(400);
    const raw = await res.text();
    expect(raw).not.toContain("0oa1b2c3d4EXTERNAL");
    expect(JSON.parse(raw).scimType).toBe("invalidValue");
  });

  it("does not disclose the constraint name of a uniqueness violation", async () => {
    const wrapped = withScimErrorHandler(async () => {
      throw Object.assign(
        new Error(
          'duplicate key value violates unique constraint "user_email_unique"',
        ),
        {
          code: "23505",
          detail: "Key (email)=(ciso@arctos.dev) already exists.",
        },
      );
    }, "POST /scim/v2/Users");
    const res = await wrapped(req());
    const raw = await res.text();
    expect(raw).not.toContain("ciso@arctos.dev");
    expect(raw).not.toContain("user_email_unique");
  });

  it("connection loss → 503, not 500", async () => {
    const wrapped = withScimErrorHandler(async () => {
      throw Object.assign(new Error("gone"), { code: "CONNECTION_ENDED" });
    }, "GET /scim/v2/Users");
    expect((await wrapped(req())).status).toBe(503);
  });

  it("passes a successful response through unchanged", async () => {
    const ok = new Response("{}", { status: 200 });
    const wrapped = withScimErrorHandler(async () => ok, "GET /x");
    expect(await wrapped(req())).toBe(ok);
  });
});

describe("sanitiseDbError — the column stays, the value does not go along", () => {
  it("23505 with a multi-column key names both columns", () => {
    const out = sanitiseDbError({
      code: "23505",
      message: 'duplicate key value violates unique constraint "inv_uq"',
      detail:
        "Key (org_id, email)=(abc-def, mueller@kunde.example) already exists.",
    });
    expect(out.errors.map((e) => e.path)).toEqual(["org_id", "email"]);
    expect(JSON.stringify(out)).not.toContain("mueller@kunde.example");
  });

  it("an unknown SQLSTATE yields a stable, uninformative statement", () => {
    const out = sanitiseDbError({
      code: "42P01",
      message: 'relation "user_group" does not exist',
    });
    expect(JSON.stringify(out)).not.toContain("user_group");
  });
});
