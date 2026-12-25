import { describe, expect, it } from "vitest";
import {
  checkConnectorReachability,
  classifyReachability,
} from "../src/lib/connector-reachability";
import { SsrfBlockedError } from "../src/lib/url-safety-server";

const answer = (status: number) =>
  (async () => new Response(null, { status })) as never;

describe("OP-417 connector reachability", () => {
  it("counts an endpoint asking for authentication as reachable", () => {
    expect(classifyReachability(200, 120)).toBe("healthy");
    expect(classifyReachability(401, 120)).toBe("healthy");
    expect(classifyReachability(403, 120)).toBe("healthy");
    expect(classifyReachability(404, 120)).toBe("degraded");
    expect(classifyReachability(200, 5000)).toBe("degraded");
    expect(classifyReachability(503, 120)).toBe("unhealthy");
    expect(classifyReachability(null, 120)).toBe("unhealthy");
  });

  it("falls back to GET when HEAD is not allowed", async () => {
    const methods: string[] = [];
    const fake = (async (_url: string, opts: { method?: string }) => {
      methods.push(opts.method ?? "GET");
      return new Response(null, { status: opts.method === "HEAD" ? 405 : 200 });
    }) as never;
    const r = await checkConnectorReachability(
      "https://api.example.test",
      fake,
    );
    expect(methods).toEqual(["HEAD", "GET"]);
    expect(r).toMatchObject({
      status: "healthy",
      httpStatus: 200,
      error: null,
    });
  });

  it("reports a refused or failed request as unhealthy with the reason", async () => {
    const refused = (async () => {
      throw new SsrfBlockedError("private address 10.0.0.5");
    }) as never;
    const r = await checkConnectorReachability(
      "https://intranet.example.test",
      refused,
    );
    expect(r.status).toBe("unhealthy");
    expect(r.error).toContain("refused");
    expect(
      (await checkConnectorReachability("https://x.test", answer(502))).error,
    ).toBe("HTTP 502");
  });
});
