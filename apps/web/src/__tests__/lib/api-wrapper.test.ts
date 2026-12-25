// Tests for withErrorHandler — the wrapper guards every route handler
// against the empty-500 regression that bit Wave-9. It maps Postgres
// SQLSTATE codes, Zod issues, PaginationError, and the Wave-23
// FindingFkMismatchError to RFC-7807 problem+json responses.
//
// Pre-Wave-26 there was zero unit coverage of this mapping table. A
// future refactor that "tidied up" the SQLSTATE set without realising
// it was load-bearing would silently regress 1700+ routes back into
// empty-500 territory. This file pins the contract.

import { describe, it, expect, vi, beforeEach } from "vitest";

// Mocks must be hoisted before the import of api-wrapper.
vi.mock("@/lib/logger", () => {
  const noop = vi.fn();
  return {
    log: {
      withContext: () => ({
        error: noop,
        warn: noop,
        info: noop,
      }),
      error: noop,
      warn: noop,
      info: noop,
    },
  };
});

// [ARCTOS-FULL-2026-08-31 · OP-110] This factory replaced `@/lib/api-errors`
// completely and did **not** export `normaliseErrorResponse`. Since WP12 the
// wrapper catches a failure of the normalisation and returns the original
// response — the test thus ran green but did not check the RFC 7807 output at
// all. A test that is green because of a rescue path measures the rescue path,
// not the contract.
//
// `importOriginal` fetches the real module; only what has to be
// deterministic is overridden.
//
// The hand-built `problem.validation` is therefore gone: it re-implemented the
// contract that this file exists to check.
vi.mock("@/lib/api-errors", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api-errors")>()),
  getRequestId: () => "test-req-id",
}));

vi.mock("@/lib/api", () => ({
  PaginationError: class PaginationError extends Error {
    constructor(
      public readonly field: string,
      public readonly value: string,
      public readonly reason: string,
    ) {
      super(`Invalid pagination: ${field}=${value} (${reason})`);
      this.name = "PaginationError";
    }
  },
}));

import { withErrorHandler } from "../../lib/api-wrapper";
import { PaginationError } from "../../lib/api";

const REQ_URL = "http://localhost/api/v1/test";
function req(): Request {
  return new Request(REQ_URL, { method: "POST" });
}

describe("withErrorHandler — happy path", () => {
  it("returns the handler's response unchanged on success", async () => {
    const wrapped = withErrorHandler(async () =>
      Response.json({ data: "ok" }, { status: 201 }),
    );
    const res = await wrapped(req(), undefined);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toEqual({ data: "ok" });
  });

  it("passes the route context (params etc.) through to the handler", async () => {
    const seen: unknown[] = [];
    const wrapped = withErrorHandler<{ params: Promise<{ id: string }> }>(
      async (_req, ctx) => {
        seen.push(ctx);
        const { id } = await ctx.params;
        return Response.json({ id });
      },
    );
    await wrapped(req(), { params: Promise.resolve({ id: "x1" }) });
    expect(seen).toHaveLength(1);
  });
});

