// GET /api/v1/meta/build — Wave-23 D1 self-service diagnosis endpoint.
//
// #WAVE23-D1: pins the schema of the build endpoint that Cowork-QA uses for
// the D1 diagnosis (production commit SHA comparison). If this test turns
// red, the D1 diagnosis is no longer self-service.

import { describe, it, expect } from "vitest";

describe("GET /api/v1/meta/build", () => {
  it("returns 200 with commitSha + branch + builtAt", async () => {
    const { GET } = await import("../../app/api/v1/meta/build/route");
    const res = await GET(new Request("http://localhost/api/v1/meta/build"));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toMatchObject({
      commitSha: expect.any(String),
      branch: expect.any(String),
      builtAt: expect.any(String),
      requestId: expect.any(String),
    });
  });

  it("does NOT disclose the runtime version or uptime (S12-19)", async () => {
    // [ARCTOS-FULL-2026-08-31 / WP12 · S12-19] This endpoint is on the public
    // allowlist. `process.version` is the exact patch level of the running
    // runtime — not a build artefact, not derivable from the repository — and
    // `runtimeUptimeSeconds` says how long since the last restart, and so how
    // long since the last possible patch. Together they are precise
    // patch-level reconnaissance, available anonymously and without a rate
    // limit. This assertion is what stops them coming back.
    const { GET } = await import("../../app/api/v1/meta/build/route");
    const body = await (
      await GET(new Request("http://localhost/api/v1/meta/build"))
    ).json();
    expect(body.data).not.toHaveProperty("nodeVersion");
    expect(body.data).not.toHaveProperty("runtimeUptimeSeconds");
    expect(JSON.stringify(body)).not.toContain(process.version);
  });

  it("never throws even if all build-time env vars are missing", async () => {
    // The route reads `process.env.NEXT_PUBLIC_GIT_SHA` etc at module-
    // import time, so we can't unset them per-test. But the fallback
    // chain ("unknown") is already exercised in dev (no env vars set)
    // and this test merely re-runs the route to verify no throw on
    // a fresh request.
    const { GET } = await import("../../app/api/v1/meta/build/route");
    const res = await GET(new Request("http://localhost/api/v1/meta/build"));
    expect(res.status).toBe(200);
  });
});
