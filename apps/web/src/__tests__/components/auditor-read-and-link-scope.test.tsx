// @vitest-environment jsdom
//
// [OP-523] The auditor (third line) in the interface:
//   - linking documents: the dialog offers an auditor-only user the audit
//     record types alone, and removal only of links to audit records; the
//     record panels offer linking on audit records only;
//   - policy distributions, risk appetite and the access log are readable
//     (navigation), but the write buttons stay with the roles the routes
//     admit.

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
import type { DocumentEntityLink } from "@grc/shared";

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

const session = vi.hoisted(() => ({ roles: ["auditor"] as string[] }));
vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data: {
      user: {
        currentOrgId: "org-1",
        roles: session.roles.map((role) => ({ orgId: "org-1", role })),
      },
    },
  }),
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "dist-1" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/policies/distributions",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => null,
}));

type Handler = (
  url: string,
  init?: RequestInit,
) => Response | undefined | Promise<Response | undefined>;
let handler: Handler = () => undefined;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const custom = await handler(String(input), init);
    if (custom) return custom;
    return json({ data: [] });
  },
);

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  handler = () => undefined;
  session.roles = ["auditor"];
});
afterEach(cleanup);

function withQuery(node: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return <QueryClientProvider client={client}>{node}</QueryClientProvider>;
}

const AUDIT_ID = "11111111-2222-4333-8444-555555555555";

// [OP-530] The links carry the record title and whether the current user may
// remove them, both from GET /documents/:id/entity-links.
const LINKS: DocumentEntityLink[] = [
  {
    id: "link-risk",
    orgId: "org-1",
    documentId: "doc-1",
    entityType: "risk",
    entityId: "aaaaaaaa-0000-4000-8000-000000000001",
    createdAt: "2026-10-01T10:00:00.000Z",
    entityTitle: "Supplier outage",
    removable: false,
  },
  {
    id: "link-audit",
    orgId: "org-1",
    documentId: "doc-1",
    entityType: "audit",
    entityId: "aaaaaaaa-0000-4000-8000-000000000002",
    createdAt: "2026-10-01T10:00:00.000Z",
    entityTitle: "ISMS audit 2026",
    removable: true,
  },
  {
    id: "link-control-finding",
    orgId: "org-1",
    documentId: "doc-1",
    entityType: "finding",
    entityId: "aaaaaaaa-0000-4000-8000-000000000003",
    createdAt: "2026-10-01T10:00:00.000Z",
    entityTitle: "Control test gap",
    removable: false,
  },
  {
    id: "link-deleted",
    orgId: "org-1",
    documentId: "doc-1",
    entityType: "control",
    entityId: "aaaaaaaa-0000-4000-8000-000000000004",
    createdAt: "2026-10-01T10:00:00.000Z",
    entityTitle: null,
    removable: false,
  },
];

const TARGETS = [
  { id: AUDIT_ID, title: "Opening checklist", auditTitle: "ISMS audit 2026" },
  {
    id: "11111111-2222-4333-8444-666666666666",
    title: "Closing checklist",
    auditTitle: "ISMS audit 2026",
  },
];

const isTargets = (url: string) =>
  url.startsWith("/api/v1/documents/link-targets?");

async function renderLinksTab(links: DocumentEntityLink[] = LINKS) {
  const { DocumentEntityLinksTab } =
    await import("@/components/documents/document-entity-links-tab");
  const onChanged = vi.fn();
  render(
    withQuery(
      <DocumentEntityLinksTab
        docId="doc-1"
        links={links}
        emptyText="empty"
        onChanged={onChanged}
      />,
    ),
  );
  return { onChanged };
}

const optionValues = () =>
  Array.from((screen.getByRole("combobox") as HTMLSelectElement).options).map(
    (o) => o.value,
  );

const targetCalls = () =>
  fetchMock.mock.calls
    .map(([u]) => String(u))
    .filter(isTargets)
    .map((u) => new URL(u, "http://localhost").searchParams);

const saveButton = () =>
  screen
    .getByText("documentSignature.entityLinks.save")
    .closest("button") as HTMLButtonElement;

