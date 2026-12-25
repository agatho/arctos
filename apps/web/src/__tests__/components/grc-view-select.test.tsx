// @vitest-environment jsdom
/**
 * The view selector above the diagram canvas.
 *
 * The real purpose of this file is the two guards at the start:
 *
 *  1. `GRC_VIEW_OPTIONS` repeats the nine views so that the process page
 *     does not have to import the GRC layer as a value (otherwise every
 *     process page would pull 23 layers into its bundle). A repetition
 *     without a guard drifts — test 1 is the guard.
 *  2. [ARCTOS-FULL-2026-08-31 · OP-071] Since OP-071 the labels live in the
 *     catalogue and the key is assembled at runtime
 *     (`grcView.views.${id}`). For `scripts/audit-i18n-usage.mjs` that is a
 *     dynamic call site, which it deliberately does not check — otherwise it
 *     would have to guess. Test 2 checks concretely instead: each of the nine
 *     views has a label in **both** languages, and neither of the two files
 *     lists a view that does not exist.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { GRC_VIEWS } from "@grc/bpmn/grc";
import {
  GrcViewSelect,
  GRC_VIEW_OPTIONS,
  GRC_VIEWS_WITH_FRAMEWORK,
  formatStand,
} from "@/components/bpmn/grc-view-select";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

// [OP-245] The view selector now fetches its preset via `useQuery`; in the
// tree the provider sits in the root layout, here the test supplies it
// itself.
function withQuery(children: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

// [ARCTOS-FULL-2026-08-31 · OP-003] The component reads the process ID from
// the route if necessary. Without a process reference it does nothing —
// which is exactly the state of most tests here.
vi.mock("next/navigation", () => ({
  useParams: () => mockParams,
}));
let mockParams: Record<string, string> = {};

// As in the other component tests: the translation returns the key. What the
// catalogue says is checked by test 2 against the files themselves — a mock
// that invents text could not do that.
vi.mock("next-intl", () => ({
  useTranslations:
    (ns?: string) => (key: string, params?: Record<string, unknown>) => {
      const full = ns ? `${ns}.${key}` : key;
      return params ? `${full}(${JSON.stringify(params)})` : full;
    },
  useLocale: () => "de",
}));

const LOCALES = ["de", "en"] as const;

/** Responses of the preference and overlay endpoints, set per test. */
let fetchCalls: { url: string; init?: RequestInit }[] = [];
let preferenceBody: unknown = {
  data: { activeView: null, frameworkCode: null },
};
let overlayBody: unknown = { data: { elements: {} } };

beforeEach(() => {
  mockParams = {};
  fetchCalls = [];
  preferenceBody = { data: { activeView: null, frameworkCode: null } };
  overlayBody = { data: { elements: {} } };
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) => {
      fetchCalls.push({ url, ...(init ? { init } : {}) });
      const body = url.includes("/preference") ? preferenceBody : overlayBody;
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(body),
      } as Response);
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function grcViewMessages(locale: string): Record<string, unknown> {
  const path = join(
    __dirname,
    "..",
    "..",
    "..",
    "messages",
    locale,
    "bpmn.json",
  );
  const bundle = JSON.parse(readFileSync(path, "utf8")) as {
    grcView?: Record<string, unknown>;
  };
  return bundle.grcView ?? {};
}

describe("GRC_VIEW_OPTIONS", () => {
  it("carries exactly the views of the GRC layer", () => {
    expect([...GRC_VIEW_OPTIONS].sort()).toEqual(Object.keys(GRC_VIEWS).sort());
  });
});

describe("labels of the views", () => {
  for (const locale of LOCALES) {
    it(`names every view in ${locale} — and none that does not exist`, () => {
      const messages = grcViewMessages(locale);
      const views = (messages["views"] ?? {}) as Record<string, unknown>;
      expect(Object.keys(views).sort()).toEqual([...GRC_VIEW_OPTIONS].sort());
      for (const [id, title] of Object.entries(views)) {
        expect(typeof title, `${locale}.grcView.views.${id}`).toBe("string");
        expect((title as string).trim().length).toBeGreaterThan(0);
      }
      // The four surrounding strings, likewise in both languages.
      for (const key of ["label", "off", "loading", "error", "computedAt"]) {
        expect(typeof messages[key], `${locale}.grcView.${key}`).toBe("string");
      }
      // The placeholders must be the ones the code fills — a missing
      // placeholder silently swallows the cause or the timestamp.
      expect(String(messages["error"])).toContain("{reason}");
      expect(String(messages["computedAt"])).toContain("{timestamp}");
    });
  }
});

