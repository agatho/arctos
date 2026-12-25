// [ARCTOS-FULL-2026-08-31 · OP-096] Validity of the IdP certificate.
//
// Finding (WP3 §5.3): "The signature check is now correct, but checks
// neither the expiry nor the chain of the configured IdP certificate — an
// expired certificate still verifies."
//
// The first test below is the reproduction: a response correctly signed with
// a LONG expired certificate. Before the fix it went through
// (`verifySamlResponse` only parsed the certificate); now it is rejected, and
// the message names the expiry date.
//
// Instead of checking in an expired certificate, the CLOCK is injected
// (`verifySamlResponse(..., { now })`). Reasoning see below.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SignedXml } from "xml-crypto";
import {
  verifySamlResponse,
  inspectIdpCertificate,
  assertIdpCertificateUsable,
} from "../src/saml/response-validator";

/**
 * A single, long-lived key pair — the checked-in test certificate from
 * `fixtures/`. The expiry is not produced via the file but via the clock:
 * `verifySamlResponse(..., { now })`.
 *
 * Why not check in an expired fixture? Because it would test the right thing
 * exactly once. A fixture with a fixed validity ages; the "valid"
 * counterpart eventually expires as well, the test goes red, and the next
 * reader extends the certificate instead of understanding the finding.
 * Injecting the clock keeps both directions testable for good and costs
 * nothing in production: the parameter has a default.
 */
const KEY = readFileSync(join(__dirname, "fixtures/idp-test-key.pem"), "utf8");
const CERT = readFileSync(
  join(__dirname, "fixtures/idp-test-cert.pem"),
  "utf8",
);

const AUDIENCE = "https://arctos.test/auth/sso/saml";
let seq = 0;

function unsignedResponse(): string {
  const id = `_a${++seq}${Date.now()}`;
  const notOnOrAfter = new Date(Date.now() + 5 * 60_000).toISOString();
  return (
    `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol"` +
    ` xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_r${id}" Version="2.0">` +
    `<samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>` +
    `<saml:Assertion ID="${id}" Version="2.0" IssueInstant="${new Date().toISOString()}">` +
    `<saml:Issuer>https://idp.example.test</saml:Issuer>` +
    `<saml:Subject><saml:NameID>honest.user@example.test</saml:NameID>` +
    `<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer">` +
    `<saml:SubjectConfirmationData NotOnOrAfter="${notOnOrAfter}"/>` +
    `</saml:SubjectConfirmation></saml:Subject>` +
    `<saml:Conditions NotOnOrAfter="${notOnOrAfter}">` +
    `<saml:AudienceRestriction><saml:Audience>${AUDIENCE}</saml:Audience></saml:AudienceRestriction>` +
    `</saml:Conditions>` +
    `<saml:AttributeStatement>` +
    `<saml:Attribute Name="email"><saml:AttributeValue>honest.user@example.test</saml:AttributeValue></saml:Attribute>` +
    `</saml:AttributeStatement>` +
    `</saml:Assertion></samlp:Response>`
  );
}

/** Signs the assertion for real — the same mechanics as saml-signature.test.ts. */
function sign(xml: string, key: string, cert: string): string {
  const sig = new SignedXml({
    privateKey: key,
    publicCert: cert,
    signatureAlgorithm: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
    canonicalizationAlgorithm: "http://www.w3.org/2001/10/xml-exc-c14n#",
  });
  sig.addReference({
    xpath: "//*[local-name(.)='Assertion']",
    digestAlgorithm: "http://www.w3.org/2001/04/xmlenc#sha256",
    transforms: [
      "http://www.w3.org/2000/09/xmldsig#enveloped-signature",
      "http://www.w3.org/2001/10/xml-exc-c14n#",
    ],
  });
  sig.computeSignature(xml, {
    location: { reference: "//*[local-name(.)='Assertion']", action: "append" },
  });
  return sig.getSignedXml();
}

// The validity of the checked-in test certificate — the points in time
// "before", "in the middle", "shortly before the end" and "after" are derived
// from it.
const INFO = inspectIdpCertificate(CERT);
const DAY = 24 * 60 * 60 * 1000;
const AFTER_EXPIRY = new Date(INFO.validTo.getTime() + 30 * DAY);
const BEFORE_START = new Date(INFO.validFrom.getTime() - 30 * DAY);
const MIDWAY = new Date(
  (INFO.validFrom.getTime() + INFO.validTo.getTime()) / 2,
);
const SHORTLY_BEFORE_END = new Date(INFO.validTo.getTime() - 5 * DAY);

describe("OP-096 — expiry of the IdP certificate", () => {
  it("REPRODUCTION: correctly signed response, certificate expired -> rejected", () => {
    const signed = sign(unsignedResponse(), KEY, CERT);

    // Control: the signature is genuine and holds at a point in time within
    // the validity. That is exactly where the finding lay — the signature
    // check was correct, and because nothing else was checked, it also
    // verified years after the certificate had expired.
    expect(() =>
      verifySamlResponse(signed, CERT, { now: MIDWAY }),
    ).not.toThrow();

    expect(() =>
      verifySamlResponse(signed, CERT, { now: AFTER_EXPIRY }),
    ).toThrow(/expired on/i);
  });

  it("certificate not yet valid -> rejected", () => {
    const signed = sign(unsignedResponse(), KEY, CERT);
    expect(() =>
      verifySamlResponse(signed, CERT, { now: BEFORE_START }),
    ).toThrow(/not valid before/i);
  });

  it("the message names the expiry date — otherwise the outage turns into a ticket thread", () => {
    const signed = sign(unsignedResponse(), KEY, CERT);
    let message = "";
    try {
      verifySamlResponse(signed, CERT, { now: AFTER_EXPIRY });
    } catch (err) {
      message = err instanceof Error ? err.message : String(err);
    }
    expect(message).toContain(INFO.validTo.toISOString());
    expect(message).toContain("sso_config.saml_certificate");
  });

  it("the early-warning window reports but does not block", () => {
    const info = inspectIdpCertificate(CERT, SHORTLY_BEFORE_END);
    expect(info.expired).toBe(false);
    expect(info.expiresSoon).toBe(true);
    expect(info.daysUntilExpiry).toBeLessThanOrEqual(5);

    const signed = sign(unsignedResponse(), KEY, CERT);
    expect(() =>
      verifySamlResponse(signed, CERT, { now: SHORTLY_BEFORE_END }),
    ).not.toThrow();
  });

  it("midway through the validity expiresSoon is false — the warning is not a permanent warning", () => {
    const info = inspectIdpCertificate(CERT, MIDWAY);
    expect(info.expiresSoon).toBe(false);
    expect(info.expired).toBe(false);
    expect(info.notYetValid).toBe(false);
  });
});

describe("OP-096 — inspection result", () => {
  it("reads subject, issuer and validity from the test certificate", () => {
    expect(INFO.subject).toContain("arctos-test-idp");
    expect(INFO.selfSigned).toBe(true);
    expect(INFO.certificateCount).toBe(1);
    expect(INFO.validTo.getTime()).toBeGreaterThan(INFO.validFrom.getTime());
    expect(() => assertIdpCertificateUsable(CERT, MIDWAY)).not.toThrow();
  });

  it("a field without a certificate is rejected instead of waved through as 'not expired'", () => {
    expect(() => inspectIdpCertificate("no certificate")).toThrow(
      /not a valid X.509 certificate/i,
    );
  });
});
