/**
 * Recipients the dispatcher must never hand to the provider (OP-437).
 *
 * The demo seeds and the migrations create accounts on `@arctos.dev`, a
 * domain this project does not own. With delivery enabled, every reset,
 * invitation and notification for those accounts went to whoever runs that
 * domain. The reserved top-level domains of RFC 2606 / RFC 6761 cannot
 * receive mail at all; sending to them only produces bounces, and bounces
 * cost the sender domain its reputation.
 *
 * `MAIL_BLOCKED_DOMAINS` (comma-separated) replaces the default list of
 * blocked domains; the reserved top-level domains are always refused. Unset
 * and empty both mean the default, because the compose files forward the
 * variable as `${MAIL_BLOCKED_DOMAINS:-}` and an unset value arrives empty;
 * `none` blocks no domain beyond the reserved ones.
 */
const RESERVED_TLDS = ["test", "example", "invalid", "localhost"];
const DEFAULT_BLOCKED_DOMAINS = ["arctos.dev"];

function blockedDomains(): string[] {
  const raw = process.env.MAIL_BLOCKED_DOMAINS?.trim();
  if (!raw) return DEFAULT_BLOCKED_DOMAINS;
  if (raw.toLowerCase() === "none") return [];
  return raw
    .split(",")
    .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);
}

export type UndeliverableReason = "reserved_domain" | "blocked_domain";

/**
 * The reason a recipient is refused, or null when it may be sent to.
 * A domain matches itself and every subdomain.
 */
export function undeliverableReason(
  address: string,
): UndeliverableReason | null {
  const at = address.lastIndexOf("@");
  if (at < 0) return null;
  const domain = address
    .slice(at + 1)
    .trim()
    .toLowerCase()
    .replace(/\.$/, "");
  if (!domain) return null;

  const tld = domain.slice(domain.lastIndexOf(".") + 1);
  if (RESERVED_TLDS.includes(tld)) return "reserved_domain";

  for (const blocked of blockedDomains()) {
    if (domain === blocked || domain.endsWith(`.${blocked}`)) {
      return "blocked_domain";
    }
  }
  return null;
}
