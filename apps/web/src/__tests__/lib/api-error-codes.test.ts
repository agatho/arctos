// [OP-497] Problem bodies carry stable machine codes the client translates.
import { describe, it, expect } from "vitest";
import {
  ErrorTypes,
  normaliseErrorResponse,
  problem,
  problemCode,
  problemResponse,
  sanitiseDbError,
} from "@/lib/api-errors";

describe("problemCode", () => {
  it("derives the code from an ARCTOS type URI", () => {
    expect(problemCode(ErrorTypes.NOT_FOUND, 404)).toBe("not_found");
    expect(problemCode(ErrorTypes.MODULE_DISABLED, 404)).toBe(
      "module_disabled",
    );
    expect(
      problemCode(
        "https://arctos.charliehund.de/errors/method-not-allowed",
        405,
      ),
    ).toBe("method_not_allowed");
  });

  it("falls back to the status for foreign types", () => {
    expect(problemCode("about:blank", 418)).toBe("http_418");
  });
});

describe("problem helpers", () => {
  it("add the code and keep type, title and status unchanged", async () => {
    const body = await problem.notFound({ requestId: "r1" }).json();
    expect(body).toMatchObject({
      type: ErrorTypes.NOT_FOUND,
      title: "Resource not found",
      status: 404,
      code: "not_found",
    });
    const v = await problem.validation({ requestId: "r1", errors: [] }).json();
    expect(v.code).toBe("validation");
  });

  it("carry a detail code with params", async () => {
    const body = await problem
      .validation({
        requestId: "r1",
        detailCode: "pagination_invalid",
        detailParams: { field: "limit" },
        errors: [{ path: "limit", message: "must be an integer" }],
      })
      .json();
    expect(body.detailCode).toBe("pagination_invalid");
    expect(body.detailParams).toEqual({ field: "limit" });
  });

  it("never replace an explicit code", async () => {
    const body = await problemResponse({
      type: ErrorTypes.CONFLICT,
      title: "Conflict",
      status: 409,
      requestId: "r1",
      code: "already_signed",
    }).json();
    expect(body.code).toBe("already_signed");
  });
});

describe("normaliseErrorResponse", () => {
  it("adds the code of the status to a legacy error body", async () => {
    const res = await normaliseErrorResponse(
      Response.json({ error: "Risk not found" }, { status: 404 }),
      { requestId: "r1" },
    );
    const body = await res.json();
    expect(body.code).toBe("not_found");
    expect(body.error).toBe("Risk not found");
  });

  it("keeps a code the route already sent", async () => {
    const res = await normaliseErrorResponse(
      Response.json(
        { error: "Already submitted", code: "SESSION_SUBMITTED" },
        { status: 409 },
      ),
      { requestId: "r1" },
    );
    expect((await res.json()).code).toBe("SESSION_SUBMITTED");
  });
});

describe("sanitiseDbError", () => {
  it("names the explanation by a stable code", () => {
    expect(sanitiseDbError({ code: "23505" }).detailCode).toBe("db_unique");
    const e = sanitiseDbError({
      code: "22P02",
      message: 'invalid input value for enum risk_status: "bogus"',
    });
    expect(e.detailCode).toBe("db_enum_value");
    expect(e.detailParams).toEqual({ type: "risk_status" });
    expect(sanitiseDbError({ code: "XX000" }).detailCode).toBe(
      "db_invalid_value",
    );
  });
});
