// @vitest-environment jsdom
/**
 * [ARCTOS-FULL-2026-08-31 / Wave 7b · OP-080]
 *
 * `react-hooks/set-state-in-effect` — the twenty occurrences that Wave 7a
 * deliberately left untouched. Here are the defects that became visible
 * while clearing them, each measured against what the user sees.
 *
 * PROOF THAT THESE TESTS FAIL AGAINST THE OLD STATE — measured, not claimed;
 * the outputs are in `docs/UMSETZUNG-WELLE-7B.md` §6:
 *
 *   1  against old `use-nav-preferences.tsx`      → red (group collapses)
 *   2  against old `use-layout-preference.tsx`    → red (garbage becomes layout)
 *   3  against old `use-layout-preference.tsx`    → red (provider fails)
 *   4  against old `entity-documents-panel.tsx`   → red (stale list)
 *
 * Test 1 was GREEN against the old state on the first attempt — it read a
 * commit too early. The trace and the fix are documented at the test itself;
 * in the sense of OP-205 and OP-211 that is the most important part of this
 * file. For shape B there is NO test here, with the reasoning at the very
 * bottom.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import {
  render,
  screen,
  cleanup,
  waitFor,
  fireEvent,
  act,
} from "@testing-library/react";
import { useMemo } from "react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  NavPreferencesProvider,
  useNavPreferences,
} from "@/hooks/use-nav-preferences";
import { LayoutProvider, useLayout } from "@/hooks/use-layout-preference";
import { EntityDocumentsPanel } from "@/components/documents/entity-documents-panel";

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

vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data: { user: { id: "u-1", name: "Tester", roles: [{ role: "admin" }] } },
    status: "authenticated",
  }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/risks",
  useParams: () => ({}),
  useSearchParams: () => new URLSearchParams(),
}));

function withQuery(children: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

// ---------------------------------------------------------------------------
// 1 — The group of the visited page collapsed again
// ---------------------------------------------------------------------------

describe("[OP-080] NavPreferences: the active group survives the loaded settings", () => {
  /**
   * Reproduces what `components/layout/sidebar.tsx` does: the group of the
   * current path is registered DURING THE FIRST RENDER, i.e. long before
   * `/api/v1/users/me/nav-preferences` has responded.
   */
  function SidebarLike({ activeGroupKey }: { activeGroupKey: string }) {
    const { setActiveGroup, isGroupCollapsed, prefs } = useNavPreferences();
    useMemo(
      () => setActiveGroup(activeGroupKey),
      [activeGroupKey, setActiveGroup],
    );
    return (
      <div>
        <span data-testid="erm">
          {isGroupCollapsed("erm") ? "closed" : "open"}
        </span>
        <span data-testid="isms">
          {isGroupCollapsed("isms") ? "closed" : "open"}
        </span>
        {/* The test's SENTINEL — see the remark below. */}
        <span data-testid="collapsed-groups">
          {JSON.stringify(prefs.collapsedGroups)}
        </span>
      </div>
    );
  }

  it("the group of the path stays open when the server stored a DIFFERENT one", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          data: {
            pinnedRoutes: [],
            // The user last had "isms" expanded — NOT "erm".
            collapsedGroups: ["isms"],
            sidebarMode: "condensed",
          },
        }),
      })),
    );

    render(
      withQuery(
        <NavPreferencesProvider>
          <SidebarLike activeGroupKey="erm" />
        </NavPreferencesProvider>,
      ),
    );

    // WHAT IS WAITED FOR DECIDES WHETHER THIS TEST CAN FAIL.
    //
    // The first version waited for `loading === false` and was therefore
    // GREEN against the old state — it read a commit too early. The trace of
    // the old state, measured (`docs/UMSETZUNG-WELLE-7B.md` §6.1), where
    // "closed" = collapsed and "open" = open:
    //
    //   render loading=true  collapsedGroups=[]       erm=closed isms=closed
    //   render loading=true  collapsedGroups=[]       erm=open   isms=closed
    //   render loading=false collapsedGroups=[]       erm=open   isms=closed  ← it read here
    //   render loading=false collapsedGroups=["isms"] erm=open   isms=closed
    //   render loading=false collapsedGroups=["isms"] erm=closed isms=open    ← the defect
    //
    // `loading` is released BEFORE the mirrored settings have even arrived in
    // the provider. The test therefore waits until the stored state is REALLY
    // there, and then the queue is drained — only then is it settled what the
    // user gets to see.
    await waitFor(() =>
      expect(screen.getByTestId("collapsed-groups").textContent).toBe(
        '["isms"]',
      ),
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    // Before Wave 7b: the effect `setExpandedGroups(new Set(prefs.collapsedGroups))`
    // ran AFTER the sidebar's registration and replaced it — measured "closed"
    // for erm and "open" for isms. The user saw the group
    // of their own page open and collapse again a moment later.
    expect(screen.getByTestId("erm").textContent).toBe("open");
    expect(screen.getByTestId("isms").textContent).toBe("closed");
  });
});

// ---------------------------------------------------------------------------
// 2 + 3 — Browser storage as an external store
// ---------------------------------------------------------------------------

