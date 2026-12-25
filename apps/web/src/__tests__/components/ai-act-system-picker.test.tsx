// @vitest-environment jsdom
//
// [OP-540] The AI Act forms asked for "Kennung des KI-Systems" as free text,
// so the user had to know a system's UUID. They now offer a picker of the
// organisation's AI systems (read page by page, never above the API cap of
// 100 per request), send the chosen id, and say so when no system exists.
// The bodies the forms send are checked against the route schemas: an unset
// optional field is left out rather than sent as null, which the schemas
// reject. The Art. 5 list shows code and name of the system and the
// screening date.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
  within,
} from "@testing-library/react";
import React, { type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createAiIncidentSchema,
  createAiProhibitedScreeningSchema,
  createAiProviderQmsSchema,
  createAiSystemSchema,
} from "@grc/shared";

vi.mock("next-intl", () => {
  const make = (ns?: string) => {
    const t = (key: string, params?: Record<string, unknown>) => {
      const full = ns ? `${ns}.${key}` : key;
      return params ? `${full}(${JSON.stringify(params)})` : full;
    };
    t.has = () => false;
    return t;
  };
  return { useTranslations: make, useLocale: () => "de" };
});

const session = vi.hoisted(() => ({ role: "risk_manager" }));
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
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/ai-act/prohibited",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => null,
}));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

import ProhibitedPage from "@/app/(dashboard)/ai-act/prohibited/page";
import QmsPage from "@/app/(dashboard)/ai-act/qms/page";
import IncidentsPage from "@/app/(dashboard)/ai-act/incidents/page";
import { CreateAiSystemButton } from "@/components/ai-act/create-ai-system-dialog";

const SYS_1 = "9a000000-0000-4000-8000-000000005001";
const SYS_2 = "9a000000-0000-4000-8000-000000005002";

const state = vi.hoisted(() => ({
  systems: [] as Array<{ id: string; systemCode: string; name: string }>,
}));

