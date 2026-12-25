// #WAVE6-WB-01: HinSchG (German whistleblower-protection law) requires
// an anonymous-intake channel. The 405 on POST /whistleblowing/cases
// helpfully points callers HERE.
//
// Org-scoping: the organisation is identified by its intake code
// (`orgCode`), the code it shares on posters / handouts, so a tipster does
// not need to know UUIDs.
//
// [OP-400] This route stored the report text and the contact address in
// plaintext, hashed the IP without a salt, resolved the organisation by its
// short name (not by the intake code that /intake-codes publishes) and
// wrote without an organisation context. It now goes through the same
// intake as the public reporting form (lib/whistleblowing-intake.ts):
// encrypted at rest, refused with 503 when no key is configured, salted IP
// hash, anonymous mailbox. The tipster receives the mailbox token.

import { submitReportSchema } from "@grc/shared";
import { z } from "zod";
import { withErrorHandler } from "@/lib/api-wrapper";
import { outputTranslator } from "@/lib/output-i18n";
import { submitWhistleblowingReport } from "@/lib/whistleblowing-intake";

const intakeSchema = submitReportSchema.extend({
  orgCode: z.string().min(1).max(20),
});

export const POST = withErrorHandler(async function POST(req: Request) {
  const body = intakeSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const { orgCode, ...report } = body.data;
  const ip =
    req.headers.get("x-forwarded-for") ||
    req.headers.get("x-real-ip") ||
    "unknown";
  const result = await submitWhistleblowingReport(orgCode, report, ip);
  if (!result.ok) {
    return Response.json(
      result.status === 404
        ? {
            error: "Unknown organisation code",
            hint: "Check the code on the intake poster, or contact the local data-protection officer.",
          }
        : { error: result.error },
      { status: result.status },
    );
  }

  return Response.json(
    {
      data: {
        caseNumber: result.caseNumber,
        // Never returned again: the tipster must keep it.
        mailboxToken: result.mailboxToken,
        tokenExpiresAt: result.tokenExpiresAt.toISOString(),
        acknowledgeDeadline: result.acknowledgeDeadline.toISOString(),
        responseDeadline: result.responseDeadline.toISOString(),
        // [OP-532] Sentence from `serverOutput.sentences.whistleblowingIntake`
        // in the language the reporter chose.
        message: outputTranslator(
          report.language,
          "serverOutput.sentences.whistleblowingIntake",
        )("received"),
      },
    },
    { status: 201 },
  );
});
