// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => "en",
}));

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

const ROW = {
  id: "55555555-5555-5555-5555-555555555555",
  status: "verified",
  email: "colleague@example.test",
  fullName: "A Colleague",
  company: "A Company",
  note: null,
  orgId: null,
  userId: null,
  decidedAt: null,
  rejectReason: null,
  createdAt: "2026-10-10T00:00:00Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  fetchMock.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ data: [ROW] }),
  });
});

describe("/settings/registrations", () => {
  it("lists a waiting request", async () => {
    const { default: Page } =
      await import("@/app/(dashboard)/settings/registrations/page");
    render(<Page />);
    await waitFor(() =>
      expect(screen.getByText("colleague@example.test")).toBeTruthy(),
    );
    expect(screen.getByText("A Company")).toBeTruthy();
  });

  it("approves and refreshes", async () => {
    const { default: Page } =
      await import("@/app/(dashboard)/settings/registrations/page");
    render(<Page />);
    await waitFor(() =>
      expect(screen.getByText("colleague@example.test")).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole("button", { name: "approve" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/v1/registrations/${ROW.id}/approve`,
        expect.objectContaining({ method: "POST" }),
      ),
    );
  });

  it("shows nothing but the empty line when the queue is empty", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: [] }),
    });
    const { default: Page } =
      await import("@/app/(dashboard)/settings/registrations/page");
    render(<Page />);
    await waitFor(() => expect(screen.getByText("queueEmpty")).toBeTruthy());
  });
});
