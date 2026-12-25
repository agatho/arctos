// [OP-112] DNS rebinding: the proof that no second name resolution takes
// place between the check and the connection any more.
//
// Wave 5c measured the approach and deliberately did NOT deploy it, because
// `undici` was only in the tree as a devDependency of `jsdom`. Since Wave 6a
// it is in the `dependencies` of `@grc/shared`, and this file records what
// the dispatcher achieves — with real sockets, not with a mock.
//
// The attack the suite reproduces: a resolver that returns a checked public
// address the FIRST time and swings over to the actual target the SECOND
// time. Exactly in between lies the TOCTOU window that a pre-check alone can
// never close.

import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  afterEach,
  vi,
} from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createRequire } from "node:module";

const lookupMock = vi.hoisted(() => vi.fn());
vi.mock("node:dns/promises", () => ({ lookup: lookupMock }));

// Static import: vitest hoists `vi.mock` above over the imports, and
// `scripts/audit-dead-exports.mjs` only counts static `import {…} from`
// forms in its import index.
import {
  safeFetch,
  createPinnedDispatcher,
  fetchPinned,
  fetchResolvedHost,
  checkResolvedHostIsPublic,
  type ResolvedHostCheckResult,
} from "../src/lib/url-safety-server";

const HOSTNAME = "rebind.op112.test";

// ── The system resolver that `net.connect` uses ────────────────────────
// `node:dns/promises` (mocked above) is the path of the PRE-CHECK.
// `node:dns` is the path `fetch`/undici takes when connecting.
// Only when both are observed separately does the window become visible.
const nodeRequire = createRequire(import.meta.url);
const dnsModule = nodeRequire("node:dns") as {
  lookup: (...args: unknown[]) => void;
};
const realSystemLookup = dnsModule.lookup;

let systemLookupCalls = 0;
let systemLookupAnswer = "127.0.0.1";

function installAttackerResolver(): void {
  systemLookupCalls = 0;
  dnsModule.lookup = function patched(...args: unknown[]): void {
    const [hostname, second, third] = args;
    if (hostname !== HOSTNAME) {
      realSystemLookup.apply(dnsModule, args);
      return;
    }
    const options = typeof second === "function" ? {} : second;
    const callback = (typeof second === "function" ? second : third) as (
      err: Error | null,
      address: unknown,
      family?: number,
    ) => void;
    systemLookupCalls++;
    const wantsAll =
      typeof options === "object" &&
      options !== null &&
      (options as { all?: boolean }).all === true;
    const entry = { address: systemLookupAnswer, family: 4 };
    process.nextTick(() =>
      wantsAll
        ? callback(null, [entry])
        : callback(null, entry.address, entry.family),
    );
  };
}

function restoreSystemResolver(): void {
  dnsModule.lookup = realSystemLookup;
}

// ── Two servers on the SAME port, different loopback addresses ─────────
// That way the two cases differ in nothing except the address the
// connection chooses.
interface Server {
  server: http.Server;
  hits: number;
}

function listen(address: string, port: number): Promise<Server> {
  const state: Server = {
    server: http.createServer((req, res) => {
      state.hits++;
      res.writeHead(200, { "content-type": "text/plain" });
      res.end(`server=${address} host=${String(req.headers.host)}`);
    }),
    hits: 0,
  };
  return new Promise((resolve, reject) => {
    state.server.once("error", reject);
    state.server.listen(port, address, () => resolve(state));
  });
}

let validated: Server; // 127.0.0.1 — the address the check saw
let rebindTarget: Server; // 127.0.0.2 — where the attacker redirects to
let port = 0;

beforeAll(async () => {
  validated = await listen("127.0.0.1", 0);
  port = (validated.server.address() as AddressInfo).port;
  // If something fails here, that is a failure and not a skip: a gate
  // that switches itself off is no gate.
  rebindTarget = await listen("127.0.0.2", port);
});

afterAll(async () => {
  restoreSystemResolver();
  await new Promise((r) => validated.server.close(r));
  await new Promise((r) => rebindTarget.server.close(r));
});

afterEach(() => {
  restoreSystemResolver();
  lookupMock.mockReset();
  validated.hits = 0;
  rebindTarget.hits = 0;
  delete process.env.WEBHOOK_ALLOW_HTTP;
  delete process.env.WEBHOOK_ALLOW_PRIVATE_HOSTS;
});

