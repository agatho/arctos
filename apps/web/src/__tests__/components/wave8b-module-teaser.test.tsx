// @vitest-environment jsdom
//
// [ARCTOS-FULL-2026-08-31 / Wave 8b · OP-218, OP-219]
//
// Wave 8a (§7.2) measured this and left it: EVERY module page briefly showed,
// while loading, the teaser with the RAW module key, plus a console warning
// that reported to the operator a missing `module_definition` row which did
// exist. The cause lies in `ModuleConfigProvider`: `orgId` comes from
// `useSession()` and is `null` in two different situations — "the session is
// still loading" and "the session is there and has no organisation". The
// provider treated both the same and reported `loading: false` with an empty
// list; for every `ModuleGate` that means `status: "disabled"`.
//
// Wave 8a did not touch the case because the obvious fix ("stay in `loading`
// while `orgId === null`") would have sent a signed-in account WITHOUT a
// membership into a permanent loading spinner. This wave distinguishes the
// two situations instead of lumping them together — and that is exactly what
// the first three cases check: while the session loads, the spinner;
// afterwards, the teaser.
//
// A flash cannot be asserted reliably in an E2E test; as a render test it is
// an ordinary assertion.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import React from "react";

const sessionState = { status: "loading" as string };

vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data:
      sessionState.status === "authenticated"
        ? { user: { roles: [{ role: "admin" }] } }
        : null,
    status: sessionState.status,
  }),
}));

vi.mock("next-intl", () => ({
  useTranslations: (ns?: string) => (key: string) =>
    ns ? `${ns}.${key}` : key,
  useLocale: () => "de",
}));

// For the activation case: a loaded definition and an administrator. The
// provider itself is NOT needed for this — what is checked is the branch in
// the teaser, not the loading.
vi.mock("@/hooks/use-module-config", async (orig) => {
  const echt = await orig<typeof import("@/hooks/use-module-config")>();
  return {
    ...echt,
    useModuleConfig: (key: string) =>
      teaserStub.aktiv
        ? {
            status: "disabled" as const,
            config: {},
            isEnabled: false,
            isPreview: false,
            isAccessible: false,
            isAdmin: true,
            definition: {
              moduleKey: key,
              displayNameDe: "Enterprise Risk Management",
              displayNameEn: "Enterprise Risk Management",
              licenseTier: "core",
              icon: "Box",
            } as never,
            loading: false,
          }
        : echt.useModuleConfig(key as never),
    useAllModuleConfigs: () =>
      teaserStub.aktiv
        ? { configs: [], loading: false, error: null, refetch: () => {} }
        : echt.useAllModuleConfigs(),
  };
});

const teaserStub = { aktiv: false };

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ModuleConfigProvider } from "@/hooks/use-module-config";
import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTeaser } from "@/components/module/module-teaser";

const MODULE_KEY = "erm" as never;

// [OP-245] `ModuleConfigProvider` now fetches its configurations via
// `useQuery`; in the tree the provider sits in the root layout, here the test
// supplies it itself.
function withQuery(children: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("wave 8b — the teaser flash with the raw module key", () => {
  let warn: { mockRestore: () => void };
  let warnings: string[] = [];

  beforeEach(() => {
    sessionState.status = "loading";
    warnings = [];
    warn = vi.spyOn(console, "warn").mockImplementation((...args) => {
      warnings.push(String(args[0]));
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({ data: [] }) })),
    );
  });

  afterEach(() => {
    cleanup();
    warn.mockRestore();
    vi.unstubAllGlobals();
  });

  it("shows NO teaser with the raw key while the session loads", () => {
    render(
      withQuery(
        <ModuleConfigProvider orgId={null} sessionLoading>
          <ModuleGate moduleKey={MODULE_KEY}>
            <div>Module content</div>
          </ModuleGate>
        </ModuleConfigProvider>,
      ),
    );
    // The raw key stood on screen as a HEADING —
    // `definition?.displayNameDe ?? moduleKey`. That is exactly the evidence
    // from the reproduction log in Wave 8a §7.2: "…Organisation U erm ©".
    expect(screen.queryByRole("heading", { name: "erm" })).toBeNull();
    expect(screen.queryByText("Module content")).toBeNull();
  });

  it("reports no missing module_definition while nothing is loaded", () => {
    // A DIFFERENT module key from the case above, and that is no accident:
    // `warnedMissingKeys` in `use-module-config.tsx` warns exactly ONCE per
    // key. With the same key this case would have been green on the old
    // state too — not because no warning is issued, but because the warning
    // had already been used up in the case above. A test that passes for
    // that reason is no test.
    render(
      withQuery(
        <ModuleConfigProvider orgId={null} sessionLoading>
          <ModuleGate moduleKey={"isms" as never}>
            <div>Module content</div>
          </ModuleGate>
        </ModuleConfigProvider>,
      ),
    );
    // The warning sent the operator in the wrong direction: it named a
    // missing row in `module_definition` that did exist.
    expect(warnings.filter((m) => m.includes("useModuleConfig"))).toEqual([]);
  });

  it("shows the teaser as soon as the session has no organisation", async () => {
    // The flip side on which Wave 8a hung the fix: an account without a
    // membership must NOT get a permanent loading spinner.
    //
    // Honesty: this case does NOT fail against the old state — there this
    // behaviour was already correct, it was after all the ONLY branch. It
    // stands here as a regression item because the fix could have broken it;
    // the proof of the fix lies in the first case.
    sessionState.status = "authenticated";
    render(
      withQuery(
        <ModuleConfigProvider orgId={null} sessionLoading={false}>
          <ModuleGate moduleKey={MODULE_KEY}>
            <div>Module content</div>
          </ModuleGate>
        </ModuleConfigProvider>,
      ),
    );
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "erm" })).toBeTruthy(),
    );
  });
});

