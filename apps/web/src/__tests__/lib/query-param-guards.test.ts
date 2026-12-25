// [ARCTOS-FULL-2026-08-31 / Wave 4b-7 · OP-116 / S04-09]
//
// The register lists OP-116 as "error handling in handlers … 23 of 276".
// The source (`WP5.md` §4, `FINDINGS_REGISTER.md` S04-09) says something
// more precise: **276 GET handlers read query parameters without a dedicated
// Zod schema**. Re-measured on 2026-09-04 across all 1,372 route files:
// 284 reading handlers, 29 of them via a schema — 10 %.
//
// The number is not the point. The point is the two flows in which an
// unchecked parameter runs all the way into the driver:
//
//   * 12 places in 8 files passed it as a comparison value to a
//     `uuid` column: `invalid input syntax for type uuid` (SQLSTATE 22P02).
//   * 12 places in 6 files put it into `new Date(…)` and used
//     the result as a comparison bound. That is the worse case:
//     `new Date("garbage")` does not throw, it yields `Invalid Date`, and the
//     driver then throws a **`RangeError` without SQLSTATE**. Without a code,
//     neither the 22-class nor the 23-class mapping in the wrapper applies — the
//     call ends as a 500. Measured on 2026-09-04:
//
//         sql`… where created_at >= ${new Date("garbage")}`
//         → RangeError: Invalid time value   (no `code`)

import { describe, it, expect } from "vitest";
import {
  isUuidParam,
  invalidUuidParam,
  toDateParam,
  invalidDateParam,
} from "../../lib/query-schema";

const req = () =>
  new Request("http://localhost/api/v1/events?from=garbage", {
    headers: { "x-request-id": "q-req-id" },
  });

describe("isUuidParam", () => {
  it.each([
    "00000000-0000-0000-0000-000000000000",
    "313DEFD8-BCC4-4090-B823-F4B7FA43744A",
  ])("accepts %s", (v) => expect(isUuidParam(v)).toBe(true));

  it.each([
    "not-a-uuid",
    "",
    "0oa1b2c3d4EXTERNAL",
    // The form a SCIM provisioner sends when it passes through its own
    // identifier.
    "313defd8-bcc4-4090-b823-f4b7fa43744",
    "313defd8bcc44090b823f4b7fa43744a",
  ])("rejects %s", (v) => expect(isUuidParam(v)).toBe(false));
});

describe("toDateParam", () => {
  it("reads an ISO value", () => {
    expect(toDateParam("2026-09-04")?.getUTCFullYear()).toBe(2026);
    expect(toDateParam("2026-09-04T12:00:00Z")?.getUTCHours()).toBe(12);
  });

  it("returns null instead of an `Invalid Date` — that is the whole point", () => {
    expect(toDateParam("garbage")).toBeNull();
    expect(toDateParam("2026-13-45")).toBeNull();
    expect(toDateParam("")).toBeNull();
  });
});

describe("the 422 responses name the parameter", () => {
  it("invalidUuidParam names it in errors[0].path", async () => {
    const res = invalidUuidParam(req(), "processId");
    expect(res.status).toBe(422);
    expect(res.headers.get("content-type")).toContain("problem+json");
    const body = (await res.json()) as {
      detail: string;
      errors: Array<{ path: string }>;
    };
    // Exactly the information that a 22P02 bubbled up from the driver can NOT
    // provide: Postgres does not know which parameter was meant.
    expect(body.errors[0]!.path).toBe("processId");
    expect(body.detail).toContain("processId");
  });

  it("invalidDateParam likewise", async () => {
    const res = invalidDateParam(req(), "created_from");
    expect(res.status).toBe(422);
    const body = (await res.json()) as { errors: Array<{ path: string }> };
    expect(body.errors[0]!.path).toBe("created_from");
  });
});