describe("[OP-112] createPinnedDispatcher — the mechanism, on real sockets", () => {
  it("without a pin the attacker's resolver wins", async () => {
    installAttackerResolver();
    systemLookupAnswer = "127.0.0.2";

    const res = await fetch(`http://${HOSTNAME}:${port}/`);
    const body = await res.text();

    expect(body).toContain("server=127.0.0.2");
    expect(rebindTarget.hits).toBe(1);
    expect(validated.hits).toBe(0);
    expect(systemLookupCalls).toBeGreaterThan(0);
  });

  it("with a pin the checked address decides, not the resolver", async () => {
    installAttackerResolver();
    systemLookupAnswer = "127.0.0.2";

    const res = await fetchPinned(`http://${HOSTNAME}:${port}/`, [
      { address: "127.0.0.1", family: 4 },
    ]);
    const body = await res.text();

    expect(body).toContain("server=127.0.0.1");
    expect(validated.hits).toBe(1);
    expect(rebindTarget.hits).toBe(0);
    // The decisive proof: the system resolver was not consulted at all
    // any more.
    expect(systemLookupCalls).toBe(0);
  });

  it("keeps the Host header (and thus TLS SNI) on the hostname", async () => {
    installAttackerResolver();
    systemLookupAnswer = "127.0.0.2";

    const res = await fetchPinned(`http://${HOSTNAME}:${port}/`, [
      { address: "127.0.0.1", family: 4 },
    ]);
    expect(await res.text()).toContain(`host=${HOSTNAME}:${port}`);
  });

  it("refuses a pin without an address instead of silently fetching unpinned", () => {
    expect(() => createPinnedDispatcher([])).toThrow(/no address to pin/);
  });
});

describe("[OP-112] safeFetch pins the product path", () => {
  it("fetches against the checked addresses and does not query the resolver again", async () => {
    process.env.WEBHOOK_ALLOW_HTTP = "1";
    // The attacker gives the PRE-CHECK a public address (otherwise the
    // check rejects, and there would be nothing to pin) …
    lookupMock.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    // … and swings over to the rebind target for the connection.
    installAttackerResolver();
    systemLookupAnswer = "127.0.0.2";

    // Whether the call to 93.184.216.34 succeeds or runs into the timeout
    // does not matter here and depends on the environment. The proof is
    // the two counters below.
    await safeFetch(`http://${HOSTNAME}:${port}/`, {
      timeoutMs: 1500,
    }).catch(() => undefined);

    // The rebind target was never reached …
    expect(rebindTarget.hits).toBe(0);
    expect(validated.hits).toBe(0);
    // … and the system resolver never consulted: the pin decided.
    expect(systemLookupCalls).toBe(0);
  }, 180_000);

  it("checkResolvedHostIsPublic returns the checked addresses", async () => {
    lookupMock.mockResolvedValue([
      { address: "93.184.216.34", family: 4 },
      { address: "93.184.216.35", family: 4 },
    ]);
    // The annotation is part of the assertion: the public contract of
    // `checkResolvedHostIsPublic` is `ResolvedHostCheckResult`, and its
    // `ok` branch MUST carry `addresses` — otherwise no caller can pin.
    const result: ResolvedHostCheckResult =
      await checkResolvedHostIsPublic("feed.example.com");
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unexpectedly rejected");
    expect(result.addresses).toEqual([
      { address: "93.184.216.34", family: 4 },
      { address: "93.184.216.35", family: 4 },
    ]);
  });

  it("escape hatch WEBHOOK_ALLOW_PRIVATE_HOSTS=1: no addresses, hence no pin", async () => {
    process.env.WEBHOOK_ALLOW_PRIVATE_HOSTS = "1";
    const result = await checkResolvedHostIsPublic("intranet.example.com");
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unexpectedly rejected");
    expect(result.addresses).toEqual([]);
    expect(lookupMock).not.toHaveBeenCalled();
  });
});

describe("[OP-112] fetchResolvedHost — the path for callers with their own fetch loop", () => {
  it("pins as soon as checked addresses are available", async () => {
    installAttackerResolver();
    systemLookupAnswer = "127.0.0.2";

    const res = await fetchResolvedHost(`http://${HOSTNAME}:${port}/`, {
      addresses: [{ address: "127.0.0.1", family: 4 }],
    });

    expect(await res.text()).toContain("server=127.0.0.1");
    expect(rebindTarget.hits).toBe(0);
    expect(systemLookupCalls).toBe(0);
  });

  it("falls back to unpinned fetch for an empty list — and ONLY there", async () => {
    // Empty means: WEBHOOK_ALLOW_PRIVATE_HOSTS=1 switched the check off,
    // nothing was resolved at all. A pin to nothing would be an error,
    // not protection.
    installAttackerResolver();
    systemLookupAnswer = "127.0.0.2";

    const res = await fetchResolvedHost(`http://${HOSTNAME}:${port}/`, {
      addresses: [],
    });
    // The proof is WHERE the connection went: to the rebind target, i.e.
    // unpinned. The resolver counter is NOT usable as proof here — Node's
    // global agent keeps the connection from the first test open and
    // therefore does not resolve at all any more. Measured: 0 calls with
    // successful delivery to 127.0.0.2.
    expect(await res.text()).toContain("server=127.0.0.2");
    expect(rebindTarget.hits).toBe(1);
    expect(validated.hits).toBe(0);
  });
});
