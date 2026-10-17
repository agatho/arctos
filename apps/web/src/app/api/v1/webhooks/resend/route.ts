import { createHmac, timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db, emailSuppression } from "@grc/db";
import { withErrorHandler } from "@/lib/api-wrapper";

/**
 * Inbound delivery feedback from the mail provider (OP-283, design §7.3).
 *
 * Provider acceptance is not delivery: this webhook is what proves a message
 * actually reached (or bounced from, or was complained about at) an inbox.
 *
 * This is the platform's FIRST INBOUND webhook. Every other route under
 * `/api/v1/webhooks/*` is outbound management (ARCTOS signing and sending
 * webhooks to third parties). A provider cannot authenticate as a user, so
 * this route is unauthenticated by necessity and listed in PUBLIC_ALLOWLIST
 * in `all-routes-auth-smoke.test.ts` with that justification. The Svix
 * signature check below is the ONLY gate:
 *
 * - No `RESEND_WEBHOOK_SECRET` configured → 503, nothing is parsed or
 *   touched. An endpoint that trusts anything because it was never
 *   configured is worse than one that is down; it must not fall open.
 * - Missing/invalid signature → 401, nothing is parsed or touched.
 * - `svix-timestamp` outside a +/-5 minute tolerance of now → 401, treated
 *   the same as an invalid signature. Replay is harmless today only because
 *   every handler below is idempotent (upsert-by-provider-message-id,
 *   `onConflictDoNothing` on the suppression insert) — that is a property a
 *   future change could break without anyone noticing this unauthenticated
 *   endpoint depends on it, so the timestamp is checked independently of
 *   that idempotency rather than relying on it.
 * - Signature comparison is timing-safe and never throws on a length
 *   mismatch (lengths are compared before `timingSafeEqual`, which throws on
 *   mismatched buffer lengths).
 *
 * Database access, and why it does NOT use a request-scoped RLS context
 * ----------------------------------------------------------------------
 * The web app connects as `grc_app` (no BYPASSRLS, ADR-005/#SEC-F01). This
 * handler locates its `email_delivery` row by `provider_message_id` ACROSS
 * every tenant — it does not know, and cannot derive, a single org to set
 * `app.current_org_id` to (a registration mail has none at all, project C).
 * `email_delivery_org_isolation` (migration 0481) is therefore structurally
 * unsatisfiable here for ANY context value, and that policy is correct and
 * untouched: weakening it would open the same row to every authenticated
 * request in the tenant that happens to guess a provider_message_id.
 *
 * The mechanism this codebase already uses for exactly this shape of problem
 * — a narrow, unauthenticated, cross-tenant write that a session GUC must
 * not be trusted to gate — is a SECURITY DEFINER function (migration 0412's
 * token resolvers, 0455's login lookup): owned by the migration-running
 * superuser, EXECUTE revoked from PUBLIC and granted only to `grc_app`, one
 * parameterised UPDATE, no branch, no dynamic SQL. Migration 0483 adds three
 * such functions (`mail_webhook_settle_delivered/_bounced/_complained`),
 * called below via db.execute(sql`SELECT public.mail_webhook_settle_…`) —
 * the same call shape as `packages/auth/src/anonymous-token.ts`'s
 * `touchScimToken`. `grc_app` gains no ambient privilege on `email_delivery`
 * beyond what these three narrow statements do.
 */

const FRESHNESS_TOLERANCE_MS = 5 * 60 * 1000;

const eventSchema = z.object({
  type: z.string(),
  data: z.object({
    email_id: z.string().optional(),
    to: z.array(z.string()).or(z.string()).optional(),
    bounce: z.object({ type: z.string().optional() }).optional(),
  }),
});

/**
 * Verifies a Svix-style webhook signature (`svix-id` / `svix-timestamp` /
 * `svix-signature` headers), the scheme Resend uses for inbound webhooks.
 * The signed content is `${id}.${timestamp}.${rawBody}`, HMAC-SHA256 keyed by
 * the base64 payload of the secret after its `whsec_` prefix.
 */
