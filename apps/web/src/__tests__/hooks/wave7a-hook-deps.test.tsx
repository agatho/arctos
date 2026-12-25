// @vitest-environment jsdom
/**
 * [ARCTOS-FULL-2026-08-31 / Wave 7a · OP-080]
 *
 * Three product defects that `react-hooks/exhaustive-deps` exposed once the
 * rule was switched on. Each is measured here against what the user sees —
 * not against the dependency list.
 *
 * 1. `openTab` returned `prev` unchanged for a tab that was already open.
 *    Label, target and icon therefore stayed forever the ones from the
 *    moment of creation.
 * 2. The tab label of `/work-items` therefore did not follow a language
 *    switch — and the effect that registers it would not have noticed one
 *    anyway, because `t` was not in its dependency list.
 * 3. On `/search` the tag filter did not reach the request: `handleSearch`
 *    was memoised with `[query, scope]` and read `tagFilter` from the
 *    closure of the last keystroke.
 * 4. And the finding that surfaced while WRITING test 2, because at first it
 *    could not fail: **the tab bar never showed the page it was opened
 *    with.** On setup the provider called `setTabs(hydrated)` with a fixed
 *    value, and because child effects run before those of the parent, it
 *    threw away the page's registration that had only just been made.
 *
 * PROOF THAT THESE TESTS FAIL AGAINST THE OLD STATE — measured, not claimed;
 * the numbers are in `docs/UMSETZUNG-WELLE-7A.md` §5:
 *
 *   Test 1 against old `use-tab-navigation.tsx`  → red (label stays)
 *   Test 2 against old `work-items/page.tsx`     → red (tab stays German)
 *   Test 3 against old `search/page.tsx`         → red (no `tags=` in the URL)
 *   Test 4 against old `use-tab-navigation.tsx`  → red (0 instead of 1 tab)
 *
 * Point 2 comes with a warning about our own work, in the sense of OP-205: a
 * test that only asserted "the page heading switches language" would be
 * WORTHLESS — it did that before as well. The difference lies solely in the
 * TAB BAR, and that is exactly where this test reads. The heading is checked
 * additionally so that a failure stays distinguishable: if it does not
 * switch either, the test's setup is broken, not the product.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import {
  render,
  screen,
  cleanup,
  waitFor,
  fireEvent,
  act,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { useEffect } from "react";

import { TabProvider, useTabNavigation } from "@/hooks/use-tab-navigation";
import { TabBar } from "@/components/layout/tab-bar";
import WorkItemsPage from "@/app/(dashboard)/work-items/page";
import SearchPage from "@/app/(dashboard)/search/page";

const MESSAGES = path.join(__dirname, "../../../messages");

/**
 * The complete, BUILT message tree — the same one the app loads.
 *
 * [ARCTOS-FULL-2026-08-31 · Wave 8g] `messages/<locale>.json` is build
 * output of `scripts/build-messages.ts` and is listed in `.gitignore`
 * (line 42/43). Locally it was always there, in CI never: the test jobs do
 * not build it, and the raw `ENOENT` told nobody why. The same class as
 * C-15 and OP-066 — an input that does not exist in the repository.
 *
 * The fix is in the manifest (`pretest` / `pretest:coverage` build the
 * bundle, as `prebuild` does for the build). This message stays anyway:
 * whoever starts the suite bypassing the npm scripts should be able to read
 * what is missing instead of seeing a file path.
 */
function messagesFor(locale: string): Record<string, unknown> {
  const bundlePath = path.join(MESSAGES, `${locale}.json`);
  if (!existsSync(bundlePath)) {
    throw new Error(
      `The built message bundle ${locale}.json is missing.\n` +
        `  Expected: ${bundlePath}\n` +
        "  It is build output and listed in .gitignore. Generate it with:\n" +
        "    npx tsx apps/web/scripts/build-messages.ts\n" +
        "  `npm test` does this automatically (pretest).",
    );
  }
  return JSON.parse(readFileSync(bundlePath, "utf8")) as Record<
    string,
    unknown
  >;
}

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/work-items",
  useParams: () => ({}),
  useSearchParams: () => new URLSearchParams(),
}));

