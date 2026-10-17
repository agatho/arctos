// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

beforeEach(() => {
  vi.clearAllMocks();
  fetchMock.mockResolvedValue({
    ok: true,
    status: 202,
    json: async () => ({ data: { accepted: true } }),
  });
});

describe("/register", () => {
  it("posts the form and shows the acknowledgement", async () => {
    const { default: RegisterPage } =
      await import("@/app/(auth)/register/page");
    render(<RegisterPage />);

    fireEvent.change(screen.getByLabelText("fullName"), {
      target: { value: "A Colleague" },
    });
    fireEvent.change(screen.getByLabelText("email"), {
      target: { value: "c@example.test" },
    });
    fireEvent.change(screen.getByLabelText("company"), {
      target: { value: "A Company" },
    });
    fireEvent.click(screen.getByRole("button", { name: "submit" }));

    await waitFor(() => {
      expect(screen.getByText("acknowledged")).toBeTruthy();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/register",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("shows the same acknowledgement when the server refuses the address", async () => {
    // The endpoint answers 202 either way; the page must not branch on it.
    const { default: RegisterPage } =
      await import("@/app/(auth)/register/page");
    render(<RegisterPage />);
    fireEvent.change(screen.getByLabelText("fullName"), {
      target: { value: "A Colleague" },
    });
    fireEvent.change(screen.getByLabelText("email"), {
      target: { value: "known@example.test" },
    });
    fireEvent.change(screen.getByLabelText("company"), {
      target: { value: "A Company" },
    });
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    await waitFor(() => {
      expect(screen.getByText("acknowledged")).toBeTruthy();
    });
  });
});