export function verifySignature(
  rawBody: string,
  headers: Headers,
  secret: string,
  now: number = Date.now(),
): boolean {
  const id = headers.get("svix-id");
  const timestamp = headers.get("svix-timestamp");
  const signatureHeader = headers.get("svix-signature");
  if (!id || !timestamp || !signatureHeader) return false;

  if (!isFreshTimestamp(timestamp, now)) return false;

  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key)
    .update(`${id}.${timestamp}.${rawBody}`)
    .digest("base64");
  const expectedBuf = Buffer.from(expected);

  // The header carries a space-separated list of `v1,<sig>` entries — any
  // match is accepted (secret rotation sends more than one).
  return signatureHeader.split(" ").some((part) => {
    const candidate = part.split(",")[1];
    if (!candidate) return false;
    const candidateBuf = Buffer.from(candidate);
    // Compare lengths first: timingSafeEqual throws on a length mismatch
    // instead of returning false, and a thrown error here must not leak
    // anything through response-timing or an unhandled exception.
    return (
      candidateBuf.length === expectedBuf.length &&
      timingSafeEqual(candidateBuf, expectedBuf)
    );
  });
}

/**
 * The `svix-timestamp` header is a unix time in whole seconds. A value that
 * does not parse as a finite number is treated as stale (fails closed).
 */
export function isFreshTimestamp(
  timestamp: string,
  now: number = Date.now(),
): boolean {
  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds)) return false;
  return Math.abs(now - seconds * 1000) <= FRESHNESS_TOLERANCE_MS;
}

function firstAddress(to: string[] | string | undefined): string | undefined {
  return Array.isArray(to) ? to[0] : to;
}

// Wrapped like every other route (OP-079/OP-084 error-envelope contract):
// an unhandled throw here must not surface as a bare 500, because the
// provider treats a 5xx as "retry forever" — see the file header. The
// wrapper's ALS/db-context setup no-ops when `@grc/db` is mocked without
// `requestDbStorage`/`baseDb` (unit tests), so it changes nothing observable
// here; the 503/401/400 short-circuits above never reach a throw, and the
// wrapper only reformats a >=400 JSON body to problem+json without touching
// its status code.
export const POST = withErrorHandler(async function POST(
  req: Request,
): Promise<Response> {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) {
    // Refuse rather than accept unverified events — see file header.
    return Response.json(
      { error: "Webhook is not configured" },
      { status: 503 },
    );
  }

  const rawBody = await req.text();
  if (!verifySignature(rawBody, req.headers, secret)) {
    return Response.json({ error: "Invalid signature" }, { status: 401 });
  }

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = eventSchema.safeParse(json);
  if (!parsed.success) {
    return Response.json({ error: "Invalid payload" }, { status: 400 });
  }

  const { type, data } = parsed.data;
  const messageId = data.email_id;
  if (!messageId) return Response.json({ ok: true });

  switch (type) {
    case "email.delivered": {
      await db.execute(
        sql`SELECT public.mail_webhook_settle_delivered(${messageId})`,
      );
      break;
    }
    case "email.bounced": {
      const bounceType = data.bounce?.type ?? "unknown";
      await db.execute(
        sql`SELECT public.mail_webhook_settle_bounced(${messageId}, ${bounceType})`,
      );

      // Only a HARD bounce suppresses the address — a soft bounce (mailbox
      // full, greylisting, transient provider issue) is expected to recover
      // on retry and must not block future sends.
      if (bounceType.toLowerCase() === "hard") {
        const address = firstAddress(data.to);
        if (address) {
          await db
            .insert(emailSuppression)
            .values({ address, reason: "hard_bounce" })
            .onConflictDoNothing();
        }
      }
      break;
    }
    case "email.complained": {
      await db.execute(
        sql`SELECT public.mail_webhook_settle_complained(${messageId})`,
      );

      const address = firstAddress(data.to);
      if (address) {
        await db
          .insert(emailSuppression)
          .values({ address, reason: "complaint" })
          .onConflictDoNothing();
      }
      break;
    }
    default:
      // Other event types (e.g. email.delivery_delayed) are acknowledged but
      // not yet acted on.
      break;
  }

  return Response.json({ ok: true });
});
