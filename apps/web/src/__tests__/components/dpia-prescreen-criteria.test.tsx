// @vitest-environment jsdom
//
// [OP-525] The first step of the DPIA wizard lists the screening criteria
// of the platform catalog `arctos_dpia_criteria` in the user's language,
// stores the selection on the DPIA (PUT /dpms/dpia/:id, admin and dpo) and
// shows the stored selection again after a reload. A failed load of the
// criteria is an error, not "no criteria in the catalog".

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const locale = vi.hoisted(() => ({ value: "de" }));
vi.mock("next-intl", () => {
  const make = (ns?: string) => {
    const t = (key: string, params?: Record<string, unknown>) => {
      const full = ns ? `${ns}.${key}` : key;
      return params ? `${full}(${JSON.stringify(params)})` : full;
    };
    t.has = () => true;
    return t;
  };
  return { useTranslations: make, useLocale: () => locale.value };
});

const session = vi.hoisted(() => ({ role: "dpo" }));
vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data: {
      user: {
        currentOrgId: "org-1",
        roles: [{ orgId: "org-1", role: session.role }],
      },
    },
  }),
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "rec-1" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/dpms/dpia/rec-1",
}));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => <nav data-testid="module-tab-nav" />,
}));

const CRITERIA = [
  {
    id: "c-1",
    code: "DPIA-01",
    name: "Automated decision-making (profiling)",
    nameDe: "Automatisierte Einzelentscheidungen (Profiling)",
    description: "Art. 35(3)(a) GDPR",
    descriptionDe: "Art. 35 Abs. 3 lit. a DSGVO",
    sortOrder: 1,
  },
  {
    id: "c-2",
    code: "DPIA-02",
    name: "Large-scale processing of special categories",
    nameDe: "Umfangreiche Verarbeitung besonderer Kategorien",
    description: "Art. 35(3)(b) GDPR",
    descriptionDe: "Art. 35 Abs. 3 lit. b DSGVO",
    sortOrder: 2,
  },
  {
    id: "c-3",
    code: "DPIA-03",
    name: "Systematic monitoring of public areas",
    nameDe: "Systematische Überwachung öffentlicher Bereiche",
    description: "Art. 35(3)(c) GDPR",
    descriptionDe: "Art. 35 Abs. 3 lit. c DSGVO",
    sortOrder: 3,
  },
];

const DPIA = {
  id: "rec-1",
  title: "Video surveillance",
  status: "in_progress",
  dpoConsultationRequired: false,
  prescreenCriteria: ["DPIA-03"],
  createdAt: "2026-10-01T10:00:00.000Z",
  updatedAt: "2026-10-02T10:00:00.000Z",
  risks: [],
  measures: [],
};

type Handler = (
  url: string,
  init?: RequestInit,
) => Response | undefined | Promise<Response | undefined>;
let record: Record<string, unknown> = {};
let handler: Handler = () => undefined;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const custom = await handler(url, init);
    if (custom) return custom;
    if (url.includes("/dpms/templates?source=arctos_dpia_criteria")) {
      return json({ data: { items: CRITERIA } });
    }
    if (!init?.method || init.method === "GET") {
      if (url.endsWith("/rec-1")) return json({ data: record });
      return json({ data: [] });
    }
    if (init.method === "PUT" && url.endsWith("/dpms/dpia/rec-1")) {
      record = { ...record, ...JSON.parse(String(init.body)) };
      return json({ data: record });
    }
    return json({ data: {} });
  },
);

const puts = () =>
  fetchMock.mock.calls.filter(
    ([u, init]) =>
      String(u).endsWith("/dpms/dpia/rec-1") && init?.method === "PUT",
  );

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  session.role = "dpo";
  locale.value = "de";
  record = { ...DPIA };
  handler = () => undefined;
});
afterEach(cleanup);

async function renderPage() {
  const { default: Page } =
    await import("@/app/(dashboard)/dpms/dpia/[id]/page");
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
}

