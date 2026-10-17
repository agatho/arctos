import { describe, it, expect, vi, beforeEach } from "vitest";

// [OP-326] `cookies()` was the only input this resolver had, so every case
// was expressed by what the cookie store does -- including throwing, which is
// a real state outside a request scope and not a hypothetical.
//
// [OP-341] `headers()` is the second input, and it has the same two failure
// shapes: absent (no `Accept-Language`) and throwing (no request scope). Both
// are steerable here, and the combinations matter -- a cookie that throws
// must not take the header down with it.
let cookieValue: string | undefined;
let cookiesThrows = false;
let acceptLanguage: string | undefined;
let headersThrows = false;

vi.mock("next/headers", () => ({
  cookies: async () => {
    if (cookiesThrows) throw new Error("called outside a request scope");
    return {
      get: (name: string) =>
        name === "NEXT_LOCALE" && cookieValue !== undefined
          ? { value: cookieValue }
          : undefined,
    };
  },
  headers: async () => {
    if (headersThrows) throw new Error("called outside a request scope");
    return {
      get: (name: string) =>
        name === "accept-language" && acceptLanguage !== undefined
          ? acceptLanguage
          : null,
    };
  },
}));

describe("readRequestLocale", () => {
  beforeEach(() => {
    cookieValue = undefined;
    cookiesThrows = false;
    acceptLanguage = undefined;
    headersThrows = false;
    vi.resetModules();
  });

  it("returns the locale the visitor is actually being served", async () => {
    const { readRequestLocale } = await import("@/lib/request-locale");
    cookieValue = "en";
    expect(await readRequestLocale()).toBe("en");
    cookieValue = "de";
    expect(await readRequestLocale()).toBe("de");
  });

  it("honours a region variant in the cookie", async () => {
    const { readRequestLocale } = await import("@/lib/request-locale");
    cookieValue = "de-AT";
    expect(await readRequestLocale()).toBe("de");
  });

  it("prefers the cookie over the browser's header", async () => {
    // The cookie is a choice this person made; the header is how their
    // browser was installed. A visitor who switched the interface to German
    // on an English machine must stay in German.
    const { readRequestLocale } = await import("@/lib/request-locale");
    cookieValue = "de";
    acceptLanguage = "en-US,en;q=0.9";
    expect(await readRequestLocale()).toBe("de");
  });

  it("reads Accept-Language when no cookie has been set", async () => {
    // [OP-341] This is the case the portals live in: a supplier, a
    // whistleblower or a trust-centre visitor never logs in, so no cookie
    // exists until they find the switcher. They used to be served the
    // platform default whatever their browser asked for.
    const { readRequestLocale } = await import("@/lib/request-locale");
    acceptLanguage = "de-AT,de;q=0.9,en;q=0.8";
    expect(await readRequestLocale()).toBe("de");
  });

  it("serves the best supported language from the header, not the first", async () => {
    const { readRequestLocale } = await import("@/lib/request-locale");
    acceptLanguage = "fr-FR,fr;q=0.9,en;q=0.7";
    expect(await readRequestLocale()).toBe("en");
  });

  it("falls through to the header when the cookie holds something unsupported", async () => {
    // Whatever wrote that value is not the locale switcher. Trusting it would
    // hand an arbitrary string to the mail layer as a template lookup key --
    // but discarding the request's own header along with it would punish the
    // visitor for it.
    const { readRequestLocale } = await import("@/lib/request-locale");
    cookieValue = "fr";
    acceptLanguage = "de";
    expect(await readRequestLocale()).toBe("de");
    cookieValue = "";
    expect(await readRequestLocale()).toBe("de");
  });

  it("falls back to the platform default when nothing says anything", async () => {
    const { DEFAULT_LOCALE } = await import("@grc/shared/locales");
    const { readRequestLocale } = await import("@/lib/request-locale");
    expect(await readRequestLocale()).toBe("en");
    expect(DEFAULT_LOCALE).toBe("en");
  });

  it("falls back to the default when the header offers nothing we serve", async () => {
    const { readRequestLocale } = await import("@/lib/request-locale");
    acceptLanguage = "ja,ko;q=0.8";
    expect(await readRequestLocale()).toBe("en");
  });

  it("still reads the header when there is no cookie scope", async () => {
    const { readRequestLocale } = await import("@/lib/request-locale");
    cookiesThrows = true;
    acceptLanguage = "de";
    await expect(readRequestLocale()).resolves.toBe("de");
  });

  it("falls back instead of throwing when there is no request scope at all", async () => {
    const { readRequestLocale } = await import("@/lib/request-locale");
    cookiesThrows = true;
    headersThrows = true;
    await expect(readRequestLocale()).resolves.toBe("en");
  });
});
