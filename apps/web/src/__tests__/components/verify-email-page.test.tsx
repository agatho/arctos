// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

beforeEach(() => vi.clearAllMocks());

describe("/verify-email/[token]", () => {
  it("posts the token and reports success", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 204 });
    const { default: VerifyEmailPage } =
      await import("@/app/verify-email/[token]/page");
    render(<VerifyEmailPage params={Promise.resolve({ token: "raw" })} />);
    await waitFor(() => expect(screen.getByText("verifyDone")).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/verify-email",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("reports a spent link without blaming the visitor", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 410 });
    const { default: VerifyEmailPage } =
      await import("@/app/verify-email/[token]/page");
    render(<VerifyEmailPage params={Promise.resolve({ token: "raw" })} />);
    await waitFor(() => expect(screen.getByText("verifyInvalid")).toBeTruthy());
  });

  // Review Focus 1, at the UI: a prefetch or a double click must not show an
  // error to someone whose address really was verified.
  it("posts exactly once when mounted twice in a row", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 204 });
    const { default: VerifyEmailPage } =
      await import("@/app/verify-email/[token]/page");
    const view = render(
      <VerifyEmailPage params={Promise.resolve({ token: "raw" })} />,
    );
    await waitFor(() => expect(screen.getByText("verifyDone")).toBeTruthy());
    view.rerender(
      <VerifyEmailPage params={Promise.resolve({ token: "raw" })} />,
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });
});