describe("GRC_VIEWS_WITH_FRAMEWORK", () => {
  it("names exactly the views that carry the `framework` layer", () => {
    // [ARCTOS-FULL-2026-08-31 · OP-016] The guard for the second deliberate
    // repetition. Offering a framework in a view that does not even activate
    // the framework layer would be a control without effect — and NOT
    // offering a framework where it is active would leave the coverage level
    // in the header permanently empty.
    const withFramework = Object.values(GRC_VIEWS)
      .filter((view) => view.layers.includes("framework"))
      .map((view) => view.id)
      .sort();
    expect([...GRC_VIEWS_WITH_FRAMEWORK].sort()).toEqual(withFramework);
  });
});

describe("view selection with memory (OP-003)", () => {
  it("asks nobody without a process reference", async () => {
    render(
      withQuery(<GrcViewSelect value={null} onChange={() => undefined} />),
    );
    await waitFor(() => {
      expect(screen.getByLabelText("bpmn.grcView.label")).toBeTruthy();
    });
    expect(fetchCalls).toHaveLength(0);
  });

  it("loads the saved view and applies it", async () => {
    mockParams = { id: "p-1" };
    preferenceBody = {
      data: { activeView: "privacy", frameworkCode: null },
    };
    const onChange = vi.fn();
    render(withQuery(<GrcViewSelect value={null} onChange={onChange} />));
    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith("privacy");
    });
    expect(fetchCalls[0]?.url).toBe(
      "/api/v1/processes/p-1/diagram-overlay/preference",
    );
  });

  it("does NOT overwrite a choice already made", async () => {
    // A preset that reverts the explicit choice made in the same session
    // would be an interface that takes back its own input.
    mockParams = { id: "p-1" };
    preferenceBody = { data: { activeView: "privacy", frameworkCode: null } };
    const onChange = vi.fn();
    render(withQuery(<GrcViewSelect value="continuity" onChange={onChange} />));
    await waitFor(() => {
      expect(fetchCalls.length).toBeGreaterThan(0);
    });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("saves every choice — switching off too", async () => {
    mockParams = { id: "p-1" };
    render(
      withQuery(<GrcViewSelect value={null} onChange={() => undefined} />),
    );
    await waitFor(() => expect(fetchCalls.length).toBeGreaterThan(0));

    fireEvent.change(screen.getByLabelText("bpmn.grcView.label"), {
      target: { value: "compliance" },
    });
    await waitFor(() => {
      expect(fetchCalls.some((c) => c.init?.method === "PUT")).toBe(true);
    });
    const put = fetchCalls.find((c) => c.init?.method === "PUT");
    expect(JSON.parse(String(put?.init?.body))).toEqual({
      activeView: "compliance",
      frameworkCode: null,
    });

    // Switching off is also a choice. If it were not saved, the view would
    // come back unasked on every page load.
    fireEvent.change(screen.getByLabelText("bpmn.grcView.label"), {
      target: { value: "" },
    });
    await waitFor(() => {
      const puts = fetchCalls.filter((c) => c.init?.method === "PUT");
      expect(puts.length).toBe(2);
      expect(JSON.parse(String(puts[1]?.init?.body))).toEqual({
        activeView: null,
        frameworkCode: null,
      });
    });
  });

  it("stays usable when the preference endpoint fails", async () => {
    // A display preset is not evidence (0452). A failure must not halt the
    // diagram canvas.
    mockParams = { id: "p-1" };
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("netz weg"))),
    );
    const onChange = vi.fn();
    render(withQuery(<GrcViewSelect value={null} onChange={onChange} />));
    const select = screen.getByLabelText("bpmn.grcView.label");
    fireEvent.change(select, { target: { value: "privacy" } });
    expect(onChange).toHaveBeenCalledWith("privacy");
  });
});

