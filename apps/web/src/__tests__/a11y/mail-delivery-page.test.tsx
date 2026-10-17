// @vitest-environment jsdom
//
// [OP-281 / Task 15] a11y gate for the mail delivery admin page.
//
// Renders the page with a mocked `useQuery` returning two rows — one `sent`,
// one `failed` — and runs axe over the mounted tree. Modelled on
// `components-axe.test.tsx`: same ResizeObserver/PointerCapture stubs (Radix
// Dialog needs them for measurement) and the same `color-contrast: disabled`
// rationale (jsdom resolves neither layout nor CSS custom properties; that
// axis is covered separately by `theme-contrast.test.ts`).

import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import axe from "axe-core";

vi.mock("next-intl", () => ({
  useTranslations: () => {
    const t = (key: string) => key;
    t.rich = (key: string) => key;
    t.raw = (key: string) => key;
    return t;
  },
  useLocale: () => "de",
}));

vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data: { user: { id: "u-1", name: "Tester", roles: [{ role: "admin" }] } },
    status: "authenticated",
  }),
}));

const ROWS = [
  {
    id: "d-1",
    createdAt: "2026-09-10T08:00:00.000Z",
    status: "sent",
    priority: 30,
    templateKey: "welcome_email",
    toAddress: "sent-user@example.com",
    attemptCount: 1,
    nextAttemptAt: "2026-09-10T08:00:00.000Z",
    providerMessageId: "prov-msg-1",
    failureReason: null,
    deliveredAt: "2026-09-10T08:01:00.000Z",
    bouncedAt: null,
  },
  {
    id: "d-2",
    createdAt: "2026-09-11T09:00:00.000Z",
    status: "failed",
    priority: 50,
    templateKey: "password_reset",
    toAddress: "failed-user@example.com",
    attemptCount: 3,
    nextAttemptAt: "2026-09-11T09:05:00.000Z",
    providerMessageId: null,
    failureReason: "hard_bounce",
    deliveredAt: null,
    bouncedAt: "2026-09-11T09:04:00.000Z",
  },
];

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: ROWS,
    isPending: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));

// jsdom implements neither ResizeObserver nor PointerEvent capture, both of
// which Radix uses for measurement (the details/confirm dialogs on this page
// are Radix `Dialog`s). Stubbing them is an environment gap, not a
// relaxation of the audit.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver =
  ResizeObserverStub;
if (!Element.prototype.hasPointerCapture)
  Element.prototype.hasPointerCapture = () => false;
if (!Element.prototype.setPointerCapture)
  Element.prototype.setPointerCapture = () => {};
if (!Element.prototype.releasePointerCapture)
  Element.prototype.releasePointerCapture = () => {};

import MailDeliveryPage from "@/app/(dashboard)/settings/notifications/delivery/page";

const IMPACT_FAIL = new Set(["critical", "serious"]);

async function auditContainer(container: HTMLElement) {
  const results = await axe.run(container, {
    rules: {
      "color-contrast": { enabled: false },
      region: { enabled: false },
      "page-has-heading-one": { enabled: false },
      "landmark-one-main": { enabled: false },
      bypass: { enabled: false },
      "html-has-lang": { enabled: false },
      "document-title": { enabled: false },
    },
  });
  const blocking = results.violations.filter((v) =>
    IMPACT_FAIL.has(v.impact ?? ""),
  );
  const advisory = results.violations.filter(
    (v) => !IMPACT_FAIL.has(v.impact ?? ""),
  );
  if (advisory.length) {
    console.warn(
      "[a11y] non-blocking findings:",
      advisory.map((v) => `${v.id} (${v.impact})`).join(", "),
    );
  }
  return blocking.map((v) => ({
    id: v.id,
    impact: v.impact,
    nodes: v.nodes.map((n) => n.html).slice(0, 3),
  }));
}

afterEach(cleanup);

describe("axe: mail delivery admin page (OP-281 / Task 15)", () => {
  it("renders a sent row and a failed row with no critical/serious violations", async () => {
    const { container, getByText } = render(<MailDeliveryPage />);

    // Both statuses are actually on the page — proves the mocked data made
    // it through the fetch-on-mount idiom, not just an empty-state render.
    expect(getByText("sent-user@example.com")).toBeTruthy();
    expect(getByText("failed-user@example.com")).toBeTruthy();

    expect(await auditContainer(container)).toEqual([]);
  });
});
