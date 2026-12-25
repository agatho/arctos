// W21-DMS-MULTISIGN-01: Signature certificate as PDF — the audit
// evidence document for a signing ceremony.
//
// Contains: document title + version, frozen SHA-256, per signer
// name / decision / timestamp / IP / chain hash, and the live
// verification result (hash chain + file integrity). Rendered with
// pdfkit via the shared lib/pdf.ts helper (always valid %PDF bytes).
//
// ── What this certificate no longer overstates ──────────────────────
// #S06-04  "Datei-Integritaet: UNVERAENDERT" came from comparing two
//          database columns. It now reports the result of re-hashing the
//          bytes in the object store, with an explicit third state for
//          "could not be checked".
// #S06-05  The signing time is labelled with its actual backing — an
//          RFC 3161 token, or the app server's own clock.
// #S06-03  A client-supplied IP is marked as a self-declaration.
// #S06-13  The requester of the ceremony is named, and it is stated
//          whether they are also a signer.
// #S06-20  eIDAS citation corrected: the class is defined in Art. 3
//          no. 10; Art. 25 governs legal effect only.
// #S06-24  The document states that it is itself unsigned and
//          unanchored, and where the binding check lives.

import { requireModule } from "@grc/auth";
import { withAuth } from "@/lib/api";
import { renderStructuredPdfResponse } from "@/lib/pdf";
import {
  getSignatureProvider,
  signatureErrorResponse,
} from "@/lib/documents/signature-provider";
import { organisationTimeZone, resolveOutputLocale } from "@/lib/output-locale";
import { buildSignatureCertificate } from "@/lib/reports/signature-certificate";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ requestId: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("dms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { requestId } = await params;

  try {
    const report = await getSignatureProvider().verify(ctx, requestId);
    // #S06-24: the certificate names where it can actually be verified.
    const origin =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") ??
      new URL(req.url).origin;
    const verifyUrl = `${origin}/api/v1/signature-requests/${requestId}/verify`;
    // [OP-497] In the requester's language (lang, user, org default).
    const locale = await resolveOutputLocale(req, ctx);
    // [OP-506] Timestamps in the organisation's time zone.
    const timeZone = await organisationTimeZone(ctx.orgId);
    return renderStructuredPdfResponse(
      buildSignatureCertificate(
        report,
        verifyUrl,
        locale,
        new Date(),
        timeZone,
      ),
      `signature_certificate_${requestId.slice(0, 8)}`,
    );
  } catch (err) {
    const mapped = signatureErrorResponse(err);
    if (mapped) return mapped;
    throw err;
  }
});