describe("document links: the auditor links to audit records only", () => {
  it("offers an auditor only the audit record types", async () => {
    await renderLinksTab();
    fireEvent.click(screen.getByText("documentSignature.entityLinks.add"));
    expect(optionValues()).toEqual([
      "audit",
      "audit_checklist",
      "audit_evidence",
      "finding",
    ]);
    expect(
      screen.getByText("documentSignature.entityLinks.auditorHint"),
    ).toBeTruthy();
  });

  it("offers a linking role every record type and no hint", async () => {
    session.roles = ["risk_manager"];
    await renderLinksTab();
    fireEvent.click(screen.getByText("documentSignature.entityLinks.add"));
    expect(optionValues()).toContain("risk");
    expect(optionValues()).toContain("audit_evidence");
    expect(
      screen.queryByText("documentSignature.entityLinks.auditorHint"),
    ).toBeNull();
  });

  it("shows the linked records by title, not by id", async () => {
    await renderLinksTab();
    expect(screen.getByText("Supplier outage")).toBeTruthy();
    expect(screen.getByText("ISMS audit 2026")).toBeTruthy();
    expect(
      screen.getByText("documentSignature.entityLinks.recordUnavailable"),
    ).toBeTruthy();
    expect(screen.queryByText(/aaaaaaaa/)).toBeNull();
  });

  it("searches the records of the chosen type and posts the picked one", async () => {
    handler = (url) => (isTargets(url) ? json({ data: TARGETS }) : undefined);
    const { onChanged } = await renderLinksTab([]);
    fireEvent.click(screen.getByText("documentSignature.entityLinks.add"));
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "audit_checklist" },
    });
    fireEvent.change(
      screen.getByPlaceholderText(
        "documentSignature.entityLinks.searchPlaceholder",
      ),
      { target: { value: "check" } },
    );
    await waitFor(() =>
      expect(
        targetCalls().some(
          (p) =>
            p.get("entityType") === "audit_checklist" &&
            p.get("search") === "check",
        ),
      ).toBe(true),
    );
    expect(saveButton().disabled).toBe(true);
    const option = await screen.findByText("Opening checklist");
    expect(
      screen.getAllByText(
        'documentSignature.entityLinks.inAudit({"title":"ISMS audit 2026"})',
      ),
    ).toHaveLength(2);
    fireEvent.click(option);
    expect(
      screen
        .getAllByRole("option")
        .find((o) => o.getAttribute("aria-selected") === "true")?.textContent,
    ).toContain("Opening checklist");
    expect(saveButton().disabled).toBe(false);
    fireEvent.click(saveButton());
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    const post = fetchMock.mock.calls.find(
      ([, init]) => init?.method === "POST",
    )!;
    expect(String(post[0])).toBe("/api/v1/documents/doc-1/entity-links");
    expect(JSON.parse(String(post[1]?.body))).toEqual({
      documentId: "doc-1",
      entityType: "audit_checklist",
      entityId: AUDIT_ID,
    });
  });

  it("forgets the picked record when the record type changes", async () => {
    handler = (url) => (isTargets(url) ? json({ data: TARGETS }) : undefined);
    await renderLinksTab([]);
    fireEvent.click(screen.getByText("documentSignature.entityLinks.add"));
    fireEvent.click(await screen.findByText("Opening checklist"));
    expect(saveButton().disabled).toBe(false);
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "audit_evidence" },
    });
    expect(saveButton().disabled).toBe(true);
  });

  it("shows an error, not an empty list, when the records cannot be loaded", async () => {
    handler = (url) => (isTargets(url) ? json({ error: "x" }, 500) : undefined);
    await renderLinksTab([]);
    fireEvent.click(screen.getByText("documentSignature.entityLinks.add"));
    expect(
      await screen.findByText("documentSignature.entityLinks.targetsFailed"),
    ).toBeTruthy();
    expect(
      screen.queryByText("documentSignature.entityLinks.noResults"),
    ).toBeNull();
  });

  it("shows the refusal of the route translated", async () => {
    handler = (url, init) => {
      if (isTargets(url)) return json({ data: TARGETS });
      return init?.method === "POST"
        ? json(
            { error: "x", detailCode: "auditor_link_audit_records_only" },
            403,
          )
        : undefined;
    };
    await renderLinksTab([]);
    fireEvent.click(screen.getByText("documentSignature.entityLinks.add"));
    fireEvent.click(await screen.findByText("Opening checklist"));
    fireEvent.click(saveButton());
    expect(
      await screen.findByText(
        "apiErrors.details.auditor_link_audit_records_only",
      ),
    ).toBeTruthy();
  });

  it("offers removal only where the server reports the link removable", async () => {
    await renderLinksTab();
    const remove = screen.getAllByLabelText(
      "documentSignature.entityLinks.remove",
    );
    // The finding from a control test is not removable for the auditor,
    // although `finding` is one of the auditor's record types.
    expect(remove).toHaveLength(1);
    fireEvent.click(remove[0]!);
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          ([u, init]) =>
            String(u) === "/api/v1/documents/doc-1/entity-links/link-audit" &&
            init?.method === "DELETE",
        ),
      ).toBe(true),
    );
  });

  it("offers a viewer neither linking nor removal", async () => {
    session.roles = ["viewer"];
    await renderLinksTab(LINKS.map((l) => ({ ...l, removable: false })));
    expect(screen.queryByText("documentSignature.entityLinks.add")).toBeNull();
    expect(
      screen.queryAllByLabelText("documentSignature.entityLinks.remove"),
    ).toHaveLength(0);
  });
});