describe("wave 8b — OP-219: the refused activation", () => {
  afterEach(() => {
    teaserStub.aktiv = false;
    cleanup();
    vi.unstubAllGlobals();
  });

  it("says so when the activation is refused", async () => {
    teaserStub.aktiv = true;
    // `if (res.ok) { refetch(); }` without `else`, plus a `catch` that
    // explicitly discarded the error ("handled silently") — the same
    // signature as OP-216/OP-217, this time in the teaser itself. An
    // administrator pressed "Activate module", the response was 403, and the
    // page stayed unchanged: no notice, no trace, no error.
    const fetchMock = vi.fn(async () => ({ ok: false, status: 403 }));
    vi.stubGlobal("fetch", fetchMock);

    render(<ModuleTeaser moduleKey={MODULE_KEY} />);

    const btn = screen.getByRole("button", {
      name: "modules.teaser.activate",
    });
    btn.click();

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("alert").textContent).toContain(
        "modules.teaser.activateFailed",
      );
    });
  });
});

describe("OP-256 — a failed fetch is not a disabled module", () => {
  // Found in E2E run 34398654753 (W22-C1-03): the fetch of
  // `/api/v1/organizations/<id>/modules` got 429, and the finding detail
  // page showed for 60 seconds the teaser with the RAW module key instead of
  // the finding that had been created.
  //
  // On an error the provider returns an EMPTY list plus `error`. The gate
  // read only the list: no entry → `status: "disabled"` → teaser. The
  // application thereby claimed something about the contract ("not
  // unlocked") where only a retryable request had failed.
  beforeEach(() => {
    sessionState.status = "authenticated";
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows the named error instead of the teaser", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 429, json: async () => ({}) })),
    );

    render(
      withQuery(
        <ModuleConfigProvider orgId="org-1" sessionLoading={false}>
          <ModuleGate moduleKey={MODULE_KEY}>
            <div>Module content</div>
          </ModuleGate>
        </ModuleConfigProvider>,
      ),
    );

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "modules.unavailable.title",
      ),
    );
    // Against the old state exactly this fails: there the teaser heading
    // with the raw key was shown.
    expect(screen.queryByRole("heading", { name: "erm" })).toBeNull();
    expect(screen.queryByText("Module content")).toBeNull();
  });

  it("lets the fetch be retried instead of leaving the page dead", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 429,
      json: async () => ({}),
    }));
    vi.stubGlobal("fetch", fetchMock);

    render(
      withQuery(
        <ModuleConfigProvider orgId="org-1" sessionLoading={false}>
          <ModuleGate moduleKey={MODULE_KEY}>
            <div>Module content</div>
          </ModuleGate>
        </ModuleConfigProvider>,
      ),
    );

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "modules.unavailable.retry" }),
      ).toBeTruthy(),
    );
    const attemptsBefore = fetchMock.mock.calls.length;
    screen.getByRole("button", { name: "modules.unavailable.retry" }).click();

    await waitFor(() =>
      expect(fetchMock.mock.calls.length).toBeGreaterThan(attemptsBefore),
    );
  });
});
