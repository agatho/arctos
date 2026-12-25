// @vitest-environment jsdom
//
// [OP-536] The materiality detail page records IROs and stakeholder
// engagements: create, edit and delete go to the new routes under
// /api/v1/esg/materiality/[year]/…, and a completed assessment is read-only.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

vi.mock("next-intl", () => {
  const make = (ns?: string) => {
    const t = (key: string, params?: Record<string, unknown>) => {
      const full = ns ? `${ns}.${key}` : key;
      return params ? `${full}(${JSON.stringify(params)})` : full;
    };
    t.has = () => true;
    return t;
  };
  return { useTranslations: make, useLocale: () => "de" };
});

vi.mock("@/lib/format-date", () => ({
  useDateFormat: () => ({ formatDate: (d: string) => `date:${d}` }),
}));

import {
  MaterialityIroPanel,
  type MaterialityIroItem,
} from "@/components/esg/materiality-iro-panel";
import {
  MaterialityEngagementPanel,
  type MaterialityEngagementItem,
} from "@/components/esg/materiality-engagement-panel";

const IRO: MaterialityIroItem = {
  id: "iro-1",
  esrsTopic: "E1",
  iroType: "risk",
  title: "Carbon price exposure",
  description: null,
  financialMaterialityScore: 70,
  impactMaterialityScore: 40,
  isMaterial: true,
  isPositiveImpact: false,
  ermRiskId: null,
  ermSyncedAt: null,
};

const ENG: MaterialityEngagementItem = {
  id: "eng-1",
  stakeholderGroup: "employees",
  engagementMethod: "survey",
  keyConcerns: "Working conditions",
  participantCount: 120,
  engagementDate: "2026-03-10",
  linkedIroIds: ["iro-1"],
};

const fetchMock = vi.fn(
  async (_input: RequestInfo | URL, _init?: RequestInit) =>
    new Response(JSON.stringify({ data: { syncedCount: 1 } }), {
      status: 200,
    }),
);

beforeEach(() => {
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal(
    "confirm",
    vi.fn(() => true),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function lastCall() {
  const call = fetchMock.mock.calls.at(-1);
  if (!call) throw new Error("fetch was not called");
  const [url, init] = call;
  return {
    url: String(url),
    method: init?.method,
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  };
}

describe("MaterialityIroPanel", () => {
  it("creates an IRO through POST /iro and reloads", async () => {
    const onChanged = vi.fn();
    render(
      <MaterialityIroPanel
        year="2026"
        items={[]}
        editable
        onChanged={onChanged}
      />,
    );
    expect(
      screen.getByText("esgAdvanced.materiality.iroPanel.empty"),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /iroPanel\.add/ }));
    fireEvent.change(
      screen.getByLabelText("esgAdvanced.materiality.iroPanel.titleField"),
      { target: { value: "Flood risk at plant" } },
    );
    fireEvent.change(
      screen.getByLabelText("esgAdvanced.materiality.iroPanel.financialScore"),
      { target: { value: "65" } },
    );
    fireEvent.change(
      screen.getByLabelText(
        "esgAdvanced.materiality.iroPanel.fields.timeHorizon",
      ),
      { target: { value: "long_term" } },
    );
    fireEvent.click(screen.getByRole("button", { name: /iroPanel\.save/ }));

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    const call = lastCall();
    expect(call.url).toBe("/api/v1/esg/materiality/2026/iro");
    expect(call.method).toBe("POST");
    expect(call.body).toMatchObject({
      esrsTopic: "E1",
      iroType: "risk",
      title: "Flood risk at plant",
      financialMaterialityScore: 65,
      timeHorizon: "long_term",
      isPositiveImpact: false,
    });
    expect(call.body).not.toHaveProperty("impactMaterialityScore");
  });

  it("edits an IRO through PATCH /iro/:id", async () => {
    const onChanged = vi.fn();
    render(
      <MaterialityIroPanel
        year="2026"
        items={[IRO]}
        editable
        onChanged={onChanged}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /iroPanel\.edit/ }));
    const title = screen.getByLabelText(
      "esgAdvanced.materiality.iroPanel.titleField",
    ) as HTMLInputElement;
    expect(title.value).toBe("Carbon price exposure");
    fireEvent.change(title, { target: { value: "Carbon price (EU ETS 2)" } });
    fireEvent.click(screen.getByRole("button", { name: /iroPanel\.save/ }));

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    const call = lastCall();
    expect(call.url).toBe("/api/v1/esg/materiality/2026/iro/iro-1");
    expect(call.method).toBe("PATCH");
    expect(call.body).toMatchObject({
      title: "Carbon price (EU ETS 2)",
      financialMaterialityScore: 70,
    });
  });

  it("deletes an IRO after confirmation", async () => {
    const onChanged = vi.fn();
    render(
      <MaterialityIroPanel
        year="2026"
        items={[IRO]}
        editable
        onChanged={onChanged}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /iroPanel\.delete/ }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(lastCall()).toMatchObject({
      url: "/api/v1/esg/materiality/2026/iro/iro-1",
      method: "DELETE",
    });
  });

  it("transfers material risks to the ERM register", async () => {
    const onChanged = vi.fn();
    render(
      <MaterialityIroPanel
        year="2026"
        items={[IRO]}
        editable
        onChanged={onChanged}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /iroPanel\.syncErm/ }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(lastCall()).toMatchObject({
      url: "/api/v1/esg/erm-sync",
      method: "POST",
    });
    expect(screen.getByRole("status").textContent).toContain('"count":1');
  });

  it("says when saving fails and keeps the form open", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "x" }), { status: 422 }),
    );
    const onChanged = vi.fn();
    render(
      <MaterialityIroPanel
        year="2026"
        items={[]}
        editable
        onChanged={onChanged}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /iroPanel\.add/ }));
    fireEvent.change(
      screen.getByLabelText("esgAdvanced.materiality.iroPanel.titleField"),
      { target: { value: "x" } },
    );
    fireEvent.click(screen.getByRole("button", { name: /iroPanel\.save/ }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "esgAdvanced.materiality.iroPanel.saveFailed",
      ),
    );
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("is read-only once the assessment is completed", () => {
    render(
      <MaterialityIroPanel
        year="2026"
        items={[IRO]}
        editable={false}
        onChanged={vi.fn()}
      />,
    );
    expect(
      screen.getByText("esgAdvanced.materiality.iroPanel.locked"),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /iroPanel\.add/ })).toBeNull();
    expect(
      screen.queryByRole("button", { name: /iroPanel\.delete/ }),
    ).toBeNull();
  });
});

