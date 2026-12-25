// GET  /api/v1/portal/mailbox/:token — Case status + decrypted messages
// POST /api/v1/portal/mailbox/:token — Whistleblower reply
//
// ── ARCTOS-FULL-2026-08-31 · WP8 ─────────────────────────────────────
//
// S02-05 (handed over from WP3): This route resolved its token without a
// context. Under the runtime role `grc_app` (no BYPASSRLS) the FORCE RLS
// policies of `wb_anonymous_mailbox`, `wb_report`, `wb_case` and
// `wb_case_message` filter every one of these queries down to zero rows —
// so the whistleblower's anonymous back channel answered with 401 or 404
// for every valid token. The resolver has been available since migration
// 0412; from here on the rest of the handler runs in an org-bound
// context, i.e. fully under RLS again.
//
// S07-19.3: The case messages are now bound to their case ID via AAD. A
// ciphertext that someone copies from case A to case B no longer
// decrypts silently, it throws.
//
// S07-19.5: If the key is missing, the route answers with 503 instead of
// a 500 from the depths of the crypto library.

import {
  db,
  wbAnonymousMailbox,
  wbCase,
  wbReport,
  wbCaseMessage,
  wbCaseEvidence,
  runWithRequestContext,
} from "@grc/db";
import { resolveWbMailboxToken } from "@grc/auth/anonymous-token";
import { replyToMailboxSchema } from "@grc/shared";
import { encrypt, decrypt, isWbCryptoConfigured } from "@grc/shared";
import { eq, asc, sql } from "drizzle-orm";
import { log } from "@/lib/logger";
import { withErrorHandler } from "@/lib/api-wrapper";

interface RouteParams {
  params: Promise<{ token: string }>;
}

/** AAD binding: a message ciphertext belongs to exactly one case. */
function messageAad(caseId: string): string {
  return `wb_case_message:${caseId}`;
}

/**
 * Resolves the mailbox token WITHOUT presupposing an RLS context (which
 * by construction cannot exist here — the organisation only follows from
 * the token). Returns `null` if the token is unknown or expired; the
 * route deliberately does not distinguish between the two cases.
 */
async function resolveMailbox(token: string) {
  if (!token || token.length < 32) return null;
  const mailbox = await resolveWbMailboxToken(token);
  if (!mailbox) return null;
  if (new Date() > new Date(mailbox.expiresAt)) return null;
  return mailbox;
}

function cryptoUnavailable(): Response {
  log.error(
    "[portal/mailbox] SECURITY: WB_ENCRYPTION_KEY is not configured — refusing to serve or accept case correspondence.",
  );
  return Response.json(
    { error: "The reporting channel is temporarily unavailable." },
    { status: 503 },
  );
}