describe("withErrorHandler — Postgres constraint errors → 422", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["23502", "not_null_violation"],
    ["23503", "foreign_key_violation"],
    ["23505", "unique_violation"],
    ["23514", "check_violation"],
    ["23P01", "exclusion_violation"],
  ])("maps SQLSTATE %s (%s) to 422", async (code) => {
    const wrapped = withErrorHandler(async () => {
      throw Object.assign(new Error("constraint"), {
        code,
        detail: "demo detail",
      });
    });
    const res = await wrapped(req(), undefined);
    expect(res.status).toBe(422);
  });

  // [OP-467] The shape drizzle-orm 0.45 actually throws: its own Error with
  // the failed SQL as message and the driver's PostgresError as `cause`.
  // The cases above only ever used a bare error with `code`, so every real
  // query error reached the caller as 500.
  it.each([
    ["23505", 422],
    ["22P02", 422],
  ])("maps a Drizzle-wrapped SQLSTATE %s to %i", async (code, status) => {
    const wrapped = withErrorHandler(async () => {
      throw new Error('Failed query: select "id" from "risk" where "id" = $1', {
        cause: Object.assign(new Error("driver message"), { code }),
      });
    });
    const res = await wrapped(req(), undefined);
    expect(res.status).toBe(status);
  });

  // ─────────────────────────────────────────────────────────────────────
  // [ARCTOS-FULL-2026-08-31 / Wave 4b-7 · OP-079]
  //
  // Until 2026-09-04 this read `expect(body.detail).toContain("demo
  // detail")` — the test GUARANTEED that the driver text appears in the
  // response. Thirty lines further down in the same file is the opposite rule
  // ("the error message MUST NOT appear in the response body"), and of all
  // things it applied only to the unknown error.
  //
  // The three following cases are VERBATIM what this repository's `postgres`
  // driver returned against the running database `grc_v4c` on 2026-09-04.
  // The expectation is reversed: the text must NOT go out, the affected
  // COLUMN may.
  // ─────────────────────────────────────────────────────────────────────

  it("23502: does NOT disclose the 'Failing row contains (…)' line", async () => {
    const wrapped = withErrorHandler(async () => {
      throw Object.assign(
        new Error(
          'null value in column "email" of relation "user" violates not-null constraint',
        ),
        {
          code: "23502",
          detail:
            "Failing row contains (313defd8-bcc4-4090-b823-f4b7fa43744a, null, null, null, null, de, t, null, 2026-09-04 21:34:35.526799+00, …, local, …).",
        },
      );
    });
    const res = await wrapped(req(), undefined);
    expect(res.status).toBe(422);
    const raw = await res.text();
    expect(raw).not.toContain("Failing row contains");
    expect(raw).not.toContain("313defd8-bcc4-4090-b823-f4b7fa43744a");
    expect(raw).not.toContain('relation "user"');
    // The column stays — it is the only actionable piece of information.
    const body = JSON.parse(raw) as {
      detail: string;
      errors: Array<{ path: string; message: string }>;
    };
    expect(body.errors[0]!.path).toBe("email");
    expect(body.detail).toBe("A required field was empty.");
  });

  it("23505: discloses neither the constraint name nor the other value", async () => {
    const wrapped = withErrorHandler(async () => {
      throw Object.assign(
        new Error(
          'duplicate key value violates unique constraint "user_email_unique"',
        ),
        {
          code: "23505",
          detail: "Key (email)=(ciso@arctos.dev) already exists.",
        },
      );
    });
    const res = await wrapped(req(), undefined);
    expect(res.status).toBe(422);
    const raw = await res.text();
    // `user_email_unique` is a GLOBAL uniqueness: the value may belong to a
    // FOREIGN organisation.
    expect(raw).not.toContain("ciso@arctos.dev");
    expect(raw).not.toContain("user_email_unique");
    const body = JSON.parse(raw) as {
      errors: Array<{ path: string; message: string }>;
    };
    expect(body.errors[0]!.path).toBe("email");
    expect(body.errors[0]!.message).toBe("must be unique");
  });

  it("23503: discloses neither the relation name nor the key value", async () => {
    const wrapped = withErrorHandler(async () => {
      throw Object.assign(
        new Error(
          'insert or update on table "work_item" violates foreign key constraint "work_item_org_id_organization_id_fk"',
        ),
        {
          code: "23503",
          detail:
            'Key (org_id)=(00000000-0000-0000-0000-000000000001) is not present in table "organization".',
        },
      );
    });
    const res = await wrapped(req(), undefined);
    const raw = await res.text();
    expect(raw).not.toContain("work_item");
    // `organization` as a word appears in the replacement text ("not visible
    // to this organization") — what is meant is the RELATION NAME from the driver message.
    expect(raw).not.toContain('in table "organization"');
    expect(raw).not.toContain("work_item_org_id_organization_id_fk");
    expect(raw).not.toContain("00000000-0000-0000-0000-000000000001");
    const body = JSON.parse(raw) as {
      errors: Array<{ path: string; message: string }>;
    };
    expect(body.errors[0]!.path).toBe("org_id");
  });
});

