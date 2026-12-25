// [OP-537] The ciso and the process owner read the EAM portfolio, and only
// read it.
//
// Before OP-537 a ciso or process owner got 403 on /eam/applications, the
// capability map, the data flows and the tech radar, although applications
// are ISMS assets (ciso) and processes run on applications (process owner).
// The static matrix in eam-auditor-read-matrix.test.ts pins the role lists
// of every EAM handler; this test runs the handlers themselves with a role
// gate that behaves like requireRole (403 unless one of the session's roles
// is listed) and a database that answers every query with no rows.

import { describe, it, expect, beforeEach, vi } from "vitest";

let sessionRoles: string[] = [];

/** A query builder that accepts any chain and resolves to no rows. */
function emptyQuery(): unknown {
  const target = function () {};
  const proxy: unknown = new Proxy(target, {
    get(_t, prop) {
      if (prop === "then") {
        return (resolve: (v: unknown[]) => unknown) => resolve([]);
      }
      return proxy;
    },
    apply() {
      return proxy;
    },
  });
  return proxy;
}

const fakeDb = emptyQuery();

vi.mock("@grc/db", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, db: fakeDb };
});

vi.mock("@grc/auth", () => ({
  requireModule: vi.fn(async () => null),
}));

vi.mock("@/lib/api", () => ({
  withAuth: vi.fn(async (...allowed: string[]) => {
    if (allowed.length && !allowed.some((r) => sessionRoles.includes(r))) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }
    return {
      session: { user: { id: "u1" } },
      orgId: "00000000-0000-0000-0000-0000000000a1",
      userId: "00000000-0000-0000-0000-0000000000b1",
      roles: sessionRoles,
    };
  }),
  withAuditContext: vi.fn(
    async (_ctx: unknown, fn: (tx: unknown) => Promise<unknown>) => fn(fakeDb),
  ),
}));

type Handler = (req: Request) => Promise<Response>;

const READS: Array<[string, () => Promise<{ GET: Handler }>]> = [
  ["/eam/applications", () => import("@/app/api/v1/eam/applications/route")],
  ["/eam/elements", () => import("@/app/api/v1/eam/elements/route")],
  ["/eam/capabilities", () => import("@/app/api/v1/eam/capabilities/route")],
  ["/eam/data-flows", () => import("@/app/api/v1/eam/data-flows/route")],
  ["/eam/technologies", () => import("@/app/api/v1/eam/technologies/route")],
  [
    "/eam/technologies/radar",
    () => import("@/app/api/v1/eam/technologies/radar/route"),
  ],
];

const WRITES: Array<[string, () => Promise<{ POST: Handler }>]> = [
  ["/eam/elements", () => import("@/app/api/v1/eam/elements/route")],
  ["/eam/capabilities", () => import("@/app/api/v1/eam/capabilities/route")],
  ["/eam/data-flows", () => import("@/app/api/v1/eam/data-flows/route")],
  ["/eam/technologies", () => import("@/app/api/v1/eam/technologies/route")],
];

const req = (path: string, method = "GET") =>
  new Request(`http://localhost/api/v1${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: method === "GET" ? undefined : JSON.stringify({}),
  });

describe.each(["ciso", "process_owner"])("OP-537 EAM as %s", (role) => {
  beforeEach(() => {
    sessionRoles = [role];
  });

  it.each(READS)("GET %s answers 200", async (path, load) => {
    const { GET } = await load();
    const res = await GET(req(path));
    expect(res.status).toBe(200);
  });

  it.each(WRITES)("POST %s is refused with 403", async (path, load) => {
    const { POST } = await load();
    const res = await POST(req(path, "POST"));
    expect(res.status).toBe(403);
  });
});

describe("OP-537 EAM reads stay closed to roles outside the matrix", () => {
  it("a control owner still gets 403 on the application portfolio", async () => {
    sessionRoles = ["control_owner"];
    const { GET } = await import("@/app/api/v1/eam/applications/route");
    const res = await GET(req("/eam/applications"));
    expect(res.status).toBe(403);
  });
});
