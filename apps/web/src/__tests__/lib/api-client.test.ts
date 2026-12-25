// api-client.test.ts — [ARCTOS-FULL-2026-08-31 · OP-050]
//
// The helper's promise is not "it fetches data" but "it cannot turn an error
// into an empty list". That is exactly what is pinned down here.

import { describe, it, expect, vi, afterEach } from "vitest";
import {
  fetchJson,
  fetchAllPages,
  ApiRequestError,
  PageBudgetExceededError,
} from "@/lib/api-client";
import { MAX_PAGE_SIZE } from "@/lib/pagination-contract";

function response(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchJson", () => {
  it("throws on 422 instead of returning undefined — the core of OP-050", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        response(422, {
          title: "Unprocessable Entity",
          detail: "Invalid pagination parameter 'limit': must be <= 100",
          errors: [{ path: "limit", message: "must be <= 100" }],
        }),
      ),
    );
    const err = await fetchJson("/api/v1/users?limit=200").catch((e) => e);
    expect(err).toBeInstanceOf(ApiRequestError);
    expect((err as ApiRequestError).status).toBe(422);
    expect((err as ApiRequestError).detail).toContain("must be <= 100");
    expect((err as ApiRequestError).fieldErrors?.[0]?.path).toBe("limit");
  });

  it("also throws when the error body is not JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 500,
        json: async () => {
          throw new SyntaxError("Unexpected token <");
        },
      })),
    );
    await expect(fetchJson("/api/v1/x")).rejects.toBeInstanceOf(
      ApiRequestError,
    );
  });
});

describe("fetchAllPages", () => {
  it("never asks for more than MAX_PAGE_SIZE and pages through to totalPages", async () => {
    const seen: string[] = [];
    const fetchMock = vi.fn(async (url: string) => {
      seen.push(url);
      const page = Number(new URL(url, "http://x").searchParams.get("page"));
      return response(200, {
        data: Array.from(
          { length: page === 3 ? 7 : MAX_PAGE_SIZE },
          (_, i) => ({
            id: `${page}-${i}`,
          }),
        ),
        pagination: { page, limit: MAX_PAGE_SIZE, total: 207, totalPages: 3 },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const rows = await fetchAllPages<{ id: string }>("/api/v1/users");
    expect(rows).toHaveLength(2 * MAX_PAGE_SIZE + 7);
    expect(seen).toHaveLength(3);
    for (const url of seen) {
      expect(url).toContain(`limit=${MAX_PAGE_SIZE}`);
    }
  });

  it("stops at a short page, even without a pagination block", async () => {
    const fetchMock = vi.fn(async () =>
      response(200, { data: [{ id: "a" }, { id: "b" }] }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const rows = await fetchAllPages("/api/v1/eam/data-flows");
    expect(rows).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("throws instead of truncating when the page budget is exhausted", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        response(200, {
          data: Array.from({ length: MAX_PAGE_SIZE }, (_, i) => ({ id: i })),
        }),
      ),
    );
    await expect(
      fetchAllPages("/api/v1/users", { maxPages: 3 }),
    ).rejects.toBeInstanceOf(PageBudgetExceededError);
  });

  it("appends its own parameters without losing limit/page", async () => {
    const seen: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        seen.push(url);
        return response(200, { data: [] });
      }),
    );
    await fetchAllPages("/api/v1/contracts", {
      params: { status: "active,renewal" },
    });
    expect(seen[0]).toContain("status=active%2Crenewal");
    expect(seen[0]).toContain(`limit=${MAX_PAGE_SIZE}`);
    expect(seen[0]).toContain("page=1");
  });

  it("passes a 422 through as an exception — no empty list", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => response(422, { detail: "nope" })),
    );
    await expect(fetchAllPages("/api/v1/users")).rejects.toBeInstanceOf(
      ApiRequestError,
    );
  });
});