describe("withErrorHandler — Postgres invalid input → 422", () => {
  it.each([
    ["22P02", "invalid_text_representation"],
    ["22008", "datetime_field_overflow"],
    ["22023", "invalid_parameter_value"],
    ["22001", "string_data_right_truncation"],
  ])("maps SQLSTATE %s (%s) to 422", async (code) => {
    const wrapped = withErrorHandler(async () => {
      throw Object.assign(new Error("bad input"), { code });
    });
    const res = await wrapped(req(), undefined);
    expect(res.status).toBe(422);
  });

  // [Wave 4b-7 · OP-079] This branch, too, set `detail: e.message`. The
  // 22P02 text contains the SUBMITTED value; that does not always come from
  // the caller, but often from an intermediate value built on the server side.
  it("22P02: names the type, not the value", async () => {
    const wrapped = withErrorHandler(async () => {
      throw Object.assign(
        new Error('invalid input syntax for type uuid: "geheimes-praefix-42"'),
        { code: "22P02" },
      );
    });
    const res = await wrapped(req(), undefined);
    const raw = await res.text();
    expect(raw).not.toContain("geheimes-praefix-42");
    expect(raw).toContain("uuid");
  });

  it("22P02 (enum): names the enum type, not the value", async () => {
    const wrapped = withErrorHandler(async () => {
      throw Object.assign(
        new Error('invalid input value for enum risk_status: "bogus"'),
        { code: "22P02" },
      );
    });
    const res = await wrapped(req(), undefined);
    const raw = await res.text();
    expect(raw).not.toContain('"bogus"');
    expect(raw).toContain("risk_status");
  });
});

describe("withErrorHandler — connection timeouts → 503", () => {
  it.each([
    "CONNECT_TIMEOUT",
    "CONNECTION_ENDED",
    "CONNECTION_DESTROYED",
    "CONNECTION_CLOSED",
  ])("maps %s to 503 with retry-after header", async (code) => {
    const wrapped = withErrorHandler(async () => {
      throw Object.assign(new Error("db unreachable"), { code });
    });
    const res = await wrapped(req(), undefined);
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("5");
    expect(res.headers.get("content-type")).toContain("problem+json");
  });
});

describe("withErrorHandler — PaginationError → 422", () => {
  it("maps PaginationError to a validation problem+json", async () => {
    const wrapped = withErrorHandler(async () => {
      throw new PaginationError("limit", "abc", "must be a positive integer");
    });
    const res = await wrapped(req(), undefined);
    expect(res.status).toBe(422);
    const body = (await res.json()) as {
      detail: string;
      errors: Array<{ path: string }>;
    };
    expect(body.detail).toMatch(/limit/);
    expect(body.errors[0].path).toBe("limit");
  });
});

describe("withErrorHandler — ZodError-shaped → 422", () => {
  it("detects {issues: [...]} and emits a 422 with path-level errors", async () => {
    const fakeZodError = Object.assign(new Error("invalid"), {
      issues: [
        { path: ["body", "email"], message: "Invalid email" },
        { path: ["body", "age"], message: "Expected number" },
      ],
    });
    const wrapped = withErrorHandler(async () => {
      throw fakeZodError;
    });
    const res = await wrapped(req(), undefined);
    expect(res.status).toBe(422);
    const body = (await res.json()) as {
      errors: Array<{ path: string; message: string }>;
    };
    expect(body.errors).toHaveLength(2);
    expect(body.errors[0]).toMatchObject({
      path: "body.email",
      message: "Invalid email",
    });
  });
});

describe("withErrorHandler — FindingFkMismatchError → 500 with diagnostic body", () => {
  it("emits a structured 500 with the mismatches array", async () => {
    const mismatches = [
      {
        field: "controlId",
        expected: "uuid-x",
        actual: null,
      },
    ];
    const fkErr = Object.assign(new Error("FK mismatch"), {
      name: "FindingFkMismatchError",
      mismatches,
    });
    const wrapped = withErrorHandler(async () => {
      throw fkErr;
    });
    const res = await wrapped(req(), undefined);
    expect(res.status).toBe(500);
    const body = (await res.json()) as {
      type: string;
      mismatches: unknown[];
    };
    expect(body.type).toMatch(/fk-persistence-mismatch/);
    expect(body.mismatches).toEqual(mismatches);
  });
});

