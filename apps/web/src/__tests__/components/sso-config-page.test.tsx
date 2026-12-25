// @vitest-environment jsdom
//
// [OP-249] The "active" switch of the SSO configuration
// (apps/web/src/app/(dashboard)/admin/sso/page.tsx) used to remount the form
// via `fetchConfig()` and in doing so discarded every not-yet-saved input of
// the administrator. The owner's decision: unsaved input is preserved. This
// test pins that down — type, toggle, and what was typed must still be there.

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

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
  }),
}));

import SsoConfigPage from "@/app/(dashboard)/admin/sso/page";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

function withQuery(children: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const SERVER_CONFIG = {
  id: "sso-1",
  provider: "saml" as const,
  displayName: "Konzern-IdP",
  samlMetadataUrl: "https://idp.example.com/metadata.xml",
  samlEntityId: "urn:idp:example",
  samlSsoUrl: "https://idp.example.com/sso",
  samlCertificate: "MIICxSERVER",
  samlAttributeMapping: null,
  oidcDiscoveryUrl: null,
  oidcClientId: null,
  oidcClientSecret: null,
  oidcScopes: null,
  oidcClaimMapping: null,
  isActive: true,
  enforceSSO: false,
  defaultRole: "viewer",
  groupRoleMapping: {},
  autoProvision: true,
};

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  // The mock behaves like the real endpoint: the PUT updates `isActive`, a
  // later GET returns the updated state. Only this way does the old version
  // fail on the assertion that matters — the lost input — and not already on
  // the state of the switch.
  let serverActive = SERVER_CONFIG.isActive;
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      const body = JSON.parse(String(init.body)) as { isActive?: boolean };
      if (typeof body.isActive === "boolean") serverActive = body.isActive;
      return { ok: true, json: async () => ({ data: null }) };
    }
    return {
      ok: true,
      json: async () => ({
        data: { ...SERVER_CONFIG, isActive: serverActive },
      }),
    };
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function displayNameInput(): HTMLInputElement {
  return screen.getByPlaceholderText(
    "identity.displayNamePlaceholder",
  ) as HTMLInputElement;
}

function entityIdInput(): HTMLInputElement {
  // The entity ID field carries no label attribute; it is the text field
  // below the heading "identity.entityId".
  const inputs = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[type="text"]'),
  );
  const found = inputs.find((i) => i.value.startsWith("urn:idp"));
  if (!found) throw new Error("entityId input not found");
  return found;
}

describe("SSO configuration page — active toggle (OP-249)", () => {
  it("keeps unsaved input in the other fields when 'active' is toggled", async () => {
    render(withQuery(<SsoConfigPage />));

    // The form is seeded with the server state.
    await waitFor(() => {
      expect(displayNameInput().value).toBe("Konzern-IdP");
    });

    // The administrator changes two fields without saving.
    fireEvent.change(displayNameInput(), {
      target: { value: "Meridian Azure AD" },
    });
    fireEvent.change(entityIdInput(), {
      target: { value: "urn:idp:Meridian-neu" },
    });
    expect(displayNameInput().value).toBe("Meridian Azure AD");
    expect(entityIdInput().value).toBe("urn:idp:Meridian-neu");

    // ... and then toggles "active".
    const activeSwitch = screen.getAllByRole("switch")[0];
    expect(activeSwitch.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(activeSwitch);

    // The toggle is still persisted.
    await waitFor(() => {
      const put = fetchMock.mock.calls.find(
        (c) => (c[1] as RequestInit | undefined)?.method === "PUT",
      );
      expect(put).toBeTruthy();
      expect(String((put?.[1] as RequestInit).body)).toBe(
        JSON.stringify({ isActive: false }),
      );
    });

    // ... and the switch shows the new state.
    await waitFor(() => {
      expect(
        screen.getAllByRole("switch")[0].getAttribute("aria-checked"),
      ).toBe("false");
    });
    expect(screen.getByText("identity.inactive")).toBeTruthy();

    // Core of OP-249: the unsaved input is still there.
    expect(displayNameInput().value).toBe("Meridian Azure AD");
    expect(entityIdInput().value).toBe("urn:idp:Meridian-neu");
  });

  it("still seeds every field from the server on a fresh mount", async () => {
    render(withQuery(<SsoConfigPage />));

    await waitFor(() => {
      expect(displayNameInput().value).toBe("Konzern-IdP");
    });
    expect(entityIdInput().value).toBe("urn:idp:example");
    expect(screen.getByText("identity.active")).toBeTruthy();
  });
});
