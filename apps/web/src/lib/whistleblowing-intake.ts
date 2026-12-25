// [OP-400] One intake for whistleblowing reports.
//
// Two public routes accepted reports. /api/v1/portal/report/[orgCode] (the
// public reporting form) encrypts description and contact address, refuses
// reports without a configured key, hashes the IP with an organisation salt
// and opens the anonymous mailbox. /api/v1/whistleblowing/intake/submit
// stored description and contact address in plaintext ("encryption-at-rest
// is a Sprint-2 follow-up"), hashed the IP unsalted (reversible over the
// IPv4 space), looked the organisation up by short name instead of its
// intake code, and wrote without an organisation context. Both use this
// function now.

import {
  wbAnonymousMailbox,
  wbCase,
  wbReport,
  withOrgReadContext,
} from "@grc/db";
import { resolveOrgByCode } from "@grc/auth/anonymous-token";
import {
  encrypt,
  generateMailboxToken,
  hashIp,
  isWbCryptoConfigured,
} from "@grc/shared";
import { sql } from "drizzle-orm";

import { log } from "@/lib/logger";

const DAY = 24 * 60 * 60 * 1000;

interface ReportInput {
  category: string;
  description: string;
  contactEmail?: string | null;
  language: string;
}

type IntakeResult =
  | { ok: false; status: 404 | 503; error: string }
  | {
      ok: true;
      caseNumber: string;
      mailboxToken: string;
      tokenExpiresAt: Date;
      acknowledgeDeadline: Date;
      responseDeadline: Date;
    };

type Channel = "web_form" | "telephone" | "postal" | "walk_in" | "ombudsperson";

/** A report from the public form or intake API, addressed by intake code. */
export async function submitWhistleblowingReport(
  orgCode: string,
  input: ReportInput,
  ip: string,
): Promise<IntakeResult> {
  const org = await resolveOrgByCode(orgCode);
  if (!org) {
    return { ok: false, status: 404, error: "Organization not found" };
  }
  const ipHash = isWbCryptoConfigured() ? hashIp(ip, org.id) : null;
  return storeReport(org.id, input, ipHash, "web_form");
}

/**
 * A report the reporting office received by telephone, post or in person,
 * or that an ombudsperson passes on. No IP is stored: it would be the IP of
 * the office, not of the reporting person.
 */
export async function recordWhistleblowingReport(
  orgId: string,
  input: ReportInput,
  channel: Exclude<Channel, "web_form">,
): Promise<IntakeResult> {
  return storeReport(orgId, input, null, channel);
}

async function storeReport(
  orgId: string,
  input: ReportInput,
  ipHash: string | null,
  channel: Channel,
): Promise<IntakeResult> {
  const org = { id: orgId };
  if (!isWbCryptoConfigured()) {
    log.error(
      "[whistleblowing intake] SECURITY: WB_ENCRYPTION_KEY is not configured — the intake channel is refusing reports instead of storing them unencrypted or losing them (HinSchG §12).",
    );
    return {
      ok: false,
      status: 503,
      error:
        "The reporting channel is temporarily unavailable. Please contact the reporting office directly.",
    };
  }

  const now = new Date();
  const tokenExpiresAt = new Date(now.getTime() + 6 * 30 * DAY);
  const acknowledgeDeadline = new Date(now.getTime() + 7 * DAY);
  const responseDeadline = new Date(now.getTime() + 90 * DAY);
  const reportToken = generateMailboxToken();
  const mailboxToken = generateMailboxToken();
  const description = encrypt(input.description);
  const contactEmail = input.contactEmail ? encrypt(input.contactEmail) : null;
  const year = now.getFullYear();

  // The case number is WB-<year>-<running number>, per organisation.
  //
  // Until migration 0548 the number was "cases of this organisation this
  // year, plus one", read BEFORE the transaction, against a constraint that
  // was unique across ALL organisations. Three ways to lose a report:
  //   * the first report of a second organisation in a year collided with
  //     the first organisation's WB-<year>-001;
  //   * two reports arriving together read the same count;
  //   * a count is not the highest number once a case has been removed.
  // A lost report is the one failure this channel must not have (HinSchG
  // section 12). Now: highest number in use plus one, read inside the
  // transaction that inserts, behind a lock that serialises the intake of
  // one organisation and no other.
  const prefix = `WB-${year}-`;
  const caseNumber = await withOrgReadContext(org.id, async (db) => {
    let number = "";
    await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${"wb_case_number:" + org.id}, 0))`,
      );
      const lastResult = await tx.execute(
        sql`SELECT COALESCE(MAX(substring(case_number from ${"^" + prefix + "([0-9]+)$"})::int), 0) AS last FROM wb_case WHERE org_id = ${org.id} AND case_number ~ ${"^" + prefix + "[0-9]+$"}`,
      );
      const last = Number(
        (lastResult as unknown as Array<{ last: string | number }>)[0]?.last ??
          0,
      );
      number = `${prefix}${String(last + 1).padStart(3, "0")}`;
      const [report] = await tx
        .insert(wbReport)
        .values({
          orgId: org.id,
          reportToken,
          tokenExpiresAt,
          category: input.category as typeof wbReport.$inferInsert.category,
          description,
          contactEmail,
          language: input.language,
          ipHash,
          channel,
          submittedAt: now,
          createdAt: now,
        })
        .returning();
      await tx.insert(wbCase).values({
        orgId: org.id,
        reportId: report!.id,
        caseNumber: number,
        status: "received",
        priority: "medium",
        acknowledgeDeadline,
        responseDeadline,
        createdAt: now,
        updatedAt: now,
      });
      await tx.insert(wbAnonymousMailbox).values({
        reportId: report!.id,
        token: mailboxToken,
        expiresAt: tokenExpiresAt,
      });
    });
    return number;
  });

  return {
    ok: true,
    caseNumber,
    mailboxToken,
    tokenExpiresAt,
    acknowledgeDeadline,
    responseDeadline,
  };
}