describe("withErrorHandler — unknown error → 500 without leaking detail", () => {
  it("returns a generic 500 problem+json with only requestId for correlation", async () => {
    const wrapped = withErrorHandler(async () => {
      throw new Error("super secret schema name: customer_pii_v2");
    });
    const res = await wrapped(req(), undefined);
    expect(res.status).toBe(500);
    const body = (await res.json()) as Record<string, unknown>;
    // Critical: the error message MUST NOT appear in the response body.
    // CodeQL js/stack-trace-exposure would flag the previous shape.
    expect(JSON.stringify(body)).not.toContain("customer_pii_v2");
    expect(body.requestId).toBe("test-req-id");
    expect(body.title).toBe("Internal server error");
  });

  it("sets x-request-id header on every error response", async () => {
    const wrapped = withErrorHandler(async () => {
      throw new Error("boom");
    });
    const res = await wrapped(req(), undefined);
    expect(res.headers.get("x-request-id")).toBe("test-req-id");
  });
});

describe("withErrorHandler — observability", () => {
  it("uses a custom routeLabel when provided (for log aggregation)", async () => {
    const wrapped = withErrorHandler(async () => {
      throw new Error("x");
    }, "POST /custom/label");
    const res = await wrapped(req(), undefined);
    // Can't easily assert on log() in this mock setup, but verifying no
    // crash + correct status is enough to pin the public behaviour.
    expect(res.status).toBe(500);
  });
});

// ─────────────────────────────────────────────────────────────────
// [ARCTOS-FULL-2026-08-31 · OP-110] The output that this file had not
// checked up to this point.
//
// Until WP12, `withErrorHandler` wrapped **the success path as well** in
// `normaliseErrorResponse` — and because this file's mock factory did not
// export the function, the call ran against `undefined`, threw, and a 201
// became a 500. The repair had two parts: the question "is this an error at
// all?" is now decided **before** the call, and a failure of the
// normalisation returns the original response instead of
// escalating.
//
// Exactly this second half then kept the test green without it checking the
// normalisation. Since the factory spreads the real module, it does check
// it — and these four cases pin the contract, so that a future
// incomplete mock is caught again.
// ─────────────────────────────────────────────────────────────────

describe("withErrorHandler — normalising the handler's response", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rewrites a legacy error response to RFC 7807 and keeps every field", async () => {
    const wrapped = withErrorHandler(async () =>
      Response.json(
        { error: "Not found", hint: "check the id" },
        { status: 404 },
      ),
    );
    const res = await wrapped(req(), undefined);

    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("problem+json");
    const body = await res.json();
    expect(body.title).toBeTypeOf("string");
    expect(body.type).toBeTypeOf("string");
    expect(body.status).toBe(404);
    // `error` becomes `detail` — and at the same time stays as an extension
    // field, because a client that reads `json.error` today should keep working.
    expect(body.detail).toBe("Not found");
    expect(body.error).toBe("Not found");
    expect(body.hint).toBe("check the id");
    expect(body.requestId).toBe("test-req-id");
  });

  it("leaves a success response untouched — even with an `error` field", async () => {
    const wrapped = withErrorHandler(async () =>
      Response.json({ data: [1, 2], error: null }, { status: 200 }),
    );
    const res = await wrapped(req(), undefined);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).not.toContain("problem+json");
    expect(await res.json()).toEqual({ data: [1, 2], error: null });
  });

  it("does not wrap an already problem-shaped response twice", async () => {
    const original = {
      type: "https://arctos.charliehund.de/errors/validation",
      title: "Validation failed",
      status: 422,
      detail: "nope",
    };
    const wrapped = withErrorHandler(
      async () =>
        new Response(JSON.stringify(original), {
          status: 422,
          headers: {
            "content-type": "application/problem+json; charset=utf-8",
          },
        }),
    );
    const res = await wrapped(req(), undefined);
    expect(await res.json()).toEqual(original);
  });

  it("does not read the body of a non-JSON response — a download stays a download", async () => {
    const wrapped = withErrorHandler(
      async () =>
        new Response("id;name\n1;a\n", {
          status: 502,
          headers: { "content-type": "text/csv; charset=utf-8" },
        }),
    );
    const res = await wrapped(req(), undefined);
    expect(res.status).toBe(502);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(await res.text()).toBe("id;name\n1;a\n");
  });
});