describe("record document panel: linking on audit records only", () => {
  it("offers an auditor no attach button on a risk", async () => {
    const { EntityDocumentsPanel } =
      await import("@/components/documents/entity-documents-panel");
    render(
      withQuery(<EntityDocumentsPanel entityType="risk" entityId="r-1" />),
    );
    await screen.findByText("documents.noLinkedDocuments");
    expect(screen.queryByText("documents.attachDocument")).toBeNull();
  });

  it("offers an auditor the attach button on an audit", async () => {
    const { EntityDocumentsPanel } =
      await import("@/components/documents/entity-documents-panel");
    render(
      withQuery(<EntityDocumentsPanel entityType="audit" entityId="a-1" />),
    );
    expect(await screen.findByText("documents.attachDocument")).toBeTruthy();
  });
});

const DISTRIBUTION = {
  id: "dist-1",
  title: "Acceptable use",
  documentTitle: "Acceptable use policy",
  documentVersion: 2,
  deadline: "2026-12-01T00:00:00.000Z",
  isMandatory: true,
  status: "draft",
  complianceRate: 0,
  totalRecipients: 4,
  acknowledged: 0,
  pending: 4,
  overdue: 1,
  failedQuiz: 0,
};

describe("policy distributions: the auditor reads, the managers act", () => {
  it("hides the create button from the auditor", async () => {
    const { default: Page } =
      await import("@/app/(dashboard)/policies/distributions/page");
    render(withQuery(<Page />));
    await screen.findByText("policies.distributions.title");
    expect(screen.queryByText("policies.distributions.create")).toBeNull();
  });

  it("shows the create button to the DPO", async () => {
    session.roles = ["dpo"];
    const { default: Page } =
      await import("@/app/(dashboard)/policies/distributions/page");
    render(withQuery(<Page />));
    expect(
      await screen.findByText("policies.distributions.create"),
    ).toBeTruthy();
  });

  it("offers the auditor the export but no activation or reminders", async () => {
    handler = (url) =>
      url.endsWith("/api/v1/policies/distributions/dist-1")
        ? json({ data: DISTRIBUTION })
        : undefined;
    const { default: Page } =
      await import("@/app/(dashboard)/policies/distributions/[id]/page");
    render(withQuery(<Page />));
    await screen.findByText("Acceptable use");
    expect(screen.getByText("policies.distribution.exportPdf")).toBeTruthy();
    expect(screen.queryByText("policies.distribution.activate")).toBeNull();
    expect(
      screen.queryByText("policies.distribution.sendReminders"),
    ).toBeNull();
  });

  it("offers the risk manager activation and reminders", async () => {
    session.roles = ["risk_manager"];
    handler = (url) =>
      url.endsWith("/api/v1/policies/distributions/dist-1")
        ? json({ data: DISTRIBUTION })
        : undefined;
    const { default: Page } =
      await import("@/app/(dashboard)/policies/distributions/[id]/page");
    render(withQuery(<Page />));
    expect(
      await screen.findByText("policies.distribution.activate"),
    ).toBeTruthy();
    expect(
      screen.getByText("policies.distribution.sendReminders"),
    ).toBeTruthy();
  });
});

describe("navigation: the auditor's read-only entries", () => {
  it("lists risk appetite, policy distributions and the access log for the auditor", async () => {
    const { NAV_GROUPS, NAV_GROUPS_CONDENSED, navItems } =
      await import("@/components/layout/nav-config");
    const all = [
      ...NAV_GROUPS.flatMap((g) => g.items),
      ...NAV_GROUPS_CONDENSED.flatMap((g) => g.items),
      ...navItems,
    ];
    for (const href of [
      "/erm/risk-appetite",
      "/policies/distributions",
      "/access-log",
    ]) {
      const entries = all.filter((i) => i.href === href);
      expect(entries.length, href).toBeGreaterThan(0);
      for (const entry of entries) {
        expect(entry.roles, href).toContain("auditor");
      }
    }
  });
});
