// @vitest-environment jsdom
// [OP-498] The framework import dialog of the audit execution page sends the
// request body the import route accepts: catalog, language (the interface
// language unless changed) and exactly one way of choosing the entries. The
// add-item dialog posts the question with empty optional fields left out.

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const intl = vi.hoisted(() => ({ locale: "de" }));

vi.mock("next-intl", () => ({
  useLocale: () => intl.locale,
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}(${JSON.stringify(params)})` : key,
}));

import {
  ChecklistImportDialog,
  buildChecklistImportPayload,
  MAX_IMPORT_SELECTION,
} from "@/components/audit/checklist-import-dialog";
import {
  ChecklistAddItemDialog,
  buildChecklistItemPayload,
} from "@/components/audit/checklist-add-item-dialog";

const AUDIT = "aaaaaaaa-0000-4000-8000-000000000001";
const CATALOG = "cccccccc-0000-4000-8000-000000000001";
const TEMPLATE = "cccccccc-0000-4000-8000-000000000002";
const S1 = "eeeeeeee-0000-4000-8000-000000000001";
const R1 = "eeeeeeee-0000-4000-8000-000000000002";
const R2 = "eeeeeeee-0000-4000-8000-000000000003";

type Call = { url: string; method: string; body: unknown };

function stubFetch(postResponse: { status: number; body: unknown }) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({
        url,
        method,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      if (method === "POST") {
        return new Response(JSON.stringify(postResponse.body), {
          status: postResponse.status,
        });
      }
      if (url.includes("catalogId=")) {
        const en = url.includes("language=en");
        return new Response(
          JSON.stringify({
            data: {
              catalog: { id: CATALOG },
              checklistId: null,
              importedEntryIds: [R2],
              entries: [
                {
                  id: S1,
                  parentEntryId: null,
                  code: "A.5",
                  title: en
                    ? "Organisational controls"
                    : "Organisatorische Maßnahmen",
                  level: 0,
                  isSection: true,
                  implementationGroups: [],
                },
                {
                  id: R1,
                  parentEntryId: S1,
                  code: "A.5.1",
                  title: en ? "Policies" : "Richtlinien",
                  level: 1,
                  isSection: false,
                  implementationGroups: [],
                },
                {
                  id: R2,
                  parentEntryId: S1,
                  code: "A.5.2",
                  title: en ? "Roles" : "Rollen",
                  level: 1,
                  isSection: false,
                  implementationGroups: [],
                },
              ],
            },
          }),
        );
      }
      return new Response(
        JSON.stringify({
          data: {
            catalogs: [
              {
                id: CATALOG,
                name: "ISO/IEC 27001:2022 Annex A",
                nameDe: "ISO/IEC 27001:2022 Anhang A",
                source: "iso27001_2022_annex_a",

                version: "2022",
                kind: "active",
              },
              {
                id: TEMPLATE,
                name: "IIA Standards",
                source: "iia_standards_2024",
                version: "2024",
                kind: "template",
              },
            ],
          },
        }),
      );
    }),
  );
  return calls;
}

function renderWithClient(ui: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  intl.locale = "de";
});

describe("buildChecklistImportPayload", () => {
  const base = {
    catalogId: CATALOG,
    language: "de" as const,
    sectionIds: [] as string[],
    entryIds: [] as string[],
    implementationGroup: null,
  };

  it("sends only catalog and language for the whole catalog", () => {
    expect(
      buildChecklistImportPayload({ ...base, mode: "all", entryIds: [R1] }),
    ).toEqual({
      ok: true,
      payload: { catalogId: CATALOG, language: "de" },
    });
  });

  it("sends exactly one selection field per mode", () => {
    expect(
      buildChecklistImportPayload({
        ...base,
        mode: "sections",
        sectionIds: [S1],
        entryIds: [R1],
      }),
    ).toEqual({
      ok: true,
      payload: { catalogId: CATALOG, language: "de", sectionIds: [S1] },
    });
    expect(
      buildChecklistImportPayload({
        ...base,
        mode: "entries",
        sectionIds: [S1],
        entryIds: [R1],
      }),
    ).toEqual({
      ok: true,
      payload: { catalogId: CATALOG, language: "de", entryIds: [R1] },
    });
    expect(
      buildChecklistImportPayload({
        ...base,
        mode: "ig",
        implementationGroup: "ig2",
      }),
    ).toEqual({
      ok: true,
      payload: {
        catalogId: CATALOG,
        language: "de",
        implementationGroup: "ig2",
      },
    });
  });

  it("refuses what the route would refuse", () => {
    expect(
      buildChecklistImportPayload({ ...base, catalogId: "", mode: "all" }),
    ).toEqual({
      ok: false,
      reason: "noCatalog",
    });
    expect(buildChecklistImportPayload({ ...base, mode: "entries" })).toEqual({
      ok: false,
      reason: "emptySelection",
    });
    expect(
      buildChecklistImportPayload({
        ...base,
        mode: "entries",
        entryIds: Array.from({ length: MAX_IMPORT_SELECTION + 1 }, (_, i) =>
          String(i),
        ),
      }),
    ).toEqual({ ok: false, reason: "tooMany" });
    expect(buildChecklistImportPayload({ ...base, mode: "ig" })).toEqual({
      ok: false,
      reason: "noGroup",
    });
  });
});

describe("ChecklistImportDialog", () => {
  async function chooseCatalog() {
    const select = await screen.findByLabelText(
      "execution.importDialog.framework",
    );
    fireEvent.change(select, { target: { value: CATALOG } });
    await screen.findByText(/execution\.importDialog\.modeAll/);
  }

  it("posts the whole catalog in the interface language by default", async () => {
    intl.locale = "en";
    const calls = stubFetch({
      status: 201,
      body: {
        data: {
          checklist: { id: "cl-1", name: "Annex A" },
          created: 1,
          skipped: 1,
          checklistCreated: true,
        },
      },
    });
    const onImported = vi.fn();
    const onOpenChange = vi.fn();
    renderWithClient(
      <ChecklistImportDialog
        auditId={AUDIT}
        open
        onOpenChange={onOpenChange}
        onImported={onImported}
      />,
    );
    await chooseCatalog();
    // One requirement of two is already in the checklist.
    expect(screen.getByText(/alreadyImported\(\{"count":1\}\)/)).toBeTruthy();

    fireEvent.click(screen.getByText("execution.importDialog.submit"));
    await waitFor(() => expect(onImported).toHaveBeenCalled());

    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toBe(
      `/api/v1/audit-mgmt/audits/${AUDIT}/checklists/import`,
    );
    expect(post.body).toEqual({ catalogId: CATALOG, language: "en" });
    expect(onImported).toHaveBeenCalledWith({
      checklistId: "cl-1",
      checklistName: "Annex A",
      created: 1,
      skipped: 1,
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("posts the chosen requirements in the chosen language", async () => {
    const calls = stubFetch({
      status: 201,
      body: {
        data: {
          checklist: { id: "cl-1", name: "Annex A" },
          created: 1,
          skipped: 0,
          checklistCreated: true,
        },
      },
    });
    const onImported = vi.fn();
    renderWithClient(
      <ChecklistImportDialog
        auditId={AUDIT}
        open
        onOpenChange={vi.fn()}
        onImported={onImported}
      />,
    );
    await chooseCatalog();

    fireEvent.change(screen.getByLabelText("execution.importDialog.language"), {
      target: { value: "en" },
    });
    // Titles follow the chosen language (the entries are fetched again).
    fireEvent.click(
      await screen.findByLabelText(/execution\.importDialog\.modeEntries/),
    );
    fireEvent.click(await screen.findByText("Policies"));
    fireEvent.click(screen.getByText("execution.importDialog.submit"));
    await waitFor(() => expect(onImported).toHaveBeenCalled());

    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toEqual({
      catalogId: CATALOG,
      language: "en",
      entryIds: [R1],
    });
    expect(
      calls.some((c) => c.url.includes(`catalogId=${CATALOG}&language=en`)),
    ).toBe(true);
  });

  it("posts sections and shows the server's refusal instead of closing", async () => {
    const calls = stubFetch({
      status: 422,
      body: { error: "Validation failed" },
    });
    const onImported = vi.fn();
    const onOpenChange = vi.fn();
    renderWithClient(
      <ChecklistImportDialog
        auditId={AUDIT}
        open
        onOpenChange={onOpenChange}
        onImported={onImported}
      />,
    );
    await chooseCatalog();
    fireEvent.click(
      screen.getByLabelText("execution.importDialog.modeSections"),
    );
    fireEvent.click(screen.getByText("Organisatorische Maßnahmen"));
    fireEvent.click(screen.getByText("execution.importDialog.submit"));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("execution.importDialog.submitError");
    // [OP-506] The page's own sentence, never the server's text.
    expect(alert.textContent).not.toContain("Validation failed");
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({
      catalogId: CATALOG,
      language: "de",
      sectionIds: [S1],
    });
    expect(onImported).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it("does not post an empty selection", async () => {
    const calls = stubFetch({ status: 201, body: {} });
    renderWithClient(
      <ChecklistImportDialog
        auditId={AUDIT}
        open
        onOpenChange={vi.fn()}
        onImported={vi.fn()}
      />,
    );
    await chooseCatalog();
    fireEvent.click(
      screen.getByLabelText(/execution\.importDialog\.modeEntries/),
    );
    fireEvent.click(screen.getByText("execution.importDialog.submit"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("invalid.emptySelection");
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });
});

describe("ChecklistAddItemDialog", () => {
  it("leaves empty optional fields out of the body", () => {
    expect(
      buildChecklistItemPayload({
        question: "  Q?  ",
        expectedEvidence: " ",
        criterionReference: "",
      }),
    ).toEqual({ question: "Q?" });
    expect(
      buildChecklistItemPayload({
        question: "",
        expectedEvidence: "x",
        criterionReference: "y",
      }),
    ).toBeNull();
  });

  it("posts the item to the checklist and reports success", async () => {
    const calls: Call[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({
          url,
          method: init?.method ?? "GET",
          body: JSON.parse(String(init?.body)),
        });
        return new Response(JSON.stringify({ data: { id: "item-1" } }), {
          status: 201,
        });
      }),
    );
    const onCreated = vi.fn();
    render(
      <ChecklistAddItemDialog
        auditId={AUDIT}
        checklistId="cl-1"
        open
        onOpenChange={vi.fn()}
        onCreated={onCreated}
      />,
    );
    fireEvent.change(screen.getByLabelText("execution.addItem.question"), {
      target: { value: "Werden Zugriffe quartalsweise überprüft?" },
    });
    fireEvent.change(screen.getByLabelText("execution.evaluate.criterion"), {
      target: { value: "A.5.18" },
    });
    fireEvent.click(screen.getByText("save"));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(calls[0]).toEqual({
      url: `/api/v1/audit-mgmt/audits/${AUDIT}/checklists/cl-1/items`,
      method: "POST",
      body: {
        question: "Werden Zugriffe quartalsweise überprüft?",
        criterionReference: "A.5.18",
      },
    });
  });
});

describe("ChecklistImportDialog framework names (OP-527)", () => {
  for (const [locale, annexA] of [
    ["de", "ISO/IEC 27001:2022 Anhang A · 2022"],
    ["en", "ISO/IEC 27001:2022 Annex A · 2022"],
  ] as const) {
    it(`lists the frameworks in the interface language (${locale})`, async () => {
      intl.locale = locale;
      stubFetch({ status: 201, body: {} });
      renderWithClient(
        <ChecklistImportDialog
          auditId={AUDIT}
          open
          onOpenChange={vi.fn()}
          onImported={vi.fn()}
        />,
      );
      expect(await screen.findByText(annexA)).toBeTruthy();
      // A catalog without a German name keeps its English one.
      expect(screen.getByText("IIA Standards · 2024")).toBeTruthy();
    });
  }
});