// `/search` sits behind `ModuleGate`. The module gate is not the subject of
// this wave; without this stub the page shows only the loading spinner.
vi.mock("@/hooks/use-module-config", () => ({
  useModuleConfig: () => ({ status: "enabled", loading: false }),
}));

function Wrap({
  locale,
  children,
}: {
  locale: string;
  children: React.ReactNode;
}) {
  // [OP-245] The pages now fetch their data via `useQuery`; the test
  // supplies the provider, as the root layout does.
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return (
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale={locale} messages={messagesFor(locale)}>
        <TabProvider>
          <TabBar />
          {children}
        </TabProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  push.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// 1 — The mechanism: `openTab` updates an open tab
// ---------------------------------------------------------------------------

describe("[OP-080] openTab updates a tab that is already open", () => {
  function Registrar({ label }: { label: string }) {
    const { openTab } = useTabNavigation();
    useEffect(() => {
      openTab({ id: "x", label, href: "/x", icon: "Layers" });
    }, [openTab, label]);
    return null;
  }

  it("takes over a changed label instead of returning `prev`", async () => {
    const { rerender } = render(
      <Wrap locale="de">
        <Registrar label="Alter Name" />
      </Wrap>,
    );
    await waitFor(() => expect(screen.getByText("Alter Name")).toBeTruthy());

    rerender(
      <Wrap locale="de">
        <Registrar label="Neuer Name" />
      </Wrap>,
    );

    // Before Wave 7a: `openTab` found the tab and returned `prev` — this
    // still read "Alter Name" (old name).
    await waitFor(() => expect(screen.getByText("Neuer Name")).toBeTruthy());
    expect(screen.queryByText("Alter Name")).toBeNull();
  });

  it("creates NO new state for an unchanged tab (no loop)", async () => {
    // The fix must not run into the opposite trap: `setTabs` with a new
    // array every time would wake the persistence effect (`[tabs,
    // initialized]`) endlessly. This is measured by the number of writes to
    // session storage: it must settle.
    const spy = vi.spyOn(Storage.prototype, "setItem");
    render(
      <Wrap locale="de">
        <Registrar label="Stabil" />
      </Wrap>,
    );
    await waitFor(() => expect(screen.getByText("Stabil")).toBeTruthy());
    const after = spy.mock.calls.filter((c) => c[0] === "arctos_tabs").length;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    const later = spy.mock.calls.filter((c) => c[0] === "arctos_tabs").length;
    expect(later).toBe(after);
  });
});

// ---------------------------------------------------------------------------
// 2 — The effect: the tab bar follows the language
// ---------------------------------------------------------------------------

describe("[OP-080] /work-items: the tab label follows the language", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => ({
        ok: true,
        json: async () =>
          String(url).includes("/types") ? { data: [] } : { data: [] },
      })),
    );
  });

  it("switches from Arbeitsobjekte to Work Items", async () => {
    const { rerender } = render(
      <Wrap locale="de">
        <WorkItemsPage />
      </Wrap>,
    );

    // WHAT IS READ IS THE TAB BAR, not the page heading. A tab's label
    // button carries `title={tab.label}` and is the only element with that
    // attribute — so `getByTitle` cannot accidentally hit the page heading.
    // A first version of this test read `getAllByText(...)` and was GREEN as
    // a result, although the tab did not exist yet at all: it had found the
    // heading. That is the pattern from OP-205, here in our own test.
    await waitFor(() =>
      expect(screen.getByTitle("Arbeitsobjekte")).toBeTruthy(),
    );

    rerender(
      <Wrap locale="en">
        <WorkItemsPage />
      </Wrap>,
    );

    // Check of the setup: the page itself already switched before as well.
    // If THIS assertion fails, the test is broken, not the product.
    await waitFor(() =>
      expect(screen.getAllByText("Work Items").length).toBeGreaterThan(0),
    );
    // The actual assertion.
    await waitFor(() => expect(screen.getByTitle("Work Items")).toBeTruthy());
    expect(screen.queryByTitle("Arbeitsobjekte")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 3 — The tag filter on /search reaches the request
// ---------------------------------------------------------------------------

describe("[OP-080] /search: the tag filter reaches the request", () => {
  // [OP-504] This test used to be flaky under full-suite load. It only waited
  // until the tag list had been REQUESTED, then relied on findByText's
  // 1000 ms window for the response to land in state — an update React
  // applies outside act() through its scheduler, which a starved worker can
  // delay past the window. Now the test owns the response: the tag list is
  // held back until the test releases it inside act(), and every later step
  // is synchronous. No step waits on the clock.
  it("sends `tags=` when the tag is chosen AFTER the search term", async () => {
    const calls: string[] = [];
    let releaseTags!: () => void;
    const tagsReleased = new Promise<void>((resolve) => {
      releaseTags = resolve;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(String(url));
        if (String(url).startsWith("/api/v1/tags")) {
          await tagsReleased;
          return {
            ok: true,
            json: async () => ({
              data: [{ name: "Kritisch", color: "#ef4444", category: null }],
            }),
          };
        }
        return { ok: true, json: async () => ({ data: [] }) };
      }),
    );

    render(
      <NextIntlClientProvider locale="de" messages={messagesFor("de")}>
        <SearchPage />
      </NextIntlClientProvider>,
    );

    // The mount effect ran inside render()'s act(): the tag list is requested.
    expect(calls.filter((c) => c.startsWith("/api/v1/tags"))).toHaveLength(1);

    // Deliver the tag list. The fetch → json() → setState chain is a series
    // of microtasks; a zero-delay macrotask inside act() runs after all of
    // them, and act() then applies the state update before it returns.
    await act(async () => {
      releaseTags();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // 1. Type the search term. Before wave 7a, `handleSearch` was memoised
    //    here with the then — still empty — `tagFilter`.
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "vertrag" } });

    // 2. Choose the tag. `query` and `scope` do NOT change, so before wave 7a
    //    `useCallback` returned the old function.
    fireEvent.click(screen.getByText("+ Tag hinzufügen"));
    fireEvent.click(screen.getByText("Kritisch"));

    // 3. Search. `handleSearch` calls fetch before its first await.
    fireEvent.keyDown(input, { key: "Enter" });

    const searchCalls = calls.filter((c) => c.startsWith("/api/v1/search"));
    expect(searchCalls).toHaveLength(1);
    expect(searchCalls[0]).toContain("q=vertrag");
    // Before wave 7a exactly this part was missing: the request went out
    // without the filter the user saw set on the screen.
    expect(searchCalls[0]).toContain("tags=Kritisch");

    // Let the search response settle inside act(), so no state update
    // outlives the test.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  });
});

// ---------------------------------------------------------------------------
// 4 — The tab bar shows the page it was opened with
// ---------------------------------------------------------------------------

describe("[OP-080] TabProvider no longer discards the page's registration", () => {
  function Registrar() {
    const { openTab } = useTabNavigation();
    useEffect(() => {
      openTab({ id: "x", label: "Reiter X", href: "/x", icon: "Layers" });
    }, [openTab]);
    return null;
  }

  it("with empty session storage the page's own tab stays", async () => {
    sessionStorage.clear();
    render(
      <Wrap locale="de">
        <Registrar />
      </Wrap>,
    );
    // Before Wave 7a: `setTabs(hydrated)` with a fixed value ran AFTER the
    // child effect and replaced it with the empty list — measured 0 tabs.
    await waitFor(() => expect(screen.getByTitle("Reiter X")).toBeTruthy());
  });

  it("a stored tab survives next to it", async () => {
    sessionStorage.setItem(
      "arctos_tabs",
      JSON.stringify([
        { id: "y", label: "Alt", href: "/y", pinned: false, openedAt: 1 },
      ]),
    );
    render(
      <Wrap locale="de">
        <Registrar />
      </Wrap>,
    );
    // Before Wave 7a ONLY "Alt" stood here; the page's registration was gone.
    await waitFor(() => expect(screen.getByTitle("Reiter X")).toBeTruthy());
    expect(screen.getByTitle("Alt")).toBeTruthy();
  });
});
