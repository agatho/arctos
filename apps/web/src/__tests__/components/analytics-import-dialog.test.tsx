// @vitest-environment jsdom
//
// [OP-517] "New import" on the audit data analytics page was a button
// without a handler, so no dataset ever reached the analyses. A CSV file is
// now read in the browser, typed per column and posted to
// /api/v1/audit-mgmt/analytics/imports; a role the route refuses gets no
// button.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import React from "react";

vi.mock("next-intl", () => ({
  useTranslations:
    (ns?: string) => (key: string, params?: Record<string, unknown>) => {
      const full = ns ? `${ns}.${key}` : key;
      return params ? `${full}(${JSON.stringify(params)})` : full;
    },
  useLocale: () => "de",
}));

const session = vi.hoisted(() => ({ role: "auditor" }));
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

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

import { NewAnalyticsImportButton } from "@/components/audit/analytics-import-dialog";

const fetchMock = vi.fn(
  async (_input: RequestInfo | URL, _init?: RequestInit) =>
    new Response(JSON.stringify({ data: { id: "imp-1" } }), { status: 201 }),
);

beforeEach(() => {
  session.role = "auditor";
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
});
afterEach(cleanup);

describe("new analytics import", () => {
  it("posts the typed columns and rows of the CSV file", async () => {
    const onCreated = vi.fn();
    render(<NewAnalyticsImportButton onCreated={onCreated} />);
    fireEvent.click(
      screen.getByRole("button", { name: "analytics.newImport" }),
    );

    const csv =
      "booked,amount,vendor\n" +
      "2026-01-05,1200.50,Alpha\n" +
      '2026-01-06,"1.234,56",Beta\n';
    const file = new File([csv], "ledger.csv", { type: "text/csv" });
    fireEvent.change(screen.getByLabelText(/^analytics\.importForm\.file/), {
      target: { files: [file] },
    });
    await screen.findByText(
      'analytics.importForm.summary({"rows":2,"columns":3})',
    );
    fireEvent.click(
      screen.getByRole("button", { name: "analytics.importForm.submit" }),
    );

    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("/api/v1/audit-mgmt/analytics/imports");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init!.body))).toEqual({
      name: "ledger",
      fileName: "ledger.csv",
      rowCount: 2,
      schemaJson: [
        {
          columnName: "booked",
          dataType: "date",
          sampleValues: ["2026-01-05", "2026-01-06"],
        },
        {
          columnName: "amount",
          dataType: "number",
          sampleValues: ["1200.50", "1.234,56"],
        },
        {
          columnName: "vendor",
          dataType: "text",
          sampleValues: ["Alpha", "Beta"],
        },
      ],
      dataJson: [
        { booked: "2026-01-05", amount: 1200.5, vendor: "Alpha" },
        { booked: "2026-01-06", amount: 1234.56, vendor: "Beta" },
      ],
    });
  });

  it("is not offered to a role the route refuses", () => {
    session.role = "control_owner";
    render(<NewAnalyticsImportButton onCreated={vi.fn()} />);
    expect(
      screen.queryByRole("button", { name: "analytics.newImport" }),
    ).toBeNull();
  });
});
