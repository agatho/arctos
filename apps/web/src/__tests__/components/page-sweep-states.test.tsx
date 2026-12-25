// @vitest-environment jsdom
//
// [OP-529] Defects a page sweep found, rendered with the real German
// catalogue so a missing key shows up as its raw path:
//   * untranslated keys on the SoA gap analysis and the catalogue settings,
//   * "NaN%" accuracy and the all-zero dashboard on /predictive-risk,
//   * list pages that showed only their heading when empty, and an empty list
//     where the load had failed (anomalies, agent recommendations, control
//     test executions, regulatory changes).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import fs from "node:fs";
import path from "node:path";
import type { ComponentType, ReactNode } from "react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
  useParams: () => ({}),
  useSearchParams: () => new URLSearchParams(),
}));

const session = vi.hoisted(() => ({ role: "admin" }));
vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data: {
      user: {
        currentOrgId: "org-1",
        roles: [{ orgId: "org-1", role: session.role }],
      },
    },
    status: "authenticated",
  }),
}));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => null,
}));
const toastMock = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: toastMock }));

type Tree = Record<string, unknown>;

/** The German catalogue, merged like `scripts/build-messages.ts`. */
function catalogue(): Tree {
  const dir = path.join(__dirname, "../../../messages/de");
  const merged: Tree = {};
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const ns = file
      .replace(/\.json$/, "")
      .replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
    merged[ns] = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
  }
  const common = (merged.common ?? {}) as Tree;
  return {
    ...common,
    ...merged,
    common: { ...common, ...((common.common ?? {}) as Tree) },
  };
}
const MESSAGES = catalogue();

type Handler = (url: string, init?: RequestInit) => Response;
let handler: Handler = () => json({ data: [] });
const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
  handler(String(input), init),
);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

async function renderPage(load: () => Promise<{ default: ComponentType }>) {
  const { default: Page } = await load();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <NextIntlClientProvider
      locale="de"
      messages={MESSAGES}
      timeZone="Europe/Berlin"
      onError={() => undefined}
    >
      <QueryClientProvider client={client}>
        <Page />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

/** No catalogue path ("ns.group.key") may reach the screen. */
function expectNoRawKeys() {
  expect(document.body.textContent ?? "").not.toMatch(
    /\b[a-z][A-Za-z]+\.[a-z][A-Za-z]+\.[a-z][A-Za-z.]+\b/,
  );
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  toastMock.error.mockClear();
  session.role = "admin";
  handler = () => json({ data: [] });
});
afterEach(cleanup);

const predictiveRisk = () => import("@/app/(dashboard)/predictive-risk/page");
const anomalies = () =>
  import("@/app/(dashboard)/predictive-risk/anomalies/page");
const recommendations = () =>
  import("@/app/(dashboard)/agents/recommendations/page");
const executions = () =>
  import("@/app/(dashboard)/control-testing/executions/page");
const changes = () => import("@/app/(dashboard)/regulatory/changes/page");

describe("untranslated keys", () => {
  it("the SoA gap analysis labels its 'gaps' filter", async () => {
    handler = () => json({ data: null });
    await renderPage(
      () => import("@/app/(dashboard)/isms/soa/ai-gap-analysis/page"),
    );
    expect(await screen.findByText("Nur Lücken")).toBeTruthy();
    expect(screen.queryByText(/filters\.gaps/)).toBeNull();
  });

  it("the catalogue settings label a mandatory catalogue", async () => {
    handler = (url) =>
      url.includes("/active-catalogs")
        ? json({
            data: [
              {
                id: "ac-1",
                orgId: "org-1",
                catalogType: "control",
                catalogId: "c-1",
                enforcementLevel: "mandatory",
                isMandatoryFromParent: false,
                activatedAt: "2026-10-01T00:00:00.000Z",
                catalogName: "Control Set",
                catalogNameDe: "Kontrollsatz",
                targetModules: [],
              },
            ],
          })
        : json({ data: [], pagination: { totalPages: 1 } });
    await renderPage(() => import("@/app/(dashboard)/settings/catalogs/page"));
    expect(await screen.findByText("Kontrollsatz")).toBeTruthy();
    expect(screen.getAllByText("Verpflichtend").length).toBeGreaterThan(0);
    expect(screen.queryByText(/enforcement\.mandatory/)).toBeNull();
  });
});