const checkbox = (title: string) =>
  screen
    .getByText(title)
    .closest("label")!
    .querySelector("input[type=checkbox]") as HTMLInputElement;

describe("DPIA pre-screening criteria", () => {
  it("shows the German titles in German and checks the stored selection", async () => {
    await renderPage();
    await screen.findByText("Automatisierte Einzelentscheidungen (Profiling)");
    expect(screen.getByText("Art. 35 Abs. 3 lit. a DSGVO")).toBeTruthy();
    expect(
      screen.queryByText("Automated decision-making (profiling)"),
    ).toBeNull();
    expect(
      checkbox("Systematische Überwachung öffentlicher Bereiche").checked,
    ).toBe(true);
    expect(
      checkbox("Automatisierte Einzelentscheidungen (Profiling)").checked,
    ).toBe(false);
    expect(screen.getByTestId("module-tab-nav")).toBeTruthy();
  });

  it("shows the English titles in English", async () => {
    locale.value = "en";
    await renderPage();
    await screen.findByText("Automated decision-making (profiling)");
    expect(
      screen.queryByText("Automatisierte Einzelentscheidungen (Profiling)"),
    ).toBeNull();
  });

  it("stores the selection on the DPIA by criterion code", async () => {
    await renderPage();
    await screen.findByText("Automatisierte Einzelentscheidungen (Profiling)");
    fireEvent.click(
      checkbox("Automatisierte Einzelentscheidungen (Profiling)"),
    );
    await waitFor(() => expect(puts()).toHaveLength(1));
    const [, init] = puts()[0]!;
    expect(JSON.parse(String(init?.body))).toEqual({
      prescreenCriteria: ["DPIA-03", "DPIA-01"],
    });
    await waitFor(() =>
      expect(
        checkbox("Automatisierte Einzelentscheidungen (Profiling)").checked,
      ).toBe(true),
    );
    // Two criteria met: a DPIA is required.
    expect(screen.getByText("dpms.dpia.prescreen.dpiaRequired")).toBeTruthy();

    fireEvent.click(
      checkbox("Systematische Überwachung öffentlicher Bereiche"),
    );
    await waitFor(() => expect(puts()).toHaveLength(2));
    expect(JSON.parse(String(puts()[1]![1]?.body))).toEqual({
      prescreenCriteria: ["DPIA-01"],
    });
  });

  it("shows a refused save and restores the previous selection", async () => {
    handler = (_url, init) =>
      init?.method === "PUT"
        ? json({ error: "Forbidden", detailCode: "forbidden" }, 403)
        : undefined;
    await renderPage();
    await screen.findByText("Automatisierte Einzelentscheidungen (Profiling)");
    fireEvent.click(
      checkbox("Automatisierte Einzelentscheidungen (Profiling)"),
    );
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(
      checkbox("Automatisierte Einzelentscheidungen (Profiling)").checked,
    ).toBe(false);
  });

  it("reports a failed load of the criteria as an error", async () => {
    handler = (url) =>
      url.includes("/dpms/templates")
        ? json({ error: "boom" }, 500)
        : undefined;
    await renderPage();
    expect(
      await screen.findByText("dpmsAdvanced.dpiaPrescreen.loadFailed"),
    ).toBeTruthy();
    expect(screen.queryByText("dpms.dpia.prescreen.noCriteria")).toBeNull();
  });

  it("does not let a role the route does not admit change the selection", async () => {
    session.role = "risk_manager";
    await renderPage();
    await screen.findByText("Automatisierte Einzelentscheidungen (Profiling)");
    expect(
      screen.getByText("dpmsAdvanced.dpiaPrescreen.readOnly"),
    ).toBeTruthy();
    const box = checkbox("Automatisierte Einzelentscheidungen (Profiling)");
    expect(box.disabled).toBe(true);
    fireEvent.click(box);
    expect(puts()).toHaveLength(0);
  });
});
