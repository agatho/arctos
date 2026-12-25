// @vitest-environment jsdom
//
// [OP-537] The marketplace category filter. Migration 0539 installs one
// category per category type, with the type as slug; the page names those
// from the message catalogue (DE and EN) and keeps the stored name of a
// category an administrator created.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";

vi.mock("next-intl", () => {
  const make = (ns?: string) => {
    const t = (key: string) => (ns ? `${ns}.${key}` : key);
    t.has = () => true;
    return t;
  };
  return { useTranslations: make, useLocale: () => "en" };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/marketplace",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => null,
}));

const CATEGORIES = [
  {
    id: "c1",
    name: "Connectors",
    slug: "connector",
    categoryType: "connector",
  },
  {
    id: "c2",
    name: "AI Prompts",
    slug: "ai_prompt",
    categoryType: "ai_prompt",
  },
  {
    id: "c3",
    name: "Supplier questionnaires",
    slug: "supplier-questionnaires",
    categoryType: "template",
  },
];

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
  String(input).includes("/marketplace/categories")
    ? json({ data: CATEGORIES })
    : json({ data: [] }),
);

async function renderPage() {
  const { default: Page } = await import("@/app/(dashboard)/marketplace/page");
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
});
afterEach(cleanup);

describe("marketplace category filter", () => {
  it("names the built-in categories from the catalogue and keeps custom names", async () => {
    await renderPage();
    expect(
      await screen.findByRole("option", {
        name: "marketplace.categories.connector",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("option", { name: "marketplace.categories.ai_prompt" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("option", { name: "Supplier questionnaires" }),
    ).toBeTruthy();
    expect(
      fetchMock.mock.calls.some(([u]) =>
        String(u).includes("/api/v1/marketplace/categories?isActive=true"),
      ),
    ).toBe(true);
  });

  it("every category of migration 0539 has a name in both catalogues", () => {
    const sql = readFileSync(
      join(
        process.cwd(),
        "../../packages/db/drizzle/0539_op537_marketplace_categories.sql",
      ),
      "utf8",
    );
    const slugs = [
      ...sql.matchAll(/\(\s*'[^']+',\s*'([a-z_]+)',\s*'[^']*',\s*'([a-z_]+)'/g),
    ].map((m) => {
      // The slug is the category type.
      expect(m[1]).toBe(m[2]);
      return m[1]!;
    });
    expect(slugs).toHaveLength(8);
    for (const locale of ["de", "en"]) {
      const catalogue = JSON.parse(
        readFileSync(
          join(process.cwd(), `messages/${locale}/marketplace.json`),
          "utf8",
        ),
      ) as { categories: Record<string, string> };
      for (const slug of slugs) {
        expect(catalogue.categories[slug], `${locale} ${slug}`).toBeTruthy();
      }
    }
  });
});