describe("framework selection (OP-016)", () => {
  const FRAMEWORKS = {
    data: {
      elements: {
        Task_1: {
          frameworks: [
            {
              frameworkId: "iso-27001",
              frameworkName: "ISO/IEC 27001:2022 Annex A",
            },
            { frameworkId: "eu-dora", frameworkName: "EU DORA" },
          ],
        },
      },
    },
  };

  it("shows no field in a view without a framework layer", async () => {
    mockParams = { id: "p-1" };
    overlayBody = FRAMEWORKS;
    render(
      withQuery(<GrcViewSelect value="privacy" onChange={() => undefined} />),
    );
    await waitFor(() => expect(fetchCalls.length).toBeGreaterThan(0));
    expect(screen.queryByLabelText("bpmn.grcView.frameworkLabel")).toBeNull();
    // And does not even fetch the list.
    expect(fetchCalls.some((c) => c.url.includes("layers=framework"))).toBe(
      false,
    );
  });

  it("offers the mapped frameworks in the compliance view", async () => {
    mockParams = { id: "p-1" };
    overlayBody = FRAMEWORKS;
    render(
      withQuery(
        <GrcViewSelect value="compliance" onChange={() => undefined} />,
      ),
    );
    const select = await screen.findByLabelText("bpmn.grcView.frameworkLabel");
    const values = Array.from(select.querySelectorAll("option")).map(
      (o) => (o as HTMLOptionElement).value,
    );
    // Sorted by display name, "all" first.
    expect(values).toEqual(["", "eu-dora", "iso-27001"]);
  });

  it("shows no field when the process maps no framework", async () => {
    // A selection list that cannot be filled is worse than none.
    mockParams = { id: "p-1" };
    overlayBody = { data: { elements: {} } };
    render(
      withQuery(
        <GrcViewSelect value="compliance" onChange={() => undefined} />,
      ),
    );
    await waitFor(() => {
      expect(fetchCalls.some((c) => c.url.includes("layers=framework"))).toBe(
        true,
      );
    });
    expect(screen.queryByLabelText("bpmn.grcView.frameworkLabel")).toBeNull();
  });

  it("saves the choice and asks for a new record", async () => {
    mockParams = { id: "p-1" };
    overlayBody = FRAMEWORKS;
    const onReload = vi.fn();
    render(
      withQuery(
        <GrcViewSelect
          value="compliance"
          onChange={() => undefined}
          onReloadRequest={onReload}
        />,
      ),
    );
    const select = await screen.findByLabelText("bpmn.grcView.frameworkLabel");
    fireEvent.change(select, { target: { value: "iso-27001" } });
    await waitFor(() => {
      expect(fetchCalls.some((c) => c.init?.method === "PUT")).toBe(true);
    });
    const put = fetchCalls.find((c) => c.init?.method === "PUT");
    expect(JSON.parse(String(put?.init?.body))).toEqual({
      activeView: "compliance",
      frameworkCode: "iso-27001",
    });
    // Without a refetch, `diagram.framework` in the dataset would stay the old
    // one.
    expect(onReload).toHaveBeenCalled();
  });
});

describe("GrcViewSelect", () => {
  it('reports `null` for "off" and the id for a view', () => {
    const onChange = vi.fn();
    render(withQuery(<GrcViewSelect value={null} onChange={onChange} />));
    const select = screen.getByLabelText("bpmn.grcView.label");
    fireEvent.change(select, { target: { value: "privacy" } });
    expect(onChange).toHaveBeenCalledWith("privacy");
    fireEvent.change(select, { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('offers all nine views plus "off"', () => {
    render(
      withQuery(<GrcViewSelect value={null} onChange={() => undefined} />),
    );
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(GRC_VIEW_OPTIONS.length + 1);
    expect(options.map((o) => (o as HTMLOptionElement).value)).toEqual([
      "",
      ...GRC_VIEW_OPTIONS,
    ]);
  });

  it("names the data timestamp as soon as a view is active", () => {
    render(
      withQuery(
        <GrcViewSelect
          value="risk-control"
          onChange={() => undefined}
          computedAt="2026-09-02T10:00:00Z"
        />,
      ),
    );
    // The timestamp is passed through as a placeholder — what is checked is
    // that it arrives formatted and not as a raw ISO value.
    const computedAtLine = screen.getByText(/^bpmn\.grcView\.computedAt/u);
    expect(computedAtLine.textContent).not.toContain("2026-09-02T10:00:00Z");
    expect(computedAtLine.textContent).toContain(
      formatStand("2026-09-02T10:00:00Z", "de"),
    );
  });

  it("shows the error on failure instead of an invented timestamp", () => {
    render(
      withQuery(
        <GrcViewSelect
          value="risk-control"
          onChange={() => undefined}
          error="overlay 500"
        />,
      ),
    );
    const line = screen.getByText(/^bpmn\.grcView\.error/u);
    expect(line.textContent).toContain("overlay 500");
  });

  it("says nothing about the timestamp while the view is off", () => {
    render(
      withQuery(
        <GrcViewSelect
          value={null}
          onChange={() => undefined}
          computedAt="2026-09-02T10:00:00Z"
        />,
      ),
    );
    expect(screen.queryByText(/^bpmn\.grcView\.computedAt/u)).toBeNull();
  });

  it('outputs an unreadable timestamp unchanged instead of "Invalid Date"', () => {
    expect(formatStand("kein-datum", "de")).toBe("kein-datum");
  });
});
