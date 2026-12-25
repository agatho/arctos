// @vitest-environment jsdom
// [OP-507] A clarification request rotates the portal token. The old link
// answered 401, the questionnaire page showed only "could not be loaded" and
// the completion page thanked the vendor for a submission whatever the
// server said. Each answer now leads to the page that explains it.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useParams: () => ({ token: "tok" }),
  useRouter: () => ({ replace, push: vi.fn() }),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "de",
  useTranslations: () => (key: string) => key,
}));

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

function answer(status: number, body: unknown = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  replace.mockReset();
  fetchMock.mockReset();
});

describe("questionnaire page", () => {
  it("sends an unknown token to the invalid-link page", async () => {
    fetchMock.mockResolvedValue(
      answer(401, { error: "Invalid or expired token" }),
    );
    const { default: Page } = await import("@/app/(portal)/dd/[token]/page");
    render(<Page />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/dd/invalid"));
  });
});

describe("completion page", () => {
  it.each([
    [401, "/dd/invalid"],
    [403, "/dd/expired"],
    [410, "/dd/expired"],
  ])("answers %i with %s", async (status, target) => {
    fetchMock.mockResolvedValue(answer(status));
    const { default: Page } =
      await import("@/app/(portal)/dd/[token]/complete/page");
    const { queryByText } = render(<Page />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith(target));
    expect(queryByText("complete")).toBeNull();
  });

  it("returns a reopened questionnaire to the form", async () => {
    fetchMock.mockResolvedValue(
      answer(200, { data: { status: "in_progress" } }),
    );
    const { default: Page } =
      await import("@/app/(portal)/dd/[token]/complete/page");
    const { queryByText } = render(<Page />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/dd/tok"));
    expect(queryByText("complete")).toBeNull();
  });

  it("confirms a submitted questionnaire", async () => {
    fetchMock.mockResolvedValue(
      answer(200, {
        data: { status: "submitted", templateName: "Security" },
      }),
    );
    const { default: Page } =
      await import("@/app/(portal)/dd/[token]/complete/page");
    const { findByText } = render(<Page />);
    expect(await findByText("complete")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });
});