describe("/predictive-risk", () => {
  const dashboard = (over: Record<string, unknown>) => ({
    data: {
      activeModels: "0",
      avgAccuracy: "0",
      totalPredictions: "0",
      earlyWarnings: "0",
      activeAnomalies: "0",
      criticalAnomalies: "0",
      topAnomalies: [],
      topEarlyWarnings: [],
      ...over,
    },
  });

  it("shows the empty state instead of an all-zero dashboard", async () => {
    handler = () => json(dashboard({}));
    await renderPage(predictiveRisk);
    expect(
      await screen.findByText("Noch keine Vorhersagemodelle"),
    ).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/NaN/);
  });

  it("formats the accuracy of the active models", async () => {
    handler = () =>
      json(dashboard({ activeModels: "2", avgAccuracy: "87.50" }));
    await renderPage(predictiveRisk);
    expect(await screen.findByText(/87,5\s%/)).toBeTruthy();
    expect(screen.getByText("Wichtigste Frühwarnungen")).toBeTruthy();
    expect(screen.getByText("Es liegen keine Frühwarnungen vor.")).toBeTruthy();
    expect(
      screen.getByText("Es liegen keine offenen Anomalien vor."),
    ).toBeTruthy();
    expectNoRawKeys();
  });

  it("shows a dash, not NaN, when the accuracy is missing", async () => {
    handler = () =>
      json(dashboard({ activeModels: "1", avgAccuracy: undefined }));
    await renderPage(predictiveRisk);
    expect(await screen.findByText("—")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/NaN/);
  });

  it("shows an error when the dashboard fails to load", async () => {
    handler = () => json({ error: "x" }, 500);
    await renderPage(predictiveRisk);
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Das Dashboard konnte nicht geladen werden.",
    );
  });
});

describe("empty and failed lists", () => {
  it.each([
    [anomalies, "Keine Anomalien erkannt"],
    [recommendations, "Keine offenen Empfehlungen"],
    [executions, "Noch keine Testausführungen"],
    [changes, "Noch keine regulatorischen Änderungen"],
  ] as const)("%#: an empty list has an empty state", async (load, title) => {
    await renderPage(load);
    expect(await screen.findByText(title)).toBeTruthy();
    expectNoRawKeys();
  });

  it.each([
    [anomalies, "Die Anomalien konnten nicht geladen werden."],
    [recommendations, "Die Empfehlungen konnten nicht geladen werden."],
    [executions, "Die Testausführungen konnten nicht geladen werden."],
    [changes, "Die regulatorischen Änderungen konnten nicht geladen werden."],
  ] as const)("%#: a failed load shows an error", async (load, message) => {
    handler = () => json({ error: "x" }, 500);
    await renderPage(load);
    expect((await screen.findByRole("alert")).textContent).toBe(message);
  });
});

describe("anomaly status actions", () => {
  const anomaly = {
    id: "an-1",
    metricName: "Login failures",
    description: "Unusual spike",
    entityType: "risk",
    anomalyType: "spike",
    severity: "high",
    status: "new",
    deviationPercent: "42.5",
  };

  it("patches the status and reports a failure", async () => {
    let patchStatus = 200;
    handler = (_url, init) =>
      init?.method === "PATCH"
        ? json(patchStatus === 200 ? { data: {} } : { error: "x" }, patchStatus)
        : json({ data: [anomaly] });
    await renderPage(anomalies);
    fireEvent.click(await screen.findByText("Untersuchen"));
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([, init]) => init?.method === "PATCH"),
      ).toBe(true),
    );
    const [url, init] = fetchMock.mock.calls.find(
      ([, i]) => i?.method === "PATCH",
    )!;
    expect(String(url)).toBe("/api/v1/predictive-risk/anomalies/an-1");
    expect(JSON.parse(String(init?.body))).toEqual({
      status: "investigating",
    });

    patchStatus = 403;
    fireEvent.click(screen.getByText("Untersuchen"));
    await waitFor(() => expect(toastMock.error).toHaveBeenCalled());
  });

  it("hides the actions from roles the route does not admit", async () => {
    session.role = "auditor";
    handler = () => json({ data: [anomaly] });
    await renderPage(anomalies);
    expect(await screen.findByText("Login failures")).toBeTruthy();
    expect(screen.queryByText("Untersuchen")).toBeNull();
  });
});

describe("recommendation actions", () => {
  const rec = {
    id: "rec-1",
    severity: "warning",
    entityType: "risk",
    createdAt: "2026-10-01T10:00:00.000Z",
    title: "Review the overdue treatment",
    reasoning: "The due date passed.",
  };

  it("accepts a recommendation with a PUT", async () => {
    handler = (_url, init) =>
      init?.method === "PUT" ? json({ data: {} }) : json({ data: [rec] });
    await renderPage(recommendations);
    fireEvent.click(await screen.findByText("Akzeptieren"));
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([, init]) => init?.method === "PUT"),
      ).toBe(true),
    );
    const [url, init] = fetchMock.mock.calls.find(
      ([, i]) => i?.method === "PUT",
    )!;
    expect(String(url)).toBe("/api/v1/agents/recommendations/rec-1");
    expect(JSON.parse(String(init?.body))).toEqual({ status: "accepted" });
  });

  it("hides the actions from non-admins", async () => {
    session.role = "risk_manager";
    handler = () => json({ data: [rec] });
    await renderPage(recommendations);
    expect(await screen.findByText(rec.title)).toBeTruthy();
    expect(screen.queryByText("Akzeptieren")).toBeNull();
  });
});
