// api-scim.ts
//
// [ARCTOS-FULL-2026-08-31 / Wave 4b-7 · OP-079 / OP-084]
//
// The four SCIM routes under `app/api/v1/scim/v2/**` were the only unwrapped
// routes with a real database path that CANNOT simply be put into
// `withErrorHandler`: the wrapper normalises every error response to
// `application/problem+json`, and a SCIM client (Entra ID, Okta, OneLogin)
// requires, per RFC 7644 §3.12, `application/scim+json` with
//
//     { "schemas": ["urn:ietf:params:scim:api:messages:2.0:Error"],
//       "status": "422", "detail": "…" }
//
// A problem-details object at this point is, for the provisioning client, not
// an error with an explanation but an unreadable response. Hence a second
// wrapper with the same job and the right shape: one place where every
// unhandled error becomes a response instead of a 500 with an EMPTY body.
//
// The empty body was the starting state, measured on 2026-09-04: of the nine
// SCIM handlers, five had no `try` at all. A SCIM provisioning client that
// sends an identifier that is not a UUID — the normal case for a freshly
// connected directory — triggered an `invalid input syntax for type uuid` in
// `scim/v2/Users/[id]`; the route had no path for it, Next.js answered with a
// 500 without a body, and the provisioning client logged "unknown error".
//
// The other three handlers DID have a `catch` — and returned `err.message`
// verbatim (§ the same finding as OP-174). Both are dealt with here.

import { log } from "@/lib/logger";
import { sanitiseDbError, getRequestId } from "@/lib/api-errors";

export const SCIM_CONTENT_TYPE = "application/scim+json";

/**
 * [Wave 4b-7 · OP-079] Reason for the 501 of the four group handlers.
 * It lives here and not in `Groups/route.ts`, because a `route.ts` in the App
 * Router may export nothing apart from the HTTP methods and the known
 * configuration names — an additional export fails the type-check run of
 * the production build.
 */
export const GROUPS_UNSUPPORTED_DETAIL =
  "Group provisioning is not supported by this service provider. " +
  "Provision users via /Users and manage authorization through ARCTOS roles.";

/** Response body in SCIM form. */
export function scimResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": SCIM_CONTENT_TYPE },
  });
}

/** SCIM error object per RFC 7644 §3.12. */
export function scimError(
  detail: string,
  status: number,
  scimType?: string,
): Response {
  return scimResponse(
    {
      schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"],
      detail,
      status: String(status),
      ...(scimType ? { scimType } : {}),
    },
    status,
  );
}

interface PgLike {
  code?: string;
  detail?: string;
  message?: string;
}

/**
 * The same mapping as in `withErrorHandler` — constraint and format
 * violations as 400 (SCIM has no 422; RFC 7644 §3.12 lists 400 with
 * `scimType: invalidValue` for "unreadable or invalid payload data"),
 * dropped connections as 503, everything else as 500. In NO case does the
 * driver text go out with it; it is in the log under the same `requestId`.
 */
const CONSTRAINT_CODES = new Set(["23502", "23503", "23505", "23514", "23P01"]);
const INVALID_INPUT_CODES = new Set(["22P02", "22008", "22023", "22001"]);
const TIMEOUT_CODES = new Set([
  "CONNECT_TIMEOUT",
  "CONNECTION_ENDED",
  "CONNECTION_DESTROYED",
  "CONNECTION_CLOSED",
]);

type ScimHandler<TCtx> = (req: Request, ctx: TCtx) => Promise<Response>;

export function withScimErrorHandler<TCtx = unknown>(
  handler: ScimHandler<TCtx>,
  routeLabel: string,
): (req: Request, ctx?: TCtx) => Promise<Response> {
  return async (req, ctx) => {
    const requestId = getRequestId(req);
    try {
      return await handler(req, ctx as TCtx);
    } catch (err) {
      const e = err as PgLike;
      const logger = log.withContext({
        route: routeLabel,
        url: req.url,
        method: req.method,
        requestId,
        pgCode: e.code,
      });

      if (
        e.code &&
        (CONSTRAINT_CODES.has(e.code) || INVALID_INPUT_CODES.has(e.code))
      ) {
        logger.warn("scim: rejected payload", {
          message: e.message,
          detail: e.detail,
        });
        return scimError(sanitiseDbError(e).detail, 400, "invalidValue");
      }

      if (e.code && TIMEOUT_CODES.has(e.code)) {
        logger.error("scim: database unavailable", { message: e.message });
        return scimError(
          "The directory service is temporarily unavailable. Retry shortly.",
          503,
        );
      }

      logger.error("scim: unhandled handler error", {
        message: e.message ?? String(err),
        stack:
          err instanceof Error ? err.stack?.split("\n").slice(0, 5) : undefined,
      });
      return scimError(
        `An unexpected error occurred. The full error has been logged server-side; include requestId ${requestId} when reporting.`,
        500,
      );
    }
  };
}