describe("MaterialityEngagementPanel", () => {
  it("records an engagement linked to an IRO of the year", async () => {
    const onChanged = vi.fn();
    render(
      <MaterialityEngagementPanel
        year="2026"
        items={[]}
        iros={[IRO]}
        editable
        onChanged={onChanged}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: /engagementPanel\.add/ }),
    );
    fireEvent.change(
      screen.getByLabelText("esgAdvanced.materiality.engagementPanel.group"),
      { target: { value: "investors" } },
    );
    fireEvent.change(
      screen.getByLabelText(
        "esgAdvanced.materiality.engagementPanel.participants",
      ),
      { target: { value: "12" } },
    );
    fireEvent.click(screen.getByLabelText(/Carbon price exposure/));
    fireEvent.click(
      screen.getByRole("button", { name: /engagementPanel\.save/ }),
    );

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    const call = lastCall();
    expect(call.url).toBe("/api/v1/esg/materiality/2026/engagements");
    expect(call.method).toBe("POST");
    expect(call.body).toMatchObject({
      stakeholderGroup: "investors",
      engagementMethod: "survey",
      participantCount: 12,
      linkedIroIds: ["iro-1"],
    });
  });

  it("lists, edits and deletes an engagement", async () => {
    const onChanged = vi.fn();
    render(
      <MaterialityEngagementPanel
        year="2026"
        items={[ENG]}
        iros={[IRO]}
        editable
        onChanged={onChanged}
      />,
    );
    expect(screen.getByText("Working conditions")).toBeTruthy();
    expect(screen.getByText("date:2026-03-10")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: /engagementPanel\.edit/ }),
    );
    fireEvent.change(
      screen.getByLabelText(
        "esgAdvanced.materiality.engagementPanel.participants",
      ),
      { target: { value: "130" } },
    );
    fireEvent.click(
      screen.getByRole("button", { name: /engagementPanel\.save/ }),
    );
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(lastCall()).toMatchObject({
      url: "/api/v1/esg/materiality/2026/engagements/eng-1",
      method: "PATCH",
      body: { participantCount: 130, linkedIroIds: ["iro-1"] },
    });

    fireEvent.click(
      screen.getByRole("button", { name: /engagementPanel\.delete/ }),
    );
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2));
    expect(lastCall()).toMatchObject({
      url: "/api/v1/esg/materiality/2026/engagements/eng-1",
      method: "DELETE",
    });
  });
});