describe("[OP-080] LayoutProvider reads browser storage with validation", () => {
  function Show() {
    const { layout } = useLayout();
    return <span data-testid="layout">{layout}</span>;
  }

  it("an unknown value in storage does NOT become the layout name", async () => {
    // An older version, a foreign script, a half-written string — all three
    // end up here.
    localStorage.setItem("arctos-layout", "compact");

    render(
      <LayoutProvider>
        <Show />
      </LayoutProvider>,
    );

    // Before Wave 7b this read `localStorage.getItem(...) as LayoutMode`, an
    // ASSERTION: measured "compact", and so neither the classic nor the
    // modern view applied.
    await waitFor(() =>
      expect(screen.getByTestId("layout").textContent).toBe("modern"),
    );
  });

  it("blocked browser storage does not cripple the provider", async () => {
    // Safari in private mode, blocked third-party storage: the ACCESS
    // throws, not just the write.
    const spy = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new DOMException("The operation is insecure.", "SecurityError");
      });

    // Before Wave 7b the access sat unguarded in an effect; the exception
    // took down the provider and with it the whole subtree.
    expect(() =>
      render(
        <LayoutProvider>
          <Show />
        </LayoutProvider>,
      ),
    ).not.toThrow();

    expect(screen.getByTestId("layout").textContent).toBe("modern");
    spy.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// 4 — Two search requests that come back in the wrong order
// ---------------------------------------------------------------------------

describe("[OP-080] document search: the MOST RECENT request determines the list", () => {
  it("a late old response does not overwrite the new one", async () => {
    // Stored by search term, not by order: on opening, a request with an
    // empty term is already running, and it must not shift the count.
    const pending = new Map<string, () => void>();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const u = String(url);
        if (u.startsWith("/api/v1/entity-documents")) {
          return { ok: true, json: async () => ({ data: [] }) };
        }
        // `/api/v1/documents?...` — the search in the link dialog.
        const search = new URL(u, "http://x").searchParams.get("search") ?? "";
        const body = {
          ok: true,
          json: async () => ({
            data: [
              {
                id: `doc-${search}`,
                title: `Hit for ${search || "(empty)"}`,
                category: "policy",
                status: "approved",
              },
            ],
          }),
        };
        return new Promise((resolve) => {
          pending.set(search, () => resolve(body));
        });
      }),
    );

    render(
      withQuery(
        <NextIntlClientProvider locale="de" messages={messagesFor("de")}>
          <EntityDocumentsPanel entityType="asset" entityId="a-1" />
        </NextIntlClientProvider>,
      ),
    );

    // Open the link dialog.
    await waitFor(() =>
      expect(screen.getByText("Dokument anhängen")).toBeTruthy(),
    );
    fireEvent.click(screen.getByText("Dokument anhängen"));

    const input = await screen.findByPlaceholderText(/Dokumente suchen/i);

    // Two keystroke sequences in quick succession: "A", then "AB".
    fireEvent.change(input, { target: { value: "A" } });
    await waitFor(() => expect(pending.has("A")).toBe(true));
    fireEvent.change(input, { target: { value: "AB" } });
    await waitFor(() => expect(pending.has("AB")).toBe(true));

    // The responses come back in the WRONG order — first the newer one, then
    // the older one. Exactly that happens on the network all the time.
    await act(async () => {
      pending.get("AB")!();
      await new Promise((r) => setTimeout(r, 0));
      pending.get("A")!();
      await new Promise((r) => setTimeout(r, 0));
    });

    // Before Wave 7b every fetch wrote its result with `setAvailableDocs`
    // unchecked into the same state; the last response to arrive won. The
    // user saw the hits for "A" while "AB" stood in the search field.
    await waitFor(() => expect(screen.queryByText("Hit for AB")).toBeTruthy());
    expect(screen.queryByText("Hit for A")).toBeNull();
    expect((input as HTMLInputElement).value).toBe("AB");
  });
});

// ---------------------------------------------------------------------------
// What is NOT here, and why — shape B
// ---------------------------------------------------------------------------
//
// For the four occurrences of shape B (reset a form on opening) there is NO
// test here. Not out of carelessness, but because two attempts measured that
// there is nothing to disprove there — and a test that cannot fail is worse
// than none in this audit.
//
//   1. A witness with `useLayoutEffect` as a sibling of the page: green
//      against the old state, measured `seen=[]`. It only re-renders when its
//      own parent renders; the state that opens the dialog, however, lives
//      INSIDE the page. The measuring instrument took part in none of the
//      commits in question.
//   2. A recorder on the setter of `HTMLInputElement.prototype.value`:
//      likewise green, measured `written=[]`. For a controlled field React
//      installs its own setter on the ELEMENT, which shadows the prototype's.
//
// What both measurements show together: the old state's reset effect ran
// BEFORE Radix had even mounted the dialog content — `DialogContent` appears
// one commit later than the `open` property. The stale draft was therefore
// never committed. The conversion of shape B is thus a purely structural
// change: it clears the occurrence and removes the basis for the class, but
// it fixes no visible defect, and exactly that is stated here instead of a
// test that would claim the opposite. Its safeguard is the E2E run over
// `/tasks`, `/organizations` and `/settings/notifications/scheduled`.