// GET — Mailbox view: status, messages, evidence
export const GET = withErrorHandler(async function GET(
  _req: Request,
  { params }: RouteParams,
) {
  const { token } = await params;

  // Order: first the token, then the configuration. An unknown token must
  // not reveal the operating state of the channel.
  const mailbox = await resolveMailbox(token);
  if (!mailbox) {
    return Response.json(
      { error: "Invalid or expired token" },
      { status: 401 },
    );
  }
  if (!isWbCryptoConfigured()) return cryptoUnavailable();

  return runWithRequestContext(
    { orgId: mailbox.orgId, userId: "" },
    async () => {
      // Access count — inside the context, otherwise the parent policy of
      // wb_anonymous_mailbox applies and the UPDATE hits zero rows.
      await db
        .update(wbAnonymousMailbox)
        .set({
          lastAccessedAt: new Date(),
          accessCount: sql`${wbAnonymousMailbox.accessCount} + 1`,
        })
        .where(eq(wbAnonymousMailbox.id, mailbox.id));

      const report = await db.query.wbReport.findFirst({
        where: eq(wbReport.id, mailbox.reportId),
      });
      if (!report) {
        return Response.json({ error: "Report not found" }, { status: 404 });
      }

      const caseRow = await db.query.wbCase.findFirst({
        where: eq(wbCase.reportId, report.id),
      });
      if (!caseRow) {
        return Response.json({ error: "Case not found" }, { status: 404 });
      }

      const messages = await db
        .select()
        .from(wbCaseMessage)
        .where(eq(wbCaseMessage.caseId, caseRow.id))
        .orderBy(asc(wbCaseMessage.createdAt));

      const aad = messageAad(caseRow.id);
      const decryptedMessages = messages.map((m) => {
        let content: string;
        try {
          content = decrypt(m.content, aad);
        } catch (err) {
          // A ciphertext that does not belong to this case (or is under a
          // destroyed key) must not make the entire mailbox unreachable —
          // it is delivered as unreadable and the incident is logged.
          log.error("[portal/mailbox] message could not be decrypted", { err });
          content = "";
        }
        return {
          direction: m.direction,
          content,
          authorType: m.authorType,
          createdAt: m.createdAt.toISOString(),
        };
      });

      for (const m of messages) {
        if (m.direction === "outbound" && !m.readAt) {
          await db
            .update(wbCaseMessage)
            .set({ readAt: new Date() })
            .where(eq(wbCaseMessage.id, m.id));
        }
      }

      const evidence = await db
        .select({
          fileName: wbCaseEvidence.fileName,
          fileSize: wbCaseEvidence.fileSize,
          uploadedAt: wbCaseEvidence.uploadedAt,
          storedAt: wbCaseEvidence.storedAt,
        })
        .from(wbCaseEvidence)
        .where(eq(wbCaseEvidence.caseId, caseRow.id))
        .orderBy(asc(wbCaseEvidence.uploadedAt));

      return Response.json({
        data: {
          status: caseRow.status,
          caseNumber: caseRow.caseNumber,
          acknowledgeDeadline: caseRow.acknowledgeDeadline.toISOString(),
          responseDeadline: caseRow.responseDeadline.toISOString(),
          acknowledgedAt: caseRow.acknowledgedAt?.toISOString() ?? null,
          messages: decryptedMessages,
          evidence: evidence.map((e) => ({
            fileName: e.fileName,
            fileSize: e.fileSize,
            uploadedAt: e.uploadedAt.toISOString(),
            // S07-20: the whistleblower sees whether the file is actually
            // kept. Previously the portal acknowledged every upload as
            // successful, although no file was ever stored.
            stored: e.storedAt !== null,
          })),
        },
      });
    },
  );
});

// POST — Whistleblower reply
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const { token } = await params;

  const mailbox = await resolveMailbox(token);
  if (!mailbox) {
    return Response.json(
      { error: "Invalid or expired token" },
      { status: 401 },
    );
  }
  if (!isWbCryptoConfigured()) return cryptoUnavailable();

  const body = replyToMailboxSchema.safeParse(
    await req.json().catch(() => null),
  );
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  return runWithRequestContext(
    { orgId: mailbox.orgId, userId: "" },
    async () => {
      await db
        .update(wbAnonymousMailbox)
        .set({
          lastAccessedAt: new Date(),
          accessCount: sql`${wbAnonymousMailbox.accessCount} + 1`,
        })
        .where(eq(wbAnonymousMailbox.id, mailbox.id));

      const report = await db.query.wbReport.findFirst({
        where: eq(wbReport.id, mailbox.reportId),
      });
      if (!report) {
        return Response.json({ error: "Report not found" }, { status: 404 });
      }

      const caseRow = await db.query.wbCase.findFirst({
        where: eq(wbCase.reportId, report.id),
      });
      if (!caseRow) {
        return Response.json({ error: "Case not found" }, { status: 404 });
      }

      const encryptedContent = encrypt(
        body.data.content,
        messageAad(caseRow.id),
      );

      const [message] = await db
        .insert(wbCaseMessage)
        .values({
          caseId: caseRow.id,
          orgId: caseRow.orgId,
          direction: "inbound",
          content: encryptedContent,
          authorType: "whistleblower",
          authorId: null,
          createdAt: new Date(),
        })
        .returning();

      return Response.json(
        {
          data: {
            id: message!.id,
            direction: "inbound",
            createdAt: message!.createdAt.toISOString(),
          },
        },
        { status: 201 },
      );
    },
  );
});
