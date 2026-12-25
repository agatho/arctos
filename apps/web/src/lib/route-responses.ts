// [OP-474] Small response helpers shared by the financial-reporting, report
// content and attestation routes. The bodies follow the legacy `{ error }`
// shape that `withErrorHandler` normalises to RFC 7807 on the way out.

import type { z } from "zod";

/** Reads a JSON body; a malformed or missing body becomes `undefined`. */
export async function readJsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
}

export function validationFailed(error: z.ZodError): Response {
  return Response.json(
    { error: "Validation failed", details: error.flatten() },
    { status: 422 },
  );
}

export function notFound(what: string): Response {
  return Response.json({ error: `${what} not found` }, { status: 404 });
}

export function conflict(message: string): Response {
  return Response.json({ error: message }, { status: 409 });
}

export function invalidTransition(from: string, to: string): Response {
  // [OP-497] `detailCode` lets the client say this in the reader's language.
  return Response.json(
    {
      error: `Status transition ${from} -> ${to} is not allowed`,
      detailCode: "invalid_transition",
    },
    { status: 409 },
  );
}

/**
 * [OP-506] An error a reader can act on, with the stable code the client
 * translates (`apiErrors.details.<detailCode>` in common.json). `error`
 * stays the English protocol text for logs, API clients and tests that read
 * it; `extra` carries any further members the route already returned
 * (`code`, `allowed`, ...), so a conversion changes nothing but adds the
 * code. Every `detailCode` used with this helper must exist in both
 * catalogues — `api-error-detail-codes.test.ts` checks the routes.
 */
export function apiError(
  status: number,
  detailCode: string,
  error: string,
  opts: {
    params?: Record<string, string | number>;
    extra?: Record<string, unknown>;
    headers?: HeadersInit;
  } = {},
): Response {
  return Response.json(
    {
      ...opts.extra,
      error,
      detailCode,
      ...(opts.params ? { detailParams: opts.params } : {}),
    },
    { status, ...(opts.headers ? { headers: opts.headers } : {}) },
  );
}
