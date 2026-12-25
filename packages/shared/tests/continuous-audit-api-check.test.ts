import { describe, expect, it } from "vitest";
import { validateApiCheckRule } from "../src/continuous-audit-builtins";
import { runApiCheck } from "../src/lib/continuous-audit-api-check";
import { SsrfBlockedError } from "../src/lib/url-safety-server";

const URL_OK = "https://status.example.com/health";

const answer = (status: number, body = "") =>
  (async () => new Response(body === "" ? null : body, { status })) as never;

describe("OP-426 api_check rule definition", () => {
  it("accepts a public https URL with a valid condition", () => {
    expect(validateApiCheckRule({ url: URL_OK }, {})).toBeNull();
    expect(
      validateApiCheckRule(
        { url: URL_OK, method: "HEAD" },
        { expected_status: [200, 204], max_response_ms: 2000 },
      ),
    ).toBeNull();
  });

  it("refuses plain http, private and link-local targets", () => {
    expect(
      validateApiCheckRule({ url: "http://status.example.com" }, {}),
    ).toMatch(/url/);
    expect(validateApiCheckRule({ url: "https://10.0.0.5/x" }, {})).toMatch(
      /url/,
    );
    expect(
      validateApiCheckRule({ url: "https://169.254.169.254/" }, {}),
    ).toMatch(/url/);
    expect(validateApiCheckRule({}, {})).toMatch(/url/);
  });

  it("refuses stored headers, so a rule cannot hold a credential", () => {
    expect(
      validateApiCheckRule(
        { url: URL_OK, headers: { Authorization: "x" } },
        {},
      ),
    ).toMatch(/credentials/);
  });

  it("refuses malformed conditions", () => {
    expect(validateApiCheckRule({ url: URL_OK, method: "POST" }, {})).toMatch(
      /method/,
    );
    expect(
      validateApiCheckRule({ url: URL_OK }, { expected_status: [] }),
    ).toMatch(/expected_status/);
    expect(
      validateApiCheckRule({ url: URL_OK }, { expected_status: [99] }),
    ).toMatch(/expected_status/);
    expect(
      validateApiCheckRule({ url: URL_OK }, { max_response_ms: 0 }),
    ).toMatch(/max_response_ms/);
    expect(
      validateApiCheckRule(
        { url: URL_OK, method: "HEAD" },
        { body_contains: "ok" },
      ),
    ).toMatch(/GET/);
  });
});

describe("OP-426 runApiCheck", () => {
  it("passes on a 2xx answer when no status is configured", async () => {
    const r = await runApiCheck({ url: URL_OK }, {}, answer(204));
    expect(r.violations).toEqual([]);
    expect(r.httpStatus).toBe(204);
  });

  it("reports an unexpected status", async () => {
    const r = await runApiCheck({ url: URL_OK }, {}, answer(503));
    expect(r.violations).toEqual(["status 503, expected 2xx"]);
    const r2 = await runApiCheck(
      { url: URL_OK },
      { expected_status: [401] },
      answer(200),
    );
    expect(r2.violations).toEqual(["status 200, expected 401"]);
  });

  it("checks the body for the configured text", async () => {
    const pass = await runApiCheck(
      { url: URL_OK },
      { body_contains: '"status":"ok"' },
      answer(200, '{"status":"ok"}'),
    );
    expect(pass.violations).toEqual([]);
    const fail = await runApiCheck(
      { url: URL_OK },
      { body_contains: '"status":"ok"' },
      answer(200, '{"status":"degraded"}'),
    );
    expect(fail.violations).toEqual(['body does not contain ""status":"ok""']);
  });

  it("reports a slow answer", async () => {
    const slow = (async () => {
      await new Promise((r) => setTimeout(r, 30));
      return new Response("", { status: 200 });
    }) as never;
    const r = await runApiCheck({ url: URL_OK }, { max_response_ms: 5 }, slow);
    expect(r.violations[0]).toMatch(/limit 5 ms/);
  });

  it("records an endpoint that does not answer as a violation", async () => {
    const down = (async () => {
      throw new Error("connect ECONNREFUSED");
    }) as never;
    const r = await runApiCheck({ url: URL_OK }, {}, down);
    expect(r.httpStatus).toBeNull();
    expect(r.violations).toEqual(["no answer: connect ECONNREFUSED"]);
  });

  it("throws on a target the SSRF guard refuses, so the runner records an error", async () => {
    const blocked = (async () => {
      throw new SsrfBlockedError("resolves to a private address");
    }) as never;
    await expect(
      runApiCheck({ url: URL_OK }, {}, blocked),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
  });

  it("throws on an invalid definition without making a request", async () => {
    let called = false;
    const spy = (async () => {
      called = true;
      return new Response("");
    }) as never;
    await expect(
      runApiCheck({ url: "http://x.example" }, {}, spy),
    ).rejects.toThrow(/url/);
    expect(called).toBe(false);
  });
});