function systemsPage(url: URL): Response {
  const limit = Number(url.searchParams.get("limit"));
  const page = Number(url.searchParams.get("page") ?? 1);
  // The route answers 422 above 100 (OP-050).
  if (limit > 100) return new Response("{}", { status: 422 });
  const rows = state.systems.slice((page - 1) * limit, page * limit);
  return new Response(
    JSON.stringify({
      data: rows,
      pagination: { page, limit, total: state.systems.length },
    }),
    { status: 200 },
  );
}

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = String(input);
    const url = new URL(raw, "http://localhost");
    if (init?.method === "POST") {
      return new Response(JSON.stringify({ data: { id: "new-1" } }), {
        status: 201,
      });
    }
    if (url.pathname === "/api/v1/ai-act/systems") return systemsPage(url);
    if (url.pathname === "/api/v1/ai-act/prohibited") {
      return new Response(
        JSON.stringify({
          data: [
            {
              id: "scr-1",
              ai_system_id: SYS_1,
              ai_system_code: "AIS-001",
              ai_system_name: "Credit scoring",
              screening_date: "2026-09-15T10:00:00Z",
              created_at: "2026-11-03T08:00:00Z",
              overall_result: "clear",
            },
          ],
        }),
        { status: 200 },
      );
    }
    if (url.pathname === "/api/v1/ai-act/qms") {
      return new Response(
        JSON.stringify({
          data: [
            {
              id: "qms-1",
              ai_system_id: SYS_2,
              ai_system_code: "AIS-002",
              ai_system_name: "Chat assistant",
              overall_maturity: 2,
              next_audit_date: null,
              created_at: "2026-11-03T08:00:00Z",
            },
          ],
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  },
);

beforeEach(() => {
  session.role = "risk_manager";
  state.systems = [
    { id: SYS_2, systemCode: "AIS-002", name: "Chat assistant" },
    { id: SYS_1, systemCode: "AIS-001", name: "Credit scoring" },
  ];
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
});
afterEach(cleanup);

function renderWithQuery(node: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>{node}</QueryClientProvider>,
  );
}

function postedBody(path: string): Record<string, unknown> {
  const call = fetchMock.mock.calls.find(
    ([input, init]) => String(input) === path && init?.method === "POST",
  );
  expect(call, `no POST to ${path}`).toBeDefined();
  return JSON.parse(String(call![1]!.body)) as Record<string, unknown>;
}

function systemsRequests(): URL[] {
  return fetchMock.mock.calls
    .map(([input]) => new URL(String(input), "http://localhost"))
    .filter((u) => u.pathname === "/api/v1/ai-act/systems");
}

describe("Art. 5 screening (prohibited practices)", () => {
  it("lists a screening with system code, name and the screening date", async () => {
    renderWithQuery(<ProhibitedPage />);
    expect(
      await screen.findByText(
        'aiAct.qms.systemLine({"code":"AIS-001","name":"Credit scoring"})',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText('aiAct.prohibited.checkedAt({"value":"15.09.2026"})'),
    ).toBeTruthy();
    expect(screen.queryByText(new RegExp(SYS_1))).toBeNull();
  });

  it("offers the organisation's systems and posts the chosen id", async () => {
    renderWithQuery(<ProhibitedPage />);
    fireEvent.click(
      await screen.findByRole("button", {
        name: /aiAct\.prohibited\.runScreening/,
      }),
    );
    const option = await screen.findByRole("option", {
      name: "AIS-001 · Credit scoring",
    });
    expect(option).toBeTruthy();
    // Sorted by code, not in API order.
    const picker = screen.getByLabelText(/^aiAct\.systemPicker\.label/);
    expect(
      within(picker)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual([
      "aiAct.systemPicker.placeholder",
      "AIS-001 · Credit scoring",
      "AIS-002 · Chat assistant",
    ]);

    const save = screen.getByRole("button", {
      name: "aiAct.prohibited.saveResult",
    });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(picker, { target: { value: SYS_1 } });
    expect((save as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(save);

    await waitFor(() => postedBody("/api/v1/ai-act/prohibited"));
    const body = postedBody("/api/v1/ai-act/prohibited");
    expect(body.ai_system_id).toBe(SYS_1);
    expect(createAiProhibitedScreeningSchema.safeParse(body).success).toBe(
      true,
    );
    for (const u of systemsRequests()) {
      expect(Number(u.searchParams.get("limit"))).toBeLessThanOrEqual(100);
    }
  });

  it("without any AI system: says so, links to the inventory, cannot submit", async () => {
    state.systems = [];
    renderWithQuery(<ProhibitedPage />);
    fireEvent.click(
      await screen.findByRole("button", {
        name: /aiAct\.prohibited\.runScreening/,
      }),
    );
    expect(await screen.findByText(/aiAct\.systemPicker\.empty/)).toBeTruthy();
    const link = screen.getByRole("link", {
      name: "aiAct.systemPicker.register",
    });
    expect(link.getAttribute("href")).toBe("/ai-act/systems");
    expect(
      (
        screen.getByRole("button", {
          name: "aiAct.prohibited.saveResult",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it("reads every page of systems, 100 at a time", async () => {
    state.systems = Array.from({ length: 101 }, (_, i) => ({
      id: `9a000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      systemCode: `AIS-${String(i).padStart(3, "0")}`,
      name: `System ${i}`,
    }));
    renderWithQuery(<ProhibitedPage />);
    fireEvent.click(
      await screen.findByRole("button", {
        name: /aiAct\.prohibited\.runScreening/,
      }),
    );
    expect(
      await screen.findByRole("option", { name: "AIS-100 · System 100" }),
    ).toBeTruthy();
    const requests = systemsRequests();
    expect(requests.map((u) => u.searchParams.get("page"))).toEqual(["1", "2"]);
    expect(requests.every((u) => u.searchParams.get("limit") === "100")).toBe(
      true,
    );
  });
});

describe("provider QMS", () => {
  it("lists the system by code and name and posts a body the schema accepts", async () => {
    renderWithQuery(<QmsPage />);
    expect(
      await screen.findByText(
        'aiAct.qms.systemLine({"code":"AIS-002","name":"Chat assistant"})',
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /aiAct\.qms\.create/ }));
    await screen.findByRole("option", { name: "AIS-002 · Chat assistant" });
    fireEvent.change(screen.getByLabelText(/^aiAct\.systemPicker\.label/), {
      target: { value: SYS_2 },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "common.actions.save" }),
    );

    await waitFor(() => postedBody("/api/v1/ai-act/qms"));
    const body = postedBody("/api/v1/ai-act/qms");
    expect(body.ai_system_id).toBe(SYS_2);
    // No next audit date entered: the field is left out, not sent as null.
    expect("next_audit_date" in body).toBe(false);
    expect(createAiProviderQmsSchema.safeParse(body).success).toBe(true);
  });
});

describe("AI incident", () => {
  async function openDialog() {
    renderWithQuery(<IncidentsPage />);
    const [trigger] = await screen.findAllByRole("button", {
      name: /aiAct\.incidentList\.report/,
    });
    fireEvent.click(trigger!);
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByRole("option", {
      name: "AIS-001 · Credit scoring",
    });
    const [title] = within(dialog).getAllByRole("textbox");
    fireEvent.change(title!, { target: { value: "Unexpected refusals" } });
    return dialog;
  }

  function submit(dialog: HTMLElement) {
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "aiAct.incidentList.report",
      }),
    );
  }

  it("without a system: the optional link is left out and the body is valid", async () => {
    const dialog = await openDialog();
    expect(
      within(dialog).getByRole("option", { name: "aiAct.systemPicker.none" }),
    ).toBeTruthy();
    submit(dialog);
    await waitFor(() => postedBody("/api/v1/ai-act/incidents"));
    const body = postedBody("/api/v1/ai-act/incidents");
    expect("ai_system_id" in body).toBe(false);
    expect(createAiIncidentSchema.safeParse(body).success).toBe(true);
  });

  it("with a system: posts the chosen id", async () => {
    const dialog = await openDialog();
    fireEvent.change(
      within(dialog).getByLabelText(/^aiAct\.systemPicker\.labelOptional/),
      { target: { value: SYS_1 } },
    );
    submit(dialog);
    await waitFor(() => postedBody("/api/v1/ai-act/incidents"));
    const body = postedBody("/api/v1/ai-act/incidents");
    expect(body.ai_system_id).toBe(SYS_1);
    expect(createAiIncidentSchema.safeParse(body).success).toBe(true);
  });
});

describe("AI system inventory", () => {
  it("'Add AI system' registers a system", async () => {
    const onCreated = vi.fn();
    renderWithQuery(<CreateAiSystemButton onCreated={onCreated} />);
    fireEvent.click(screen.getByRole("button", { name: "aiAct.addSystem" }));
    fireEvent.change(
      screen.getByLabelText(/^aiAct\.systemDetail\.systemCode/),
      {
        target: { value: "AIS-003" },
      },
    );
    fireEvent.change(screen.getByLabelText(/^aiAct\.shared\.name/), {
      target: { value: "Document classifier" },
    });
    fireEvent.change(screen.getByLabelText(/^aiAct\.systemDetail\.riskClass/), {
      target: { value: "limited" },
    });
    fireEvent.change(screen.getByLabelText(/^aiAct\.systemDetail\.role/), {
      target: { value: "deployer" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "common.actions.save" }),
    );

    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const body = postedBody("/api/v1/ai-act/systems");
    expect(body).toEqual({
      systemCode: "AIS-003",
      name: "Document classifier",
      riskClassification: "limited",
      providerOrDeployer: "deployer",
    });
    expect(createAiSystemSchema.safeParse(body).success).toBe(true);
  });

  it("is not offered to a role the route refuses", () => {
    session.role = "viewer";
    renderWithQuery(<CreateAiSystemButton onCreated={vi.fn()} />);
    expect(
      screen.queryByRole("button", { name: "aiAct.addSystem" }),
    ).toBeNull();
  });
});
