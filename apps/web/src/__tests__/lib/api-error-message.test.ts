// [OP-497] The client renders API errors in the reader's language from the
// problem codes; the server's text is never shown (OP-506).
import { describe, it, expect, vi, afterEach } from "vitest";
import deCommon from "../../../messages/de/common.json";
import enCommon from "../../../messages/en/common.json";
import {
  ApiRequestError,
  apiErrorFromBody,
  apiErrorFromResponse,
  fetchJson,
} from "@/lib/api-client";
import { localiseApiError } from "@/lib/api-error-message";
import { translatorFromTrees } from "@/lib/output-i18n";

const de = translatorFromTrees(deCommon, deCommon, "apiErrors");
const en = translatorFromTrees(enCommon, deCommon, "apiErrors");

function apiError(codes: {
  detail?: string;
  code?: string;
  detailCode?: string;
  detailParams?: Record<string, string | number>;
}) {
  return new ApiRequestError("/api/v1/x", 422, codes.detail, undefined, codes);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("localiseApiError", () => {
  it("translates the detail code with params, in German and English", () => {
    const err = apiError({
      detail:
        "A field was set to a value the enumeration 'risk_status' does not contain.",
      code: "validation",
      detailCode: "db_enum_value",
      detailParams: { type: "risk_status" },
    });
    expect(localiseApiError(err, de, "Speichern fehlgeschlagen")).toBe(
      "Ein Feld enthält einen Wert, der für „risk_status“ nicht vorgesehen ist.",
    );
    expect(localiseApiError(err, en, "Saving failed")).toBe(
      "A field contains a value that “risk_status” does not provide for.",
    );
  });

  it("never shows the server text (OP-506)", () => {
    const err = apiError({
      detail: "Budget is locked",
      code: "conflict",
      detailCode: "not_in_the_catalogue",
    });
    expect(localiseApiError(err, de, "Fehler")).toBe("Fehler");
    expect(localiseApiError(err, de)).toBe(
      "Die Änderung passt nicht zum aktuellen Stand.",
    );
  });

  it("translates a route's own domain code carried in code (OP-506)", () => {
    const err = apiError({
      detail: "Already submitted",
      code: "not_submitted",
    });
    expect(localiseApiError(err, en, "Saving failed")).toBe(
      "The item has not been submitted yet.",
    );
  });

  it("lets an informative title win over the page fallback (OP-506)", () => {
    const err = apiError({ code: "module_disabled" });
    expect(localiseApiError(err, de, "Speichern fehlgeschlagen")).toBe(
      "Dieses Modul ist für Ihre Organisation nicht aktiviert.",
    );
  });

  it("uses the title of the HTTP status when the body has no code (OP-506)", () => {
    const err = new ApiRequestError("/api/v1/x", 403, "Nur Admins dürfen das");
    expect(localiseApiError(err, en)).toBe(
      "You do not have permission to do this.",
    );
    expect(localiseApiError(err, en, "Saving failed")).toBe(
      "You do not have permission to do this.",
    );
    const missing = new ApiRequestError("/api/v1/x", 404, "Risk not found");
    expect(localiseApiError(missing, de)).toBe(
      "Der Eintrag wurde nicht gefunden.",
    );
  });

  it("uses the page fallback, then the translated title", () => {
    const err = apiError({ code: "not_found" });
    expect(localiseApiError(err, de, "Laden fehlgeschlagen")).toBe(
      "Laden fehlgeschlagen",
    );
    expect(localiseApiError(err, de)).toBe("Der Eintrag wurde nicht gefunden.");
    expect(localiseApiError(err, en)).toBe("The item was not found.");
  });

  it("answers any other error with the fallback or a generic sentence", () => {
    expect(localiseApiError(new Error("boom"), en, "Saving failed")).toBe(
      "Saving failed",
    );
    expect(localiseApiError(new Error("boom"), de)).toBe(
      "Die Anfrage ist fehlgeschlagen.",
    );
  });
});

describe("fetchJson", () => {
  it("carries the problem codes into ApiRequestError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          {
            type: "https://arctos.charliehund.de/errors/validation",
            title: "Validation failed",
            status: 422,
            code: "validation",
            detailCode: "db_unique",
            detail: "A record with these values already exists.",
          },
          { status: 422 },
        ),
      ),
    );
    const err = await fetchJson("/api/v1/x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiRequestError);
    const apiErr = err as ApiRequestError;
    expect(apiErr.code).toBe("validation");
    expect(apiErr.detailCode).toBe("db_unique");
    expect(localiseApiError(apiErr, de)).toBe(
      "Ein Eintrag mit diesen Werten existiert bereits. Ändern Sie das betroffene Feld.",
    );
  });
});

describe("apiErrorFromResponse / apiErrorFromBody (OP-506)", () => {
  const body = {
    error: "Budget is locked",
    code: "conflict",
    detailCode: "record_locked",
    detailParams: { entity: "budget", count: 2, nested: { no: 1 } },
  };

  it("reads status, code, detailCode and detailParams from a response", async () => {
    const res = new Response(JSON.stringify(body), {
      status: 409,
      headers: { "content-type": "application/problem+json" },
    });
    const err = await apiErrorFromResponse(res, "/api/v1/budgets/1");
    expect(err).toBeInstanceOf(ApiRequestError);
    expect(err.status).toBe(409);
    expect(err.url).toBe("/api/v1/budgets/1");
    expect(err.code).toBe("conflict");
    expect(err.detailCode).toBe("record_locked");
    expect(err.detailParams).toEqual({ entity: "budget", count: 2 });
  });

  it("reads the same from a body the page has already parsed", () => {
    const err = apiErrorFromBody(422, body);
    expect(err.status).toBe(422);
    expect(err.code).toBe("conflict");
    expect(err.detailCode).toBe("record_locked");
    expect(err.detailParams).toEqual({ entity: "budget", count: 2 });
  });

  it("copes with a body that is not an object", () => {
    for (const b of [null, undefined, "oops", 42, []]) {
      const err = apiErrorFromBody(500, b);
      expect(err.status).toBe(500);
      expect(err.code).toBeUndefined();
      expect(err.detailCode).toBeUndefined();
    }
  });

  it("copes with a response whose body is not JSON", async () => {
    const err = await apiErrorFromResponse(
      new Response("<html>Bad Gateway</html>", { status: 502 }),
    );
    expect(err.status).toBe(502);
    expect(err.code).toBeUndefined();
  });

  it("never lets the server text through the localiser", () => {
    const err = apiErrorFromBody(409, { error: "Budget is locked" });
    expect(localiseApiError(err, en, "Saving failed")).toBe("Saving failed");
    expect(localiseApiError(err, de)).not.toContain("Budget is locked");
  });
});
